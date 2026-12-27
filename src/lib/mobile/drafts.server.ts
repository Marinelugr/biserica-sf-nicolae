import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { ContentError } from '@/lib/content/errors'
import { sanitizeDraft, type DraftDoc, type DraftPayload, type DraftType } from './draft'

const toDoc = (r: { clientId: string; type: string; title: string; payload: unknown; rev: number; targetId: string | null; updatedAt: Date }): DraftDoc => ({
  clientId: r.clientId, type: r.type as DraftType, title: r.title, payload: r.payload as DraftPayload, rev: r.rev, targetId: r.targetId, updatedAt: r.updatedAt.toISOString(),
})

export async function listDrafts(userId: string) {
  const rows = await prisma.mobileDraft.findMany({ where: { userId }, orderBy: { updatedAt: 'desc' }, take: 50 })
  return rows.map(r => {
    const d = toDoc(r)
    return { clientId: d.clientId, type: d.type, title: d.title, rev: d.rev, targetId: d.targetId, updatedAt: d.updatedAt, photos: d.payload.photos?.length ?? 0, gallery: d.payload.gallery ?? null }
  })
}

export async function getDraft(userId: string, clientId: string): Promise<DraftDoc | null> {
  const r = await prisma.mobileDraft.findUnique({ where: { clientId } })
  if (!r || r.userId !== userId) return null
  return toDoc(r)
}

/**
 * Salvează ciorna dacă e mai nouă (rev mai mare) decât cea de pe server. Un telefon care revine online
 * cu o versiune veche nu suprascrie una mai nouă (de exemplu de pe alt dispozitiv).
 */
export async function saveDraft(userId: string, clientId: string, input: unknown): Promise<{ saved: boolean; rev: number }> {
  let doc: DraftDoc
  try { doc = sanitizeDraft(input, clientId) } catch (e) { throw new ContentError(400, (e as Error).message) }
  const data = { type: doc.type, title: doc.title, payload: doc.payload as unknown as Prisma.InputJsonValue, rev: doc.rev, targetId: doc.targetId }
  const existing = await prisma.mobileDraft.findUnique({ where: { clientId }, select: { userId: true, rev: true } })
  if (existing && existing.userId !== userId) throw new ContentError(404, 'Ciorna nu a fost găsită.')
  if (!existing) {
    try {
      await prisma.mobileDraft.create({ data: { ...data, clientId, userId } })
      return { saved: true, rev: doc.rev }
    } catch (e) {
      if ((e as { code?: string }).code !== 'P2002') throw e // creată între timp de altă cerere: continuăm ca update
    }
  }
  const r = await prisma.mobileDraft.updateMany({ where: { clientId, userId, rev: { lt: doc.rev } }, data })
  if (r.count === 1) return { saved: true, rev: doc.rev }
  const now = await prisma.mobileDraft.findUnique({ where: { clientId }, select: { rev: true } })
  return { saved: false, rev: now?.rev ?? doc.rev }
}

export async function deleteDraft(userId: string, clientId: string) {
  await prisma.mobileDraft.deleteMany({ where: { clientId, userId } })
}

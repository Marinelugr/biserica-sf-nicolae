// Operațiile din admin pentru „Programe de rugăciune”. Toate rutele trec prin requireAdminUser.
import { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { ContentError } from '@/lib/content/errors'
import { NO_STORE } from '@/lib/mobile/http.server'
import { matchBook } from './match'
import { LINKABLE_KINDS } from './meta'
import { revalidatePrayerPrograms } from './queries.server'
import type { ItemInput, ProgramInput } from './validate'

export function adminError(e: unknown, where: string): Response {
  if (e instanceof ContentError) return Response.json({ error: e.message }, { status: e.status, headers: NO_STORE })
  if (e instanceof Prisma.PrismaClientKnownRequestError) {
    if (e.code === 'P2002') return Response.json({ error: 'Există deja un program cu această adresă (slug).' }, { status: 409, headers: NO_STORE })
    if (e.code === 'P2025') return Response.json({ error: 'Nu mai există (a fost șters?).' }, { status: 404, headers: NO_STORE })
  }
  console.error(`[programe-rugaciune] ${where}:`, e instanceof Error ? e.name : typeof e)
  return Response.json({ error: 'Eroare la server. Încearcă din nou.' }, { status: 500, headers: NO_STORE })
}

export const ok = (data: unknown, status = 200) => Response.json(data, { status, headers: NO_STORE })

const itemSelect = {
  id: true, order: true, kind: true, label: true, frequency: true, rotates: true, note: true, linkedContentId: true,
  linkedContent: { select: { id: true, slug: true, titleRo: true } },
} as const

export async function listForAdmin() {
  const [programs, unlinked] = await Promise.all([
    prisma.prayerProgram.findMany({
      orderBy: [{ order: 'asc' }, { title: 'asc' }],
      select: { id: true, slug: true, title: true, group: true, order: true, published: true, updatedAt: true, _count: { select: { items: true } } },
    }),
    prisma.prayerProgramItem.findMany({
      where: { linkedContentId: null, kind: { in: [...LINKABLE_KINDS] } },
      orderBy: [{ program: { order: 'asc' } }, { order: 'asc' }],
      select: { id: true, label: true, kind: true, program: { select: { id: true, title: true } } },
    }),
  ])
  return { programs, unlinked }
}

export async function getForAdmin(id: string) {
  const p = await prisma.prayerProgram.findUnique({
    where: { id },
    select: {
      id: true, slug: true, title: true, group: true, intro: true, durationDays: true, acatistRotation: true, order: true, published: true, updatedAt: true,
      items: { select: itemSelect, orderBy: { order: 'asc' } },
    },
  })
  if (!p) throw new ContentError(404, 'Programul nu există.')
  return p
}

export async function createProgram(input: ProgramInput) {
  const max = await prisma.prayerProgram.aggregate({ _max: { order: true } })
  const p = await prisma.prayerProgram.create({
    data: {
      title: input.title!, slug: input.slug!, group: input.group!, intro: input.intro ?? null,
      durationDays: input.durationDays ?? 40, acatistRotation: input.acatistRotation ?? true,
      order: input.order ?? (max._max.order ?? 0) + 10, published: input.published ?? false,
    },
    select: { id: true },
  })
  revalidatePrayerPrograms()
  return p
}

export async function updateProgram(id: string, input: ProgramInput) {
  await prisma.prayerProgram.update({ where: { id }, data: input })
  revalidatePrayerPrograms()
  return getForAdmin(id)
}

export async function deleteProgram(id: string) {
  await prisma.prayerProgram.delete({ where: { id } })
  revalidatePrayerPrograms()
}

async function assertBook(id: string | null | undefined) {
  if (!id) return
  const b = await prisma.libraryBook.findUnique({ where: { id }, select: { id: true } })
  if (!b) throw new ContentError(400, 'Textul ales din bibliotecă nu mai există.')
}

export async function addItem(programId: string, input: ItemInput) {
  await assertBook(input.linkedContentId)
  const program = await prisma.prayerProgram.findUnique({ where: { id: programId }, select: { id: true, _count: { select: { items: true } } } })
  if (!program) throw new ContentError(404, 'Programul nu există.')
  if (program._count.items >= 100) throw new ContentError(400, 'Un program poate avea cel mult 100 de elemente.')
  const max = await prisma.prayerProgramItem.aggregate({ where: { programId }, _max: { order: true } })
  await prisma.$transaction([
    prisma.prayerProgramItem.create({
      data: {
        programId, order: (max._max.order ?? -1) + 1, kind: input.kind!, label: input.label!, frequency: input.frequency ?? null,
        rotates: input.rotates ?? input.kind === 'ACATIST', note: input.note ?? null, linkedContentId: input.linkedContentId ?? null,
      },
    }),
    prisma.prayerProgram.update({ where: { id: programId }, data: { updatedAt: new Date() } }),
  ])
  revalidatePrayerPrograms()
  return getForAdmin(programId)
}

export async function updateItem(itemId: string, input: ItemInput) {
  await assertBook(input.linkedContentId)
  const it = await prisma.prayerProgramItem.update({ where: { id: itemId }, data: input, select: { programId: true } })
  await prisma.prayerProgram.update({ where: { id: it.programId }, data: { updatedAt: new Date() } })
  revalidatePrayerPrograms()
  return getForAdmin(it.programId)
}

export async function deleteItem(itemId: string) {
  const it = await prisma.prayerProgramItem.delete({ where: { id: itemId }, select: { programId: true } })
  await prisma.prayerProgram.update({ where: { id: it.programId }, data: { updatedAt: new Date() } })
  revalidatePrayerPrograms()
  return getForAdmin(it.programId)
}

/** `ids` trebuie să fie exact elementele programului, în noua ordine. */
export async function reorderItems(programId: string, ids: string[]) {
  const current = await prisma.prayerProgramItem.findMany({ where: { programId }, select: { id: true } })
  const set = new Set(current.map(c => c.id))
  if (ids.length !== set.size || !ids.every(id => set.has(id))) throw new ContentError(409, 'Lista s-a schimbat între timp. Reîncarcă pagina.')
  await prisma.$transaction([
    ...ids.map((id, order) => prisma.prayerProgramItem.update({ where: { id }, data: { order } })),
    prisma.prayerProgram.update({ where: { id: programId }, data: { updatedAt: new Date() } }),
  ])
  revalidatePrayerPrograms()
  return getForAdmin(programId)
}

/** Căutare în bibliotecă pentru alegerea textului; fără `q`: sugestiile potrivirii automate pentru `label`. */
export async function searchBooks(q: string, kind?: string, label?: string) {
  const words = q.split(/\s+/).filter(w => w.length > 1).slice(0, 6)
  const books = await prisma.libraryBook.findMany({
    where: words.length ? { AND: words.map(w => ({ titleRo: { contains: w, mode: 'insensitive' as const } })) } : undefined,
    select: { id: true, slug: true, titleRo: true, type: true },
    orderBy: [{ type: 'asc' }, { titleRo: 'asc' }],
    take: words.length ? 20 : 500,
  })
  if (words.length || !label || !kind) return books.slice(0, 20)
  const m = matchBook(kind as never, label, books)
  return m.status === 'linked' ? [m.book] : m.status === 'ambiguous' ? m.candidates : []
}

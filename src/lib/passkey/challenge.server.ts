import { createHash, randomBytes } from 'node:crypto'
import { prisma } from '@/lib/prisma'
import { CHALLENGE_TTL_MS, TICKET_TTL_MS } from './config'

export type ChallengePurpose = 'register' | 'login' | 'ticket'

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex')
export const randomB64url = (bytes = 32) => randomBytes(bytes).toString('base64url')

/**
 * Generează și salvează (doar hash-ul) un challenge nou. Curăță din când în când rândurile vechi.
 * `bytes` se dă bibliotecii WebAuthn; `value` (base64url al acelorași octeți) e ce apare în clientDataJSON.
 */
export async function issueChallenge(purpose: ChallengePurpose, userId: string | null, now = new Date(), passkeyId: string | null = null): Promise<{ bytes: Uint8Array<ArrayBuffer>; value: string }> {
  const bytes = new Uint8Array(randomBytes(32))
  const value = Buffer.from(bytes).toString('base64url')
  const ttl = purpose === 'ticket' ? TICKET_TTL_MS : CHALLENGE_TTL_MS
  await prisma.authChallenge.create({
    data: { challengeHash: sha256(value), purpose, userId, passkeyId, expiresAt: new Date(now.getTime() + ttl) },
  })
  if (Math.random() < 0.1) {
    await prisma.authChallenge.deleteMany({ where: { expiresAt: { lt: new Date(now.getTime() - 3600_000) } } }).catch(() => {})
  }
  return { bytes, value }
}

/**
 * Consumă atomic un challenge: există (după hash), are scopul cerut, nu e folosit, nu a expirat.
 * Se marchează folosit ÎNAINTE de verificarea criptografică, deci un răspuns nu poate fi reluat nici dacă verificarea pică.
 * Întoarce rândul (cu userId) sau null.
 */
export async function consumeChallenge(value: unknown, purpose: ChallengePurpose, now = new Date()) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(value)) return null
  const challengeHash = sha256(value)
  const claimed = await prisma.authChallenge.updateMany({
    where: { challengeHash, purpose, usedAt: null, expiresAt: { gt: now } },
    data: { usedAt: now },
  })
  if (claimed.count !== 1) return null
  return prisma.authChallenge.findUnique({ where: { challengeHash }, select: { id: true, userId: true, passkeyId: true } })
}

/** Starea unui challenge care nu a putut fi consumat (pentru mesaj: expirat vs. necunoscut). */
export async function challengeState(value: unknown, now = new Date()): Promise<'expired' | 'used' | 'unknown'> {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(value)) return 'unknown'
  const row = await prisma.authChallenge.findUnique({ where: { challengeHash: sha256(value) }, select: { usedAt: true, expiresAt: true } })
  if (!row) return 'unknown'
  if (row.usedAt) return 'used'
  return row.expiresAt <= now ? 'expired' : 'unknown'
}

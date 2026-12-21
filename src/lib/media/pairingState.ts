import { PAIRING_MAX_LIFETIME_MS, PAIRING_RENEW_BELOW_MS, PAIRING_TTL_MS } from './limits'

export interface PairingLike {
  expiresAt: Date
  revokedAt: Date | null
  createdAt: Date
}

export type PairingStatus = 'active' | 'expired' | 'revoked'

export function pairingStatus(p: PairingLike, now: Date = new Date()): PairingStatus {
  if (p.revokedAt) return 'revoked'
  if (p.expiresAt.getTime() <= now.getTime()) return 'expired'
  return 'active'
}

export function initialExpiry(now: Date = new Date()): Date {
  return new Date(now.getTime() + PAIRING_TTL_MS)
}

/** Noua expirare la reînnoire, sau null dacă nu e cazul (inactivă sau încă departe de expirare). */
export function renewedExpiry(p: PairingLike, now: Date = new Date()): Date | null {
  if (pairingStatus(p, now) !== 'active') return null
  if (p.expiresAt.getTime() - now.getTime() >= PAIRING_RENEW_BELOW_MS) return null
  const cap = p.createdAt.getTime() + PAIRING_MAX_LIFETIME_MS
  const next = Math.min(now.getTime() + PAIRING_TTL_MS, cap)
  return next > p.expiresAt.getTime() ? new Date(next) : null
}

import { describe, it, expect } from 'vitest'
import { initialExpiry, pairingStatus, renewedExpiry } from './pairingState'
import { PAIRING_MAX_LIFETIME_MS, PAIRING_TTL_MS } from './limits'

const t0 = new Date('2026-12-21T10:00:00Z')
const at = (ms: number) => new Date(t0.getTime() + ms)
const MIN = 60_000

describe('starea sesiunii', () => {
  it('TTL inițial 30 de minute', () => {
    expect(initialExpiry(t0).getTime() - t0.getTime()).toBe(30 * MIN)
    expect(PAIRING_TTL_MS).toBe(30 * MIN)
  })

  it('activă înainte de expirare, expirată la și după expirare', () => {
    const p = { createdAt: t0, expiresAt: at(30 * MIN), revokedAt: null }
    expect(pairingStatus(p, at(29 * MIN))).toBe('active')
    expect(pairingStatus(p, at(30 * MIN))).toBe('expired')
    expect(pairingStatus(p, at(31 * MIN))).toBe('expired')
  })

  it('revocarea câștigă, chiar dacă n-a expirat', () => {
    const p = { createdAt: t0, expiresAt: at(30 * MIN), revokedAt: at(MIN) }
    expect(pairingStatus(p, at(2 * MIN))).toBe('revoked')
    expect(renewedExpiry(p, at(10 * MIN))).toBeNull()
  })

  it('reînnoire doar când au rămas < 25 min, până la +30 min', () => {
    const p = { createdAt: t0, expiresAt: at(30 * MIN), revokedAt: null }
    expect(renewedExpiry(p, at(2 * MIN))).toBeNull()
    expect(renewedExpiry(p, at(10 * MIN))?.getTime()).toBe(at(40 * MIN).getTime())
  })

  it('nu reînnoiește o sesiune expirată și nu depășește 4 h de la creare', () => {
    expect(renewedExpiry({ createdAt: t0, expiresAt: at(30 * MIN), revokedAt: null }, at(31 * MIN))).toBeNull()
    const late = { createdAt: t0, expiresAt: at(PAIRING_MAX_LIFETIME_MS - 10 * MIN), revokedAt: null }
    expect(renewedExpiry(late, at(PAIRING_MAX_LIFETIME_MS - 15 * MIN))?.getTime()).toBe(at(PAIRING_MAX_LIFETIME_MS).getTime())
    const capped = { createdAt: t0, expiresAt: at(PAIRING_MAX_LIFETIME_MS), revokedAt: null }
    expect(renewedExpiry(capped, at(PAIRING_MAX_LIFETIME_MS - MIN))).toBeNull()
  })
})

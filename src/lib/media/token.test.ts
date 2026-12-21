import { describe, it, expect } from 'vitest'
import { generateToken, hashToken, isTokenShape, TOKEN_BYTES } from './token'

describe('token de împerechere', () => {
  it('are ≥128 biți (32 de octeți, base64url de 43 de caractere)', () => {
    expect(TOKEN_BYTES * 8).toBeGreaterThanOrEqual(128)
    const t = generateToken()
    expect(t).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(Buffer.from(t, 'base64url')).toHaveLength(32)
  })

  it('e diferit la fiecare generare', () => {
    const set = new Set(Array.from({ length: 500 }, generateToken))
    expect(set.size).toBe(500)
  })

  it('hash-ul e SHA-256 hex, determinist, și nu conține tokenul', () => {
    const t = generateToken()
    const h = hashToken(t)
    expect(h).toMatch(/^[0-9a-f]{64}$/)
    expect(hashToken(t)).toBe(h)
    expect(h).not.toContain(t)
    expect(hashToken(generateToken())).not.toBe(h)
  })

  it('validează doar forma corectă', () => {
    expect(isTokenShape(generateToken())).toBe(true)
    for (const bad of ['', 'abc', 'x'.repeat(42), 'x'.repeat(44), `${'a'.repeat(42)}/`, `${'a'.repeat(42)}.`, '../../etc/passwd', null, 42, undefined]) {
      expect(isTokenShape(bad)).toBe(false)
    }
  })
})

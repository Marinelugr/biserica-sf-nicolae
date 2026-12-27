import { describe, expect, it } from 'vitest'
import { needsReauth, REAUTH_DAYS } from './session'

describe('reautentificare după N zile', () => {
  const now = Date.UTC(2026, 11, 27)
  const ago = (days: number) => now / 1000 - days * 86_400
  it('sub 30 de zile nu, peste 30 da, fără dată da', () => {
    expect(REAUTH_DAYS).toBe(30)
    expect(needsReauth(ago(0), now)).toBe(false)
    expect(needsReauth(ago(29.9), now)).toBe(false)
    expect(needsReauth(ago(30.1), now)).toBe(true)
    expect(needsReauth(undefined, now)).toBe(true)
  })
})

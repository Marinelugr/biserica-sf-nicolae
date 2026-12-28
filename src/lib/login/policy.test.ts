import { describe, expect, it } from 'vitest'
import { blockedCode, blockedMinutes, ipBucket, maskIp, MAX_PER_ACCOUNT, minutesLeft, minutesText, pauseFor, step, type Counter } from './policy'

const MIN = 60_000
const at = (min: number) => new Date(Date.UTC(2026, 11, 27) + min * MIN)
/** Greșește de `n` ori la rând, începând cu minutul dat. */
function fail(c: Counter | null, n: number, minute: number) {
  let last
  for (let i = 0; i < n; i++) { last = step(c, MAX_PER_ACCOUNT, at(minute)); if (last.ok) c = last.next }
  return { c, last: last! }
}

describe('contorul', () => {
  it('a 5-a greșeală pornește blocarea, a 6-a e refuzată', () => {
    const four = fail(null, 4, 0)
    expect(four.c).toMatchObject({ attempts: 4, lockedUntil: null })
    const five = fail(four.c, 1, 1)
    expect(five.last).toMatchObject({ ok: true, locksNow: true })
    expect(five.c!.lockedUntil).toEqual(at(16))
    expect(step(five.c, MAX_PER_ACCOUNT, at(2))).toEqual({ ok: false, until: at(16) })
  })
  it('peste 15 minute de la ultima greșeală se numără de la început', () => {
    expect(fail(fail(null, 4, 0).c, 1, 14).c!.lockedUntil).not.toBeNull()
    expect(fail(fail(null, 4, 0).c, 1, 16).c).toMatchObject({ attempts: 1, lockedUntil: null })
  })
  it('încercările din timpul blocării nu o prelungesc', () => {
    const { c } = fail(null, 5, 0)
    for (let m = 1; m < 15; m++) expect(step(c, MAX_PER_ACCOUNT, at(m))).toEqual({ ok: false, until: at(15) })
  })
})

describe('pauza crescătoare și deblocarea automată', () => {
  it('15 → 30 → 60 → 120 → 120 de minute, niciodată permanent', () => {
    let c: Counter | null = null, minute = 0
    const pauses: number[] = []
    for (let i = 0; i < 6; i++) {
      c = fail(c, 5, minute).c
      const until = (c!.lockedUntil!.getTime() - at(0).getTime()) / MIN
      pauses.push(until - minute)
      minute = until
      expect(step(c, MAX_PER_ACCOUNT, at(minute)).ok).toBe(true) // exact la termen se deschide singură
    }
    expect(pauses).toEqual([15, 30, 60, 120, 120, 120])
    expect(pauseFor(-1)).toBe(15 * MIN)
  })
  it('după 24 de ore fără greșeli se pornește iar de la 15 minute', () => {
    const { c } = fail(null, 5, 0)
    expect(fail(c, 5, 25 * 60).c!.lockedUntil).toEqual(at(25 * 60 + 15))
  })
})

describe('adrese și texte', () => {
  it('IP mascat și rețea IPv6 /64', () => {
    expect(maskIp('203.0.113.77')).toBe('203.0.113.x')
    expect(maskIp('::ffff:203.0.113.77')).toBe('203.0.113.x')
    expect(maskIp('2001:db8:1:2:aaaa::1')).toBe('2001:db8:1:x')
    expect(maskIp('<script>')).toBe('necunoscut')
    expect(ipBucket('2001:db8:1:2:aaaa::1')).toBe(ipBucket('2001:0db8:1:2:bbbb:1:2:3'))
    expect(ipBucket('2001:db8::1')).toBe('2001:db8:0:0')
    expect(ipBucket('2001:db8:1:3::1')).not.toBe(ipBucket('2001:db8:1:2::1'))
    expect(ipBucket('::ffff:10.0.0.1')).toBe('10.0.0.1')
  })
  it('codul pentru pagina de login', () => {
    expect(blockedMinutes(blockedCode(15))).toBe(15)
    for (const c of ['credentials', 'blocat-', 'blocat-1x', undefined, null]) expect(blockedMinutes(c)).toBeNull()
    expect(minutesLeft(at(1), new Date(at(0).getTime() + 1))).toBe(1)
    expect([1, 15, 30].map(minutesText)).toEqual(['un minut', '15 minute', '30 de minute'])
  })
})

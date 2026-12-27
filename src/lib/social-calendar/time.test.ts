import { describe, expect, it } from 'vitest'
import { chisinauNow, dayKey, daysBefore, inPostingWindow } from './time'

/** Rulările cron-ului: la 10 minute, 01:00–03:59 UTC. */
const ticks = (y: number, m: number, d: number) => Array.from({ length: 18 }, (_, i) => new Date(Date.UTC(y, m - 1, d, 1, i * 10)))

describe('ora Chișinăului', () => {
  it.each([
    ['iarna', 2026, 12, 26, 2], ['vara', 2026, 7, 10, 1],
    ['ziua dinaintea orei de vară', 2026, 3, 28, 2], ['trecerea la ora de vară', 2026, 3, 29, 1],
    ['ziua dinaintea orei de iarnă', 2026, 10, 24, 1], ['trecerea la ora de iarnă', 2026, 10, 25, 2],
  ] as const)('%s: exact 6 rulări permise, toate în ora UTC potrivită', (_n, y, m, d, utcHour) => {
    const open = ticks(y, m, d).filter(inPostingWindow)
    expect(open).toHaveLength(6)
    expect(open.every(t => t.getUTCHours() === utcHour)).toBe(true)
    expect(open.map(t => dayKey(chisinauNow(t)))).toEqual(Array(6).fill(`${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`))
  })
  it('marginile intervalului', () => {
    expect(inPostingWindow(new Date('2026-12-26T01:59:59Z'))).toBe(false)
    expect(inPostingWindow(new Date('2026-12-26T02:00:00Z'))).toBe(true)
    expect(inPostingWindow(new Date('2026-12-26T02:59:59Z'))).toBe(true)
    expect(inPostingWindow(new Date('2026-12-26T03:00:00Z'))).toBe(false)
  })
  it('ziua e cea din Chișinău, nu cea UTC', () => {
    expect(dayKey(chisinauNow(new Date('2026-12-26T22:30:00Z')))).toBe('2026-12-27')
    expect(daysBefore(new Date('2027-01-05T02:00:00Z'), 90)).toBe('2026-10-07')
  })
})

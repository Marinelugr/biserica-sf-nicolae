import { describe, it, expect } from 'vitest'
import { addDays, daysBetween, daysWithChecks, isYmd, localYmd, missedDays, parseState, programDay, rotationFor, toggleCheck, type TrackerState } from './schedule'

const ROT = ['Spiridon', 'Mina', 'Buna Vestire']

describe('programDay', () => {
  it('ziua 1 în ziua de start', () => expect(programDay('2026-12-24', '2026-12-24', 40)).toEqual({ day: 1, status: 'active' }))
  it('ziua 40 = start + 39', () => expect(programDay('2026-12-01', addDays('2026-12-01', 39), 40)).toEqual({ day: 40, status: 'active' }))
  it('după ziua 40 → încheiat (plafonat la 40)', () => expect(programDay('2026-12-01', addDays('2026-12-01', 45), 40)).toEqual({ day: 40, status: 'finished' }))
  it('peste an și lună (31 dec → 1 ian)', () => expect(programDay('2026-12-31', '2027-01-01', 40).day).toBe(2))
  it('februarie în an bisect', () => expect(programDay('2028-02-28', '2028-03-01', 40).day).toBe(3))
  it('ora de vară nu schimbă numărul de zile', () => expect(daysBetween('2027-03-27', '2027-03-29')).toBe(2))
  it('ceas dat înapoi (data de azi < start) → ziua 1, fără eroare', () => expect(programDay('2026-12-24', '2026-12-23', 40)).toEqual({ day: 1, status: 'before' }))
  it('sărit peste zile: ziua se calculează din calendar, nu din bife', () => expect(programDay('2026-12-01', '2026-12-15', 40).day).toBe(15))
})

describe('fus orar', () => {
  // 23:30 la Chișinău în 24 dec = 21:30 UTC; la New York e încă 24 dec, la Tokyo e deja 25 dec.
  const instant = new Date('2026-12-24T21:30:00Z')
  it('data locală depinde de fusul utilizatorului', () => {
    expect(localYmd(instant, 'Europe/Chisinau')).toBe('2026-12-24')
    expect(localYmd(instant, 'Asia/Tokyo')).toBe('2026-12-25')
    expect(localYmd(instant, 'America/New_York')).toBe('2026-12-24')
  })
  it('pornit la Chișinău, continuat la Tokyo: ziua urmează calendarul local, nu sare înapoi', () => {
    const start = localYmd(new Date('2026-12-20T10:00:00Z'), 'Europe/Chisinau')
    expect(programDay(start, localYmd(instant, 'Europe/Chisinau'), 40).day).toBe(5)
    expect(programDay(start, localYmd(instant, 'Asia/Tokyo'), 40).day).toBe(6)
  })
  it('călătorie spre vest după start: ziua 1 nu devine „ziua 0”', () => {
    const start = localYmd(new Date('2026-12-24T23:30:00Z'), 'Asia/Tokyo') // 25 dec la Tokyo
    expect(programDay(start, localYmd(new Date('2026-12-24T23:40:00Z'), 'America/Los_Angeles'), 40)).toEqual({ day: 1, status: 'before' })
  })
  it('schimbarea zilei la miezul nopții locale', () => {
    expect(localYmd(new Date('2026-12-24T21:59:59Z'), 'Europe/Chisinau')).toBe('2026-12-24')
    expect(localYmd(new Date('2026-12-24T22:00:00Z'), 'Europe/Chisinau')).toBe('2026-12-25')
  })
})

describe('rotationFor — „acatistul de azi”', () => {
  it('ziua 1 = primul', () => expect(rotationFor(ROT, 1)).toBe('Spiridon'))
  it('ciclu complet: ziua 4 revine la primul', () => expect([1, 2, 3, 4, 5, 6, 7].map(d => rotationFor(ROT, d))).toEqual([...ROT, ...ROT, 'Spiridon']))
  it('ziua 40 cu 3 acatiste = al 1-lea (40 % 3 = 1)', () => expect(rotationFor(ROT, 40)).toBe('Spiridon'))
  it('ziua 40 cu 4 acatiste = al 4-lea', () => expect(rotationFor(['a', 'b', 'c', 'd'], 40)).toBe('d'))
  it('fără acatiste → null', () => expect(rotationFor([], 3)).toBeNull())
  it('un singur acatist: același în fiecare zi', () => expect(rotationFor(['x'], 17)).toBe('x'))
})

describe('bife, zile ratate, progres', () => {
  const s0: TrackerState = { v: 1, start: '2026-12-01', checks: {} }
  it('bifare și debifare', () => {
    const s1 = toggleCheck(s0, 1, 'a')
    expect(s1.checks).toEqual({ 1: ['a'] })
    expect(toggleCheck(s1, 1, 'a').checks).toEqual({})
  })
  it('zilele ratate: doar cele trecute, fără bife', () => {
    const s = { ...s0, checks: { 1: ['a'], 3: ['b'] } }
    expect(missedDays(s.checks, programDay(s.start, '2026-12-05', 40), 40)).toEqual([2, 4])
  })
  it('azi nu se numără ca ratată', () => expect(missedDays({}, { day: 1, status: 'active' }, 40)).toEqual([]))
  it('program încheiat: se numără toate zilele fără bife', () => expect(missedDays({ 1: ['a'] }, { day: 40, status: 'finished' }, 40)).toHaveLength(39))
  it('zile cu bife', () => expect(daysWithChecks({ 1: ['a'], 2: ['b', 'c'], 99: ['z'] }, 40)).toBe(2))
})

describe('parseState (localStorage)', () => {
  it('stare validă', () => expect(parseState(JSON.stringify({ v: 1, start: '2026-12-01', checks: { 2: ['a', 'a'] } }), 40)).toEqual({ v: 1, start: '2026-12-01', checks: { 2: ['a'] } }))
  it('JSON stricat / versiune / dată invalidă → null', () => {
    expect(parseState('{', 40)).toBeNull()
    expect(parseState(JSON.stringify({ v: 2, start: '2026-12-01' }), 40)).toBeNull()
    expect(parseState(JSON.stringify({ v: 1, start: '2026-02-30' }), 40)).toBeNull()
    expect(parseState(null, 40)).toBeNull()
  })
  it('zile în afara programului se ignoră', () => expect(parseState(JSON.stringify({ v: 1, start: '2026-12-01', checks: { 0: ['a'], 41: ['b'], x: ['c'] } }), 40)?.checks).toEqual({}))
  it('isYmd', () => { expect(isYmd('2026-12-24')).toBe(true); expect(isYmd('2026-13-01')).toBe(false) })
})

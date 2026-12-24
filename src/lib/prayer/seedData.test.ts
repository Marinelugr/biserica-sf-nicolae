import { describe, it, expect } from 'vitest'
import { expandAbbreviations, normalizeText } from './labels'
import { matchBook } from './match'
import { EXPECTED_ITEM_COUNTS, SEED_PROGRAMS } from './seedData'

describe('datele de seed', () => {
  it('20 de programe, slug-uri unice', () => {
    expect(SEED_PROGRAMS).toHaveLength(20)
    expect(new Set(SEED_PROGRAMS.map(p => p.slug)).size).toBe(20)
  })
  it('numărul de elemente pe program = foile (104 în total)', () => {
    expect(Object.fromEntries(SEED_PROGRAMS.map(p => [p.slug, p.items.length]))).toEqual(EXPECTED_ITEM_COUNTS)
    expect(SEED_PROGRAMS.reduce((n, p) => n + p.items.length, 0)).toBe(104)
  })
  it('doar acatistele intră în rotație', () => {
    for (const p of SEED_PROGRAMS) for (const it of p.items) expect(it.rotates).toBe(it.kind === 'ACATIST')
  })
  it('fără abrevieri rămase în etichete', () => {
    for (const p of SEED_PROGRAMS) for (const it of p.items) expect(it.label).not.toMatch(/\b(Ac|Sf|Mc|Arh|M)\./)
  })
  it('diacritice cu virgulă (ș/ț), fără sedilă', () => {
    const all = SEED_PROGRAMS.flatMap(p => [p.title, ...p.items.flatMap(i => [i.label, i.frequency ?? ''])]).join(' ')
    expect(all).not.toMatch(/[şţŞŢ]/)
  })
  it('Aghiazmă: afișat „Aghiazmă”, forma din foaie păstrată în notă', () => {
    const it = SEED_PROGRAMS.find(p => p.slug === 'zamislire-nastere-usoara')!.items.find(i => i.label.startsWith('Aghiazmă'))!
    expect(it.note).toContain('Agheazmă')
  })
})

describe('expandAbbreviations', () => {
  const cases: [string, string][] = [
    ['Ac. Sf. Spiridon', 'Acatistul Sfântului Spiridon'],
    ['Ac. Sf. M. Mc. Mina', 'Acatistul Sfântului Mare Mucenic Mina'],
    ['Ac. Sf. Arh. Mihail și Gavriil', 'Acatistul Sfinților Arhangheli Mihail și Gavriil'],
    ['Ac. Sf. Ioachim și Ana', 'Acatistul Sfinților Ioachim și Ana'],
    ['Ac. Acoperământul Maicii Domnului', 'Acatistul Acoperământului Maicii Domnului'],
    ['Ac. Bunei Vestiri', 'Acatistul Bunei Vestiri'],
    ['Ac. Sf. Ioan Botezătorul', 'Acatistul Sfântului Ioan Botezătorul'],
    ['Ulei de la Sf. Maslu în mâncare', 'Ulei de la Sfântul Maslu în mâncare'],
    ['Paraclisul Maicii Domnului', 'Paraclisul Maicii Domnului'],
  ]
  it.each(cases)('%s → %s', (a, b) => expect(expandAbbreviations(a)).toBe(b))
})

describe('matchBook', () => {
  const books = [
    { id: '1', slug: 'acatistul-sfantului-ierarh-spiridon', titleRo: 'Acatistul Sfântului Ierarh Spiridon, Episcopul Trimitundei' },
    { id: '2', slug: 'ioan', titleRo: 'Acatistul Sfântului Prooroc Ioan, Botezătorul și Înaintemergătorul Domnului' },
    { id: '3', slug: 'pantelimon-rug', titleRo: 'Rugăciunea către Sfântul Mare Mucenic Pantelimon' },
    { id: '4', slug: 'acop', titleRo: 'Acatistul Acoperământul Maicii Domnului' },
    { id: '5', slug: 'canon', titleRo: 'Canonul de rugăciune către Îngerul Păzitor' },
    { id: '6', slug: 'n1', titleRo: 'Acatistul Sfântului Nicolae' },
    { id: '7', slug: 'n2', titleRo: 'Acatistul Sfântului Ierarh Nicolae (al doilea)' },
    { id: '8', slug: 'sedila', titleRo: 'Acatistul Sfinţilor Arhangheli Mihail şi Gavriil' },
  ]
  it('acatist cu titlu mai lung în bibliotecă', () => expect(matchBook('ACATIST', 'Acatistul Sfântului Spiridon', books)).toMatchObject({ status: 'linked', book: { id: '1' } }))
  it('Ioan Botezătorul', () => expect(matchBook('ACATIST', 'Acatistul Sfântului Ioan Botezătorul', books)).toMatchObject({ status: 'linked', book: { id: '2' } }))
  it('o rugăciune nu se leagă la un acatist', () => expect(matchBook('ACATIST', 'Acatistul Sfântului Pantelimon', books).status).toBe('none'))
  it('forme de caz diferite (Acoperământul/Acoperământului)', () => expect(matchBook('ACATIST', 'Acatistul Acoperământului Maicii Domnului', books)).toMatchObject({ status: 'linked', book: { id: '4' } }))
  it('canon', () => expect(matchBook('CANON', 'Canon către Îngerul Păzitor', books)).toMatchObject({ status: 'linked', book: { id: '5' } }))
  it('diacritice cu sedilă în bibliotecă', () => expect(matchBook('ACATIST', 'Acatistul Sfinților Arhangheli Mihail și Gavriil', books)).toMatchObject({ status: 'linked', book: { id: '8' } }))
  it('mai multe potriviri → nu se leagă', () => expect(matchBook('ACATIST', 'Acatistul Sfântului Nicolae', books).status).toBe('ambiguous'))
  it('tipurile fără text (post, psalmi) nu se leagă', () => expect(matchBook('POST', 'Post', books).status).toBe('none'))
  it('normalizeText', () => expect(normalizeText('Înțelegere — Copii!')).toBe('intelegere copii'))
})

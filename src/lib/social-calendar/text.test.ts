import { describe, expect, it } from 'vitest'
import { buildDayPost, isSaintEntry, MAX_LENGTH, shortName, type SaintRow } from './text'

const rows = (...names: (string | [string, string])[]): SaintRow[] => names.map((n, i) => ({
  id: `c${String(i).padStart(4, '0')}`, nameRo: Array.isArray(n) ? n[0] : n, feastType: Array.isArray(n) ? n[1] : null,
}))
const D26 = { year: 2026, month: 12, day: 26 }
const SAINTS_26 = rows(
  ['Sfântul Ierarh Dosoftei, Mitropolitul Moldovei și mare cărturar, care cu pace s-a săvârșit în anul 1693', 'praznic'],
  'Sfinții Mari Mucenici: Evstratie, Avxentie, Evghenie, Mardarie şi Orest din Sevastia (or. Sivas/Sebaste, Turcia de azi), care au pătimit în timpul împăratului Dioclețian (+304)',
  'Sfântă Muceniță Lucia fecioara din Siracuza Siciliei în Italia (+305)',
  'Sfântul Arsenie din Latro, egumenul (XI)',
  ...Array.from({ length: 13 }, (_, i) => `Sfântul Cuvios Nume${i} din Egipt`),
)

describe('textul zilei', () => {
  it('26 decembrie 2026: 17 sfinți → cei 3 mari și „și alții”', () => {
    expect(SAINTS_26).toHaveLength(17)
    expect(buildDayPost(D26, [...SAINTS_26].reverse()).text).toBe(`Sâmbătă, 26 decembrie 2026 (13 decembrie, stil vechi)
Postul Crăciunului

Sfinții zilei:
• Sfântul Ierarh Dosoftei, Mitropolitul Moldovei și mare cărturar
• Sfinții Mari Mucenici: Evstratie, Avxentie, Evghenie, Mardarie și Orest din Sevastia
• Sfântă Muceniță Lucia fecioara din Siracuza Siciliei în Italia
și alții

Calendarul zilei: https://parintelemarin.com/calendar?zi=26&luna=12&an=2026`)
  })
  it('duminică: duminicile mobile rămase din alți ani nu apar', () => {
    const { text } = buildDayPost({ year: 2026, month: 12, day: 27 }, rows('Duminica XXIX după Rusalii, a Sfinților Strămoși', 'Sfântul Cuvios Teodul'))
    expect(text.startsWith('Duminică, 27 decembrie 2026 (14 decembrie, stil vechi)\nPostul Crăciunului\n')).toBe(true)
    expect(text).not.toContain('Rusalii')
    expect(text).toContain('• Sfântul Cuvios Teodul\n\n')
  })
  it('sărbătoare mare: Crăciunul, cu anul vechi; citirile și „ZI FĂRĂ POST” nu ajung la sfinți', () => {
    const { text } = buildDayPost({ year: 2027, month: 1, day: 7 }, rows('Gal. IV, 4-7. mt. II, 1-12', 'Nașterea Domnului, Dumnezeului și Mântuitorului nostru Iisus Hristos. ZI FĂRĂ POST', 'Sfântul Mucenic Iona'))
    expect(text).toBe(`Joi, 7 ianuarie 2027 (25 decembrie 2026, stil vechi)
Sărbătoare mare: Nașterea Domnului (Crăciun)

Sfinții zilei:
• Sfântul Mucenic Iona

Calendarul zilei: https://parintelemarin.com/calendar?zi=7&luna=1&an=2027`)
  })
  it('sfântul din sărbătoarea mare nu se repetă, dar alt sfânt cu același nume rămâne', () => {
    const { text } = buildDayPost({ year: 2026, month: 12, day: 19 }, rows(['Sfântul Ierarh Nicolae, Arhiepiscopul Mirelor Lichiei', 'MARE'], 'Sfântul Ierarh Nicolae, arhiepiscopul Mirei Lichiei și făcătorul de minuni', 'Sfântul Ierarh Nicolae, episcop de Patara (IV)'))
    expect(text.match(/Sfântul Ierarh Nicolae/g)).toHaveLength(2)
    expect(text).toContain('• Sfântul Ierarh Nicolae, episcop de Patara')
  })
  it.each([[{ year: 2026, month: 4, day: 10 }], [{ year: 2027, month: 4, day: 30 }]])('Vinerea Mare', d => {
    const { text } = buildDayPost(d, [])
    expect(text.split('\n').slice(1, 3)).toEqual(['Vinerea Mare (Vinerea Patimirilor)', 'Postul Mare'])
    expect(text).not.toContain('Sărbătoare')
  })
  it.each([[{ year: 2026, month: 4, day: 12 }], [{ year: 2027, month: 5, day: 2 }]])('Paști: fără linie de post', d => {
    const { text } = buildDayPost(d, [])
    expect(text).toContain('\nSărbătoare mare: Sfintele Paști\n')
    expect(text).not.toMatch(/Post/)
  })
  it('zi fără post și fără citiri: liniile lipsesc, fără „—”', () => {
    const { text } = buildDayPost({ year: 2026, month: 10, day: 15 }, rows('Sfântul Sfințit Mucenic Ciprian, episcopul Antiohiei'))
    expect(text).toBe('Joi, 15 octombrie 2026 (2 octombrie, stil vechi)\n\nSfinții zilei:\n• Sfântul Sfințit Mucenic Ciprian, episcopul Antiohiei\n\nCalendarul zilei: https://parintelemarin.com/calendar?zi=15&luna=10&an=2026')
    expect(text).not.toMatch(/—|post|citir|evanghel/i)
  })
  it('fără sfinți: doar data și linkul, cu notă în jurnal', () => {
    const p = buildDayPost({ year: 2028, month: 2, day: 29 }, [])
    expect(p.text).toBe('Marți, 29 februarie 2028 (16 februarie, stil vechi)\nPostul Mare\n\nCalendarul zilei: https://parintelemarin.com/calendar?zi=29&luna=2&an=2028')
    expect(p.note).toBe('fără sfinți în calendar')
  })
  it('date importate greșit (12 aprilie): sfinții se omit cu totul', () => {
    const p = buildDayPost({ year: 2027, month: 4, day: 12 }, rows(...Array.from({ length: 4767 }, (_, i) => `Sfântul Mucenic N${i}`)))
    expect(p.text).not.toContain('Sfinții zilei')
    expect(p.note).toContain('4767')
  })
  it('4 sfinți → toți, fără „și alții”; 5 → 3', () => {
    const four = rows('Sfântul A', 'Sfântul B', 'Sfântul C', 'Sfântul D')
    expect(buildDayPost(D26, four).saints).toHaveLength(4)
    expect(buildDayPost(D26, four).text).not.toContain('și alții')
    expect(buildDayPost(D26, [...four, ...rows('Sfântul E').map(r => ({ ...r, id: 'z' }))]).saints).toEqual(['Sfântul A', 'Sfântul B', 'Sfântul C'])
  })
  it('sub 900 de caractere, fără nume tăiate la mijloc', () => {
    const p = buildDayPost(D26, rows(...'ABCDE'.split('').map(x => `Sfântul ${x} ${'lung '.repeat(48)}sfârșit${x}`)))
    expect(p.text.length).toBeLessThanOrEqual(MAX_LENGTH)
    for (const s of p.saints) expect(s).toMatch(/sfârșit[A-E]$/)
    expect(p.text).toContain('și alții')
    const huge = buildDayPost(D26, rows(`Sfântul ${'x'.repeat(400)}`))
    expect(huge.saints).toEqual([])
    expect(huge.note).toContain('prea lungi')
  })
  it('ș/ț cu virgulă și fără emoji în toate zilele anului', () => {
    for (let i = 0; i < 366; i++) {
      const d = new Date(2027, 0, 1 + i)
      const { text } = buildDayPost({ year: d.getFullYear(), month: d.getMonth() + 1, day: d.getDate() }, rows('Sfinţii Mucenici: Ştefan şi Ţiriac'))
      expect(text).not.toMatch(/[şţŞŢ]|\p{Extended_Pictographic}/u)
      expect(text).toContain('Sfinții Mucenici: Ștefan și Țiriac')
    }
  })
  it('dată imposibilă → eroare, nu text greșit', () => {
    expect(() => buildDayPost({ year: 2027, month: 2, day: 30 }, [])).toThrow()
  })
})

describe('numele', () => {
  it.each([
    ['Sfinții Mucenici: Diogen, care s-a săvârșit fiind ucis cu pietre, și Averchie, care s-a săvârşit prin sabie', 'Sfinții Mucenici: Diogen, care s-a săvârșit fiind ucis cu pietre, și Averchie, care s-a săvârșit prin sabie'],
    ['Sfântul Ierarh Grigorie (Kallidis) (1925)', 'Sfântul Ierarh Grigorie (Kallidis)'],
    ['Sfântul Prooroc Miheia (IX î. Hr.)', 'Sfântul Prooroc Miheia'],
    ['Sfântului Sfințit Mucenic Simeon, episcopul Persiei', 'Sfântul Sfințit Mucenic Simeon, episcopul Persiei'],
    ['Sfântul Cuvios Mucenic Vah cel Nou, nevoitor la Sava, care s-a săvârşit prin sabie (apr. 779-780).', 'Sfântul Cuvios Mucenic Vah cel Nou, nevoitor la Sava'],
  ])('%s', (a, b) => expect(shortName(a)).toBe(b))
  it.each([
    'Sfântul, Slăvitul şi întru tot lăudatul Apostol Andrei, cel Întâi chemat, ocrotitorul României', 'Sfântul Mare Mucenic Dimitrie, izvorâtorul de mir şi ocrotitorul Tesalonicului',
    'Cuviosul Ilarion', 'Sfinţi Mucenici Felix, Luciol', 'Cei 3628 Mucenici din Nicomidia', 'Soborul Sfântului Prooroc Ioan', 'Sfîntul Ierarh Ştefan',
  ])('sfânt: %s', n => expect(isSaintEntry(n)).toBe(true))
  it.each([
    'Duminica a III-a după Cincizecime', 'Săptămâna I din Postul Mare', 'Zi fara post', 'Dezlegare la pește', 'Gal. IV, 4-7. mt. II, 1-12', '1 Cor. I, 18-24', 'Sfintele Paşti',
    'Vinerea mare. Denia Prohodului Domnului', 'Înălțarea Domnului', 'Sfînta treime. Cincizecimea', 'Soborul Sfinților Ocrotitori ai Moldovei', 'Cuviosul Șio de Mgvin (Sărbătoare schimbătoare în joia dinaintea Postului Mare)', '.',
  ])('nu e sfânt: %s', n => expect(isSaintEntry(n)).toBe(false))
})

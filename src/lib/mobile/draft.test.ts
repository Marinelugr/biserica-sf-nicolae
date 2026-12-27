import { describe, expect, it } from 'vitest'
import { DRAFT_TYPES, draftTitle, emptyPayload, isDay, sanitizeDraft, withDefaults, type DraftDoc } from './draft'

const ID = 'mAbCdEfGh12'
const base = (payload: object, type = 'stire') => sanitizeDraft({ type, title: 'T', payload, rev: 3 }, ID)

describe('ciorna: validare', () => {
  it('data: doar zile reale; galeria: doar din listă', () => {
    expect(isDay('2026-02-30')).toBe(false)
    expect(base({ date: '2026-12-24' }).payload.date).toBe('2026-12-24')
    expect(base({ date: '2026-13-01' }).payload.date).toBeNull()
    expect(base({ gallery: 'donatii' }, 'galerie').payload.gallery).toBe('donatii')
    expect(base({ gallery: 'constructor' }, 'galerie').payload.gallery).toBeNull()
  })
  it('video: cel mult 5, doar adrese http(s), fără cele locale', () => {
    const v = (i: number) => ({ id: `v${i}`, url: `https://s/video/${i}.mp4`, name: 'x', size: 5 })
    expect(base({ videos: [v(1), { id: 'l', url: '', local: true }, { id: 'j', url: 'javascript:alert(1)' }] }).payload.videos).toEqual([v(1)])
    expect(() => base({ videos: Array.from({ length: 6 }, (_, i) => v(i)) })).toThrow(/Maximum 5/)
    expect(() => base({ photos: Array.from({ length: 101 }, () => ({})) })).toThrow(/Maximum 100/)
  })
  it('ciornele salvate de versiunea veche primesc câmpurile noi', () => {
    const old = { clientId: ID, type: 'stire', title: 'Vechi', rev: 1, targetId: null, payload: { text: 'a', photos: [], coverId: null, category: 'X', scheduleAt: null, zileAfisare: 7, textLocked: false } } as unknown as DraftDoc
    const d = withDefaults(old)
    expect(d.payload).toMatchObject({ text: 'a', category: 'X', videos: [], date: null, gallery: null })
  })
  it('titlul din liste', () => {
    expect(draftTitle('stire', '')).toBe('Fără titlu')
    expect(draftTitle('galerie', '', 'paroh')).toBe('Poze: Preotul paroh')
    for (const t of DRAFT_TYPES) expect(emptyPayload(t).videos).toEqual([])
  })
})

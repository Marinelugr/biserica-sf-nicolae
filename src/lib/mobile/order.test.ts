import { describe, expect, it } from 'vitest'
import { chronoCompare, mergeChronological, move } from './order'
import { parseExifDate } from './exif'

describe('ordinea pozelor', () => {
  it('EXIF, apoi lastModified, apoi selecția', () => {
    const p = [
      { id: 'c', takenAt: 3000, lastModified: 1, seq: 0 },
      { id: 'a', takenAt: 1000, lastModified: 9, seq: 1 },
      { id: 'x', takenAt: null, lastModified: 2000, seq: 2 },
      { id: 'y', takenAt: null, lastModified: null, seq: 3 },
      { id: 'z', takenAt: null, lastModified: null, seq: 4 },
    ]
    expect([...p].sort(chronoCompare).map(x => x.id)).toEqual(['a', 'x', 'c', 'y', 'z'])
  })
  it('pozele adăugate se intercalează cronologic fără să strice ordinea manuală', () => {
    const existing = [{ id: 'b', takenAt: 2000, seq: 0 }, { id: 'd', takenAt: 4000, seq: 1 }]
    const out = mergeChronological(existing, [{ id: 'e', takenAt: 5000, seq: 3 }, { id: 'c', takenAt: 3000, seq: 2 }])
    expect(out.map(x => x.id)).toEqual(['b', 'c', 'd', 'e'])
  })
  it('mută', () => {
    expect(move(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a'])
    expect(move(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b'])
  })
  it('data EXIF', () => {
    expect(parseExifDate('2026:12:25 09:30:00')).toBe(Date.UTC(2026, 11, 25, 9, 30, 0))
    expect(parseExifDate('0000:00:00 00:00:00')).toBeNull()
    expect(parseExifDate(null)).toBeNull()
  })
})

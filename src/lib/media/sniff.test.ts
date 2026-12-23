import { describe, it, expect } from 'vitest'
import { sniffMedia } from './sniff'

const bytes = (...parts: (number[] | string)[]) => {
  const out: number[] = []
  for (const p of parts) out.push(...(typeof p === 'string' ? [...p].map(c => c.charCodeAt(0)) : p))
  while (out.length < 32) out.push(0)
  return new Uint8Array(out)
}
const ftyp = (brand: string) => bytes([0, 0, 0, 0x18], 'ftyp', brand, [0, 0, 0, 0])

describe('lista albă după primii octeți', () => {
  it.each([
    ['jpeg', bytes([0xff, 0xd8, 0xff, 0xe0]), 'image/jpeg'],
    ['png', bytes([0x89], 'PNG', [0x0d, 0x0a, 0x1a, 0x0a]), 'image/png'],
    ['gif', bytes('GIF89a'), 'image/gif'],
    ['webp', bytes('RIFF', [1, 2, 3, 4], 'WEBP'), 'image/webp'],
    ['heic', ftyp('heic'), 'image/heic'],
    ['heif', ftyp('mif1'), 'image/heif'],
    ['mp4', ftyp('isom'), 'video/mp4'],
    ['mp4 (mp42)', ftyp('mp42'), 'video/mp4'],
    ['mov', ftyp('qt  '), 'video/quicktime'],
    ['webm', bytes([0x1a, 0x45, 0xdf, 0xa3]), 'video/webm'],
  ])('%s', (_n, b, mime) => {
    expect(sniffMedia(b)?.mime).toBe(mime)
  })

  it('refuză un .exe redenumit .jpg (MZ)', () => {
    expect(sniffMedia(bytes('MZ', [0x90, 0, 3, 0]))).toBeNull()
  })

  it('refuză SVG, PDF, HTML, ZIP, AVIF', () => {
    expect(sniffMedia(bytes('<svg xmlns="http://www.w3.org/2000/svg">'))).toBeNull()
    expect(sniffMedia(bytes('%PDF-1.7'))).toBeNull()
    expect(sniffMedia(bytes('<!DOCTYPE html>'))).toBeNull()
    expect(sniffMedia(bytes('PK', [3, 4]))).toBeNull()
    expect(sniffMedia(ftyp('avif'))).toBeNull()
  })

  it('refuză fișiere prea scurte', () => {
    expect(sniffMedia(new Uint8Array([0xff, 0xd8, 0xff]))).toBeNull()
  })
})

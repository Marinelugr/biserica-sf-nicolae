// Tipul real al fișierului, după primii octeți (nu după extensie sau după `type` din browser).
// Lista albă e intenționat scurtă: fără SVG (poate conține script), fără PDF (admin-ul nu folosește PDF).

export type MediaKind = 'image' | 'video'

export interface Sniffed { mime: string; kind: MediaKind; ext: string }

const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis'])
const HEIF_BRANDS = new Set(['mif1', 'msf1'])
const MP4_BRANDS = new Set(['isom', 'iso2', 'iso4', 'iso5', 'iso6', 'mp41', 'mp42', 'avc1', 'M4V ', 'M4VP', 'dash', '3gp4', '3gp5', '3gp6', '3g2a', 'mmp4', 'MSNV'])

/** Câți octeți trebuie citiți ca detectarea să fie sigură. */
export const SNIFF_BYTES = 32

function ascii(b: Uint8Array, start: number, end: number): string {
  return String.fromCharCode(...b.subarray(start, end))
}

export function sniffMedia(bytes: Uint8Array): Sniffed | null {
  const b = bytes
  if (b.length < 12) return null
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: 'image/jpeg', kind: 'image', ext: 'jpg' }
  if (b[0] === 0x89 && ascii(b, 1, 4) === 'PNG' && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a) return { mime: 'image/png', kind: 'image', ext: 'png' }
  const gif = ascii(b, 0, 6)
  if (gif === 'GIF87a' || gif === 'GIF89a') return { mime: 'image/gif', kind: 'image', ext: 'gif' }
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP') return { mime: 'image/webp', kind: 'image', ext: 'webp' }
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { mime: 'video/webm', kind: 'video', ext: 'webm' }

  const box = ascii(b, 4, 8)
  if (box === 'ftyp') {
    const brand = ascii(b, 8, 12)
    if (HEIC_BRANDS.has(brand)) return { mime: 'image/heic', kind: 'image', ext: 'heic' }
    if (HEIF_BRANDS.has(brand)) return { mime: 'image/heif', kind: 'image', ext: 'heif' }
    if (brand === 'qt  ') return { mime: 'video/quicktime', kind: 'video', ext: 'mov' }
    if (MP4_BRANDS.has(brand)) return { mime: 'video/mp4', kind: 'video', ext: 'mp4' }
    return null // ex. avif, crx: nu sunt în lista albă
  }
  // QuickTime vechi, fără ftyp
  if (box === 'moov' || box === 'wide' || box === 'mdat') return { mime: 'video/quicktime', kind: 'video', ext: 'mov' }
  return null
}

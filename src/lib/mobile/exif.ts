// Citire minimală EXIF din JPEG (doar DateTimeOriginal și Orientation), în browser, înainte de comprimare
// (comprimarea în canvas șterge EXIF-ul). Fără bibliotecă: parcurge segmentul APP1 „Exif”.

export interface ExifInfo { takenAt: number | null; orientation: number | null }

export function readExif(buf: ArrayBuffer): ExifInfo {
  const none = { takenAt: null, orientation: null }
  const v = new DataView(buf)
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return none
  let off = 2
  while (off + 4 <= v.byteLength) {
    const marker = v.getUint16(off)
    const len = v.getUint16(off + 2)
    if ((marker & 0xff00) !== 0xff00 || len < 2) return none
    if (marker === 0xffe1 && off + 10 <= v.byteLength && v.getUint32(off + 4) === 0x45786966) return parseTiff(v, off + 10, Math.min(v.byteLength, off + 2 + len))
    if (marker === 0xffda) return none // începutul imaginii: fără EXIF
    off += 2 + len
  }
  return none
}

function parseTiff(v: DataView, start: number, end: number): ExifInfo {
  const out: ExifInfo = { takenAt: null, orientation: null }
  if (start + 8 > end) return out
  const le = v.getUint16(start) === 0x4949
  const u16 = (o: number) => v.getUint16(o, le)
  const u32 = (o: number) => v.getUint32(o, le)
  const ascii = (o: number, n: number) => { let s = ''; for (let i = 0; i < n && o + i < end; i++) { const c = v.getUint8(o + i); if (!c) break; s += String.fromCharCode(c) } return s }

  const readIfd = (ifdOff: number, cb: (tag: number, type: number, count: number, valOff: number) => void) => {
    const at = start + ifdOff
    if (at + 2 > end) return
    const n = u16(at)
    for (let i = 0; i < n; i++) {
      const e = at + 2 + i * 12
      if (e + 12 > end) return
      cb(u16(e), u16(e + 2), u32(e + 4), e + 8)
    }
  }

  let exifIfd = 0
  let dateTime: string | null = null
  readIfd(u32(start + 4), (tag, _type, count, valOff) => {
    if (tag === 0x0112) out.orientation = u16(valOff)
    if (tag === 0x8769) exifIfd = u32(valOff)
    if (tag === 0x0132 && count >= 19) dateTime = ascii(start + u32(valOff), 19)
  })
  let original: string | null = null
  if (exifIfd) readIfd(exifIfd, (tag, _type, count, valOff) => {
    if (tag === 0x9003 && count >= 19) original = ascii(start + u32(valOff), 19)
  })
  out.takenAt = parseExifDate(original ?? dateTime)
  if (out.orientation !== null && (out.orientation < 1 || out.orientation > 8)) out.orientation = null
  return out
}

/** „YYYY:MM:DD HH:MM:SS” (ora locală a aparatului) → milisecunde (tratată ca UTC, doar pentru ordonare). */
export function parseExifDate(s: string | null): number | null {
  const m = s && /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(s)
  if (!m || m[1] === '0000') return null
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])
  return Number.isFinite(t) ? t : null
}

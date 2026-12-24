import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { readExif } from './exif'

const ab = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer

describe('readExif', () => {
  it('citește DateTimeOriginal și Orientation dintr-un JPEG', async () => {
    for (const orientation of [1, 3, 6, 8]) {
      const buf = await sharp({ create: { width: 40, height: 20, channels: 3, background: '#a33' } })
        .jpeg().withMetadata({ orientation }).withExifMerge({ IFD2: { DateTimeOriginal: '2026:12:25 09:30:0' + orientation } }).toBuffer()
      expect(readExif(ab(buf))).toEqual({ orientation, takenAt: Date.UTC(2026, 11, 25, 9, 30, orientation) })
    }
  })
  it('fără EXIF / nu e JPEG → null, fără excepții', async () => {
    const plain = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#fff' } }).jpeg().toBuffer()
    expect(readExif(ab(plain))).toEqual({ takenAt: null, orientation: null })
    expect(readExif(new TextEncoder().encode('MZ nu e jpeg').buffer as ArrayBuffer)).toEqual({ takenAt: null, orientation: null })
    expect(readExif(new ArrayBuffer(0))).toEqual({ takenAt: null, orientation: null })
    const cut = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#fff' } }).jpeg().withMetadata({ orientation: 6 }).toBuffer()
    expect(() => readExif(ab(cut.subarray(0, 30)))).not.toThrow()
  })
})

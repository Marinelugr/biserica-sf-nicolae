import { describe, it, expect } from 'vitest'
import { inboxPath, isInboxPath, libraryPath, sanitizeDisplayName } from './paths'

describe('căi și nume', () => {
  it('calea din inbox e un UUID nou, fără numele original', () => {
    const a = inboxPath('jpg'), b = inboxPath('jpg')
    expect(a).toMatch(/^inbox\/[0-9a-f-]{36}\.jpg$/)
    expect(a).not.toBe(b)
    expect(isInboxPath(a)).toBe(true)
    expect(isInboxPath(a.replace('.jpg', '-thumb.jpg'))).toBe(true)
  })

  it('extensia e validată (fără traversare sau caractere ciudate)', () => {
    expect(() => inboxPath('../x')).toThrow()
    expect(() => inboxPath('php5/../')).toThrow()
    expect(() => inboxPath('')).toThrow()
    expect(isInboxPath('inbox/../admin/x.jpg')).toBe(false)
    expect(isInboxPath('admin/123.jpg')).toBe(false)
  })

  it('biblioteca folosește prefixele obișnuite', () => {
    expect(libraryPath('image', 'webp', 1)).toMatch(/^admin\/1-telefon-[0-9a-f]{12}\.webp$/)
    expect(libraryPath('thumb', 'webp', 1)).toMatch(/^thumbnails\//)
    expect(libraryPath('video', 'mp4', 1)).toMatch(/^video\/1-telefon-[0-9a-f]{12}\.mp4$/)
  })

  it('numele afișat e curățat', () => {
    expect(sanitizeDisplayName('../../etc/passwd')).toBe('passwd')
    expect(sanitizeDisplayName('C:\\Users\\x\\IMG_0001.HEIC')).toBe('IMG_0001.HEIC')
    // „/” e separator de cale: rămâne doar ultima parte, fără < >
    expect(sanitizeDisplayName('<script>alert(1)</script>.jpg')).toBe('script.jpg')
    expect(sanitizeDisplayName('a\u0000b\u001fc.jpg')).toBe('abc.jpg')
    expect(sanitizeDisplayName('x'.repeat(500))).toHaveLength(120)
    expect(sanitizeDisplayName('   ')).toBeNull()
    expect(sanitizeDisplayName(42)).toBeNull()
  })

  it('numele afișat nu conține < > " \' `', () => {
    const n = sanitizeDisplayName('<img src=x onerror="a">\'`.jpg')!
    expect(n).not.toMatch(/[<>"'`]/)
  })
})

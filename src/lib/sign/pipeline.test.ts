import { describe, expect, it } from 'vitest'
import sharp from 'sharp'
import { renderCrop, renderPhoto } from '@/lib/imageProcessorServer'
import { SIGN, SIGN_TEXT, SIGN_TRACKING } from './config'
import { SIGN_GLYPHS } from './glyphs.generated'
import { signLayout } from './layout'
import { legibility } from './render.server'
import { signBounds } from './testkit'

const ASPECT = SIGN_GLYPHS.width / 100
const solid = (w: number, h: number, bg = '#556677', channels: 3 | 4 = 3) => sharp({ create: { width: w, height: h, channels, background: bg } })
const both = async (input: Buffer, mime = 'image/jpeg') => {
  const [s, p] = [await renderPhoto(input, mime, { sign: true }), await renderPhoto(input, mime, { sign: false })]
  return { s: s!, p: p!, box: await signBounds(s!.buffer, p!.buffer) }
}
const atBottom = (b: NonNullable<Awaited<ReturnType<typeof signBounds>>>) => {
  expect(b.wide).toBeGreaterThan(8) // orizontal
  expect(b.top).toBeGreaterThan(0.8)
  expect(b.bottom).toBeLessThan(1) // litere întregi, cu margine
  expect(b.left).toBeGreaterThan(0.02)
  expect(b.right).toBeLessThan(0.98)
  expect(Math.abs((b.left + b.right) / 2 - 0.5)).toBeLessThan(0.02)
}

describe('traseele generate', () => {
  it('corespund textului și spațierii din configurare (altfel: npm run sign:glyphs)', () => {
    expect(SIGN_GLYPHS.text).toBe(SIGN_TEXT)
    expect(SIGN_GLYPHS.tracking).toBe(SIGN_TRACKING)
    expect(SIGN_TEXT).toBe(SIGN_TEXT.toUpperCase())
  })
})

describe('așezarea', () => {
  it('poză orizontală: lățime 38–42%, litere între 14 și 48 px', () => {
    for (const [w, h] of [[2000, 1333], [1920, 1080], [1600, 1200], [1000, 750]]) {
      const b = signLayout(w, h, ASPECT, 'main')
      if (typeof b === 'string') throw new Error(b)
      expect(b.width / w).toBeGreaterThanOrEqual(0.38)
      expect(b.width / w).toBeLessThanOrEqual(0.42)
      expect(b.cap).toBeGreaterThanOrEqual(SIGN.minCap)
      expect(b.cap).toBeLessThanOrEqual(SIGN.maxCap)
    }
  })
  it('praguri: sub 500 px poza, sub 300 px miniatura', () => {
    expect(signLayout(499, 400, ASPECT, 'main')).toBe('small')
    expect(typeof signLayout(500, 400, ASPECT, 'main')).toBe('object')
    expect(signLayout(299, 300, ASPECT, 'thumb')).toBe('small')
    expect(typeof signLayout(300, 300, ASPECT, 'thumb')).toBe('object')
  })
  it('fără loc pe înălțime → omis, nu tăiat', () => expect(signLayout(2000, 30, ASPECT, 'main')).toBe('no-room'))
  it('umbra crește cu lumina; gradient doar pe fundal foarte luminos', () => {
    expect(legibility(0.9, 0).shadow).toBeGreaterThan(legibility(0.1, 0).shadow)
    expect(legibility(0.4, 0.1).gradient).toBe(0)
    expect(legibility(1, 0).gradient).toBeGreaterThan(0)
    expect(legibility(1, 0).gradient).toBeLessThanOrEqual(SIGN.gradientMax)
  })
})

describe('renderPhoto', () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8])('orientarea EXIF %i: poza dreaptă, semn orizontal jos', async orientation => {
    // colțul stânga-sus al pozei DREPTE e roșu; o stocăm întoarsă, ca aparatul foto
    const upright = await solid(1200, 800).composite([{ input: await solid(200, 200, '#ff0000').png().toBuffer(), left: 0, top: 0 }]).png().toBuffer()
    const stored = sharp(upright)
    // sharp aplică flip/flop după rotire: transformarea inversă orientării, în doi pași unde e nevoie
    const steps: Record<number, () => Promise<Buffer>> = {
      1: () => stored.png().toBuffer(), 2: () => stored.flop().png().toBuffer(), 3: () => stored.rotate(180).png().toBuffer(), 4: () => stored.flip().png().toBuffer(),
      5: async () => sharp(await stored.rotate(90).png().toBuffer()).flop().png().toBuffer(), 6: () => stored.rotate(270).png().toBuffer(),
      7: async () => sharp(await stored.rotate(270).png().toBuffer()).flop().png().toBuffer(), 8: () => stored.rotate(90).png().toBuffer(),
    }
    const file = await sharp(await steps[orientation]()).jpeg({ quality: 95 }).withMetadata({ orientation }).toBuffer()
    const { s, box } = await both(file)
    expect([s.width, s.height]).toEqual([1200, 800])
    const px = await sharp(s.buffer).extract({ left: 50, top: 50, width: 1, height: 1 }).raw().toBuffer()
    expect(px[0]).toBeGreaterThan(200)
    expect(px[2]).toBeLessThan(60)
    atBottom(box!)
  })

  it('portret, pătrat, panoramă: semnul e întreg', async () => {
    for (const [w, h] of [[900, 1600], [1200, 1200], [3000, 600]]) atBottom((await both(await solid(w, h).jpeg().toBuffer())).box!)
  })

  it('fundal alb și negru: textul rămâne vizibil', async () => {
    atBottom((await both(await solid(1500, 1000, '#000000').jpeg().toBuffer())).box!)
    // pe alb diferența o fac umbra și gradientul fin, care pot coborî până la margine
    const white = (await both(await solid(1500, 1000, '#ffffff').jpeg().toBuffer())).box!
    expect(white.top).toBeGreaterThan(0.8)
    expect(white.right - white.left).toBeGreaterThan(0.36)
    expect(white.right - white.left).toBeLessThan(0.6)
  })

  it('PNG cu transparență rămâne PNG transparent; PNG opac devine WebP', async () => {
    const { s, box } = await both(await solid(1000, 700, { r: 200, g: 60, b: 60, alpha: 0 } as never, 4).png().toBuffer(), 'image/png')
    expect(s.contentType).toBe('image/png')
    const corner = await sharp(s.buffer).extract({ left: 0, top: 0, width: 1, height: 1 }).raw().toBuffer()
    expect(corner[3]).toBe(0)
    expect(box).not.toBeNull()
    expect((await renderPhoto(await solid(1000, 700, '#123456', 4).png().toBuffer(), 'image/png', { sign: true }))!.contentType).toBe('image/webp')
  })

  it('WebP rămâne WebP; alb-negru merge', async () => {
    const webp = await both(await solid(1000, 700).webp().toBuffer(), 'image/webp')
    expect(webp.s.contentType).toBe('image/webp')
    atBottom(webp.box!)
    atBottom((await both(await solid(1000, 700).toColourspace('b-w').jpeg().toBuffer())).box!)
  })

  it('GIF animat: neatins, fără semn', async () => {
    const frame = (v: number) => Buffer.alloc(600 * 400 * 3, v)
    const gif = await sharp(Buffer.concat([frame(20), frame(200)]), { raw: { width: 600, height: 800, channels: 3, pageHeight: 400 } as never }).gif({ delay: [100, 100] }).toBuffer()
    expect((await sharp(gif).metadata()).pages).toBe(2)
    const r = await renderPhoto(gif, 'image/gif', { sign: true })
    expect(r).toMatchObject({ untouched: true, signed: false, skipReason: 'animated' })
    expect(r!.buffer.equals(gif)).toBe(true)
  })

  it('poză mică: fără semn; miniatura sub 300 px: fără semn', async () => {
    const { s, box } = await both(await solid(480, 360).jpeg().toBuffer())
    expect([s.signed, s.skipReason, box]).toEqual([false, 'small', null])
    const tall = await both(await solid(700, 2000).jpeg().toBuffer()) // miniatură 168 px lățime
    expect(tall.s.signed).toBe(true)
    expect(await signBounds(tall.s.thumb!, tall.p.thumb!)).toBeNull()
  })

  it('miniatura de 480 px are semn propriu, întreg', async () => {
    const { s, p } = await both(await solid(1600, 1067).jpeg().toBuffer())
    atBottom((await signBounds(s.thumb!, p.thumb!))!)
  })

  it('GPS și restul EXIF-ului dispar', async () => {
    const file = await solid(1000, 700).jpeg().withExif({ IFD0: { Make: 'Telefon' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '47/1 1/1 0/1' } }).toBuffer()
    expect((await sharp(file).metadata()).exif).toBeDefined()
    const r = (await renderPhoto(file, 'image/jpeg', { sign: true }))!
    for (const b of [r.buffer, r.thumb!]) {
      const m = await sharp(b).metadata()
      expect([m.exif, m.xmp, m.iptc]).toEqual([undefined, undefined, undefined])
    }
  })

  it('greutatea crește cu cel mult 10% (poză cu detalii)', async () => {
    const noise = await sharp({ create: { width: 500, height: 333, channels: 3, background: '#888', noise: { type: 'gaussian', mean: 128, sigma: 40 } } }).resize(2000, 1333).jpeg({ quality: 92 }).toBuffer()
    const { s, p } = await both(noise)
    expect(s.buffer.length / p.buffer.length).toBeLessThan(1.1)
  })

  it('fișier care nu e poză → null', async () => expect(await renderPhoto(Buffer.from('nu e poză'), 'image/jpeg', { sign: true })).toBeNull())
})

describe('decupajele', () => {
  it('card 4:3 și Open Graph: JPEG progresiv, semn întreg chiar din portret sau panoramă', async () => {
    for (const [w, h] of [[1200, 1800], [3000, 700]]) for (const [cw, ch] of [[1000, 750], [1200, 630]]) {
      const input = await solid(w, h).jpeg().toBuffer()
      const o = { width: cw, height: ch, rotation: 0, focus: 'centre' } as const
      const [s, p] = [await renderCrop(input, { ...o, sign: true }), await renderCrop(input, { ...o, sign: false })]
      const m = await sharp(s).metadata()
      expect([m.format, m.isProgressive, m.width, m.height]).toEqual(['jpeg', true, cw, ch])
      atBottom((await signBounds(s, p))!)
    }
  })
})

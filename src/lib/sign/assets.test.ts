import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import sharp from 'sharp'
import { signBounds, type fakeStorage } from './testkit'

const h = vi.hoisted(() => ({ assets: [] as Record<string, unknown>[], settings: [] as Record<string, unknown>[], inbox: [] as Record<string, unknown>[], storage: null as unknown as ReturnType<typeof fakeStorage> }))
vi.mock('@/lib/prisma', async () => {
  const { table: t } = await import('./testkit')
  const setting = t(h.settings, 's')
  return {
    prisma: {
      mediaAsset: t(h.assets, 'a'), mediaInboxItem: t(h.inbox, 'i'), mediaPairing: { updateMany: async () => ({ count: 1 }) },
      setting: { ...setting, upsert: async ({ where, update, create }: { where: Record<string, unknown>; update: Record<string, unknown>; create: Record<string, unknown> }) => ((await setting.findUnique({ where })) ? setting.update({ where, data: update }) : setting.create({ data: create })) },
      $transaction: (ops: Promise<unknown>[]) => Promise.all(ops),
    },
  }
})
vi.mock('@/lib/media/storage.server', async () => { h.storage = (await import('./testkit')).fakeStorage(); return h.storage.module })

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'originale-'))
process.env.MEDIA_ORIGINALS_DIR = dir
const { ingestPhoto, renderVariant, findAsset, forCollection } = await import('./assets.server')
const { consumeItem, dismissItem, ingestImage } = await import('@/lib/media/inbox.server')
const { writeSignSettings } = await import('./settings.server')
const { originalsDir, readPrivate } = await import('./originals.server')
const { cropFile, cropsFor } = await import('./crops.server')

const originals = () => fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter(f => f.isFile()).map(f => f.name)
let shade = 0
const photo = (w = 1200, hgt = 800) => sharp({ create: { width: w, height: hgt, channels: 3, background: { r: 60, g: 90, b: ++shade } } })
  .composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="red"/></svg>`), left: 0, top: 0 }]).jpeg().toBuffer()
const put = async (data: Buffer, over = {}) => (await ingestPhoto({ data, mime: 'image/jpeg', target: 'library', collection: 'content', ...over }))!

beforeEach(async () => {
  h.assets.length = 0; h.settings.length = 0; h.inbox.length = 0; h.storage.files.clear()
  fs.rmSync(dir, { recursive: true, force: true })
})
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }))

describe('registru și idempotență', () => {
  it('aceeași poză de două ori → aceeași adresă, un singur fișier, un singur original', async () => {
    const data = await photo()
    const [a, b] = [await put(data), await put(data)]
    expect(b.publicUrl).toBe(a.publicUrl)
    expect(h.assets).toHaveLength(1)
    expect(h.storage.files.size).toBe(2) // poza + miniatura
    expect(originals()).toEqual([`${a.originalHash}.jpg`])
  })

  it('poza semnată, descărcată și reîncărcată → nu primește al doilea semn', async () => {
    const a = await put(await photo())
    const downloaded = h.storage.at(a.publicUrl)
    const b = await put(downloaded, { mime: 'image/webp' })
    expect(b.publicUrl).toBe(a.publicUrl)
    fs.rmSync(dir, { recursive: true }) // și fără original: rămâne cum e, fără semn peste semn
    h.storage.files.delete(a.publicPath)
    const c = await put(downloaded, { mime: 'image/webp' })
    expect([c.signed, c.signOverride]).toEqual([false, 'off'])
  })

  it('fișierul public șters manual → se face din nou', async () => {
    const data = await photo()
    const a = await put(data)
    h.storage.files.clear()
    const b = await put(data)
    expect(b.publicUrl).not.toBe(a.publicUrl)
    expect(h.storage.at(b.publicUrl)).toBeDefined()
  })

  it('data fotografierii: din EXIF, altfel din browser', async () => {
    const exif = await sharp(await photo()).withExifMerge({ IFD2: { DateTimeOriginal: '2026:12:06 09:30:00' } }).toBuffer()
    expect((await put(exif, { takenAt: 5 })).takenAt?.toISOString()).toBe('2026-12-06T09:30:00.000Z')
    expect((await put(await photo(), { takenAt: 1700000000000 })).takenAt?.getTime()).toBe(1700000000000)
  })

  it('Storage căzut → nimic în registru', async () => {
    const spy = vi.spyOn(h.storage.module, 'putObject').mockRejectedValueOnce(new Error('503'))
    await expect(put(await photo())).rejects.toThrow('503')
    expect(h.assets).toHaveLength(0)
    spy.mockRestore()
  })
})

describe('versiuni noi (cache busting)', () => {
  it('rotire de 4 ori: semn mereu orizontal jos, adrese diferite, a patra = prima', async () => {
    const first = await put(await photo())
    const urls = [first.publicUrl]
    let cur = first
    for (let i = 1; i <= 4; i++) {
      cur = await renderVariant(cur, { rotateBy: 90 })
      urls.push(cur.publicUrl)
      expect([cur.width, cur.height]).toEqual(i % 2 ? [800, 1200] : [1200, 800])
      const plain = await renderVariant(cur, { override: 'off' })
      const box = (await signBounds(h.storage.at(cur.publicUrl), h.storage.at(plain.publicUrl)))!
      expect(box.top).toBeGreaterThan(0.85)
      expect(box.wide).toBeGreaterThan(8)
    }
    expect(new Set(urls.slice(0, 4)).size).toBe(4)
    expect(urls[4]).toBe(urls[0]) // refăcută din original: fără pierdere de calitate la fiecare rotire
    expect(originals()).toHaveLength(1)
  })

  it('„Fără semn” și înapoi: adresa se schimbă, versiunea veche rămâne valabilă', async () => {
    const a = await put(await photo())
    const off = await renderVariant(a, { override: 'off' })
    expect(off.signed).toBe(false)
    expect(off.publicUrl).not.toBe(a.publicUrl)
    expect(h.storage.at(a.publicUrl)).toBeDefined()
    expect((await renderVariant(off, { override: 'on' })).publicUrl).toBe(a.publicUrl)
  })

  it('fără original păstrat → mesaj clar', async () => {
    const a = await put(await photo())
    fs.rmSync(dir, { recursive: true })
    await expect(renderVariant(a, { rotateBy: 90 })).rejects.toThrow('Originalul acestei poze nu e păstrat')
  })
})

describe('ce primește semn', () => {
  it('implicit: conținut și produse da; icoane, coperți și portrete nu', async () => {
    const data = await photo()
    const got: Record<string, boolean> = {}
    for (const c of ['content', 'product', 'saint-icon', 'book-cover', 'portrait'] as const) got[c] = (await put(data, { collection: c })).signed
    expect(got).toEqual({ content: true, product: true, 'saint-icon': false, 'book-cover': false, portrait: false })
  })

  it('comutatoarele din admin; portretul nu primește nici forțat', async () => {
    await writeSignSettings({ enabled: true, product: false, saintIcon: true, bookCover: true })
    expect((await put(await photo(), { collection: 'saint-icon' })).signed).toBe(true)
    expect((await put(await photo(), { collection: 'product' })).signed).toBe(false)
    expect((await renderVariant(await put(await photo(), { collection: 'portrait' }), { override: 'on' })).signed).toBe(false)
    await writeSignSettings({ enabled: false })
    expect((await put(await photo())).signed).toBe(false)
  })

  it('„Fără semn” la încărcare', async () => expect((await put(await photo(), { noSign: true })).signed).toBe(false))
})

describe('de pe telefon', () => {
  const send = async (data: Buffer, collection?: 'book-cover') => ingestImage({ pairingId: null, userId: 'u', collection }, new File([new Uint8Array(data)], 'IMG 1.jpg', { type: 'image/jpeg' }))

  it('semnată de la primire; la folosire doar se mută', async () => {
    const it1 = await send(await photo())
    expect(it1.signed).toBe(true)
    const used = await consumeItem(it1.id, 'content')
    expect(used.url).toContain('/admin/')
    expect((await findAsset(used.url))?.signed).toBe(true)
    expect([...h.storage.files.keys()].some(k => k.startsWith('inbox/'))).toBe(false)
  })

  it('folosită drept copertă de carte → versiune fără semn; apoi în galerie → cu semn', async () => {
    const item = await send(await photo())
    const cover = await consumeItem(item.id, 'book-cover')
    expect(cover.signed).toBe(false)
    const again = await consumeItem(item.id, 'content')
    expect(again.signed).toBe(true)
    expect(again.url).not.toBe(cover.url)
    expect((await forCollection((await findAsset(again.url))!, 'book-cover')).signed).toBe(false)
    expect([...h.storage.files.keys()].some(k => k.startsWith('inbox/'))).toBe(false)
  })

  it('„Ignoră” șterge și originalul privat, dacă nu mai e folosit nicăieri', async () => {
    const data = await photo()
    const item = await send(data)
    await put(data)
    await dismissItem(item.id)
    expect(originals()).toHaveLength(1)
    const other = await send(await photo())
    await dismissItem(other.id)
    expect(originals()).toHaveLength(1)
  })
})

describe('depozitul privat', () => {
  it('refuză foldere publice, folderul aplicației și căi relative', () => {
    const at = (d: string) => () => originalsDir({ MEDIA_ORIGINALS_DIR: d }, '/home/parintel/parohie/app')
    for (const bad of ['/home/parintel/public_html/originale', '/home/parintel/x/public/y', '/home/parintel/parohie/app/originale', 'originale']) expect(at(bad)).toThrow()
    expect(at('/home/parintel/parohie-originale')()).toBe('/home/parintel/parohie-originale')
  })
  it('refuză un symlink spre public_html', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'link-'))
    fs.mkdirSync(path.join(root, 'public_html'))
    fs.symlinkSync(path.join(root, 'public_html'), path.join(root, 'orig'))
    process.env.MEDIA_ORIGINALS_DIR = path.join(root, 'orig')
    await expect(put(await photo())).rejects.toThrow('folder public')
    process.env.MEDIA_ORIGINALS_DIR = dir
    fs.rmSync(root, { recursive: true })
  })
  it('nu se poate ieși din folder; fișierele sunt 0600', async () => {
    for (const p of ['../../etc/passwd', 'ab/../../x.jpg', '/etc/passwd']) await expect(readPrivate(p)).rejects.toThrow('Cale nepermisă')
    const a = await put(await photo())
    expect(fs.statSync(path.join(dir, a.originalPath!)).mode & 0o777).toBe(0o600)
  })
  it('peste limită: original redus la 3000 px, fără EXIF', async () => {
    process.env.MEDIA_ORIGINALS_LIMIT_MB = '0'
    const a = await put(await sharp({ create: { width: 4000, height: 3000, channels: 3, background: '#345' } }).jpeg().toBuffer())
    delete process.env.MEDIA_ORIGINALS_LIMIT_MB
    expect(a.originalPath).toMatch(/\.redus\.webp$/)
    const m = await sharp((await readPrivate(a.originalPath!))!).metadata()
    expect([m.width, m.height, m.exif]).toEqual([3000, 2250, undefined])
    expect((await renderVariant(a, { rotateBy: 90 })).signed).toBe(true)
  })
})

describe('decupajele publice', () => {
  it('doar pentru poze semnate și folosite; numele de fișier e din listă', async () => {
    const a = await put(await photo())
    const none = await put(await photo(), { noSign: true })
    expect(await cropsFor([a.publicUrl, none.publicUrl, 'https://altundeva/x.jpg', null], 'card')).toEqual({ [a.publicUrl]: `/foto/${a.id}/card.jpg` })
    expect((await sharp((await cropFile(a.id, 'og.jpg'))!).metadata()).width).toBe(1200)
    expect(await cropFile(none.id, 'card.jpg')).toBeNull()
    expect(await cropFile(a.id, '../x')).toBeNull()
    expect(await cropFile('../../etc', 'card.jpg')).toBeNull()
    expect((await cropFile(a.id, 'og.jpg'))!.equals((await cropFile(a.id, 'og.jpg'))!)).toBe(true)
  })
})

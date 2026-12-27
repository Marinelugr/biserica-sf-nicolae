// Rutele publice de pe telefon: refuzurile trebuie să fie răspunsuri JSON clare, niciodată 500.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { generateToken, hashToken } from '@/lib/media/token'

interface Pairing { id: string; tokenHash: string; createdByUserId: string; itemCount: number; expiresAt: Date; revokedAt: Date | null; createdAt: Date }
const db: { pairings: Pairing[]; items: Record<string, unknown>[] } = { pairings: [], items: [] }

vi.mock('@/lib/prisma', () => ({
  prisma: {
    mediaPairing: {
      findUnique: async ({ where }: { where: { tokenHash?: string; id?: string } }) =>
        db.pairings.find(p => (where.tokenHash ? p.tokenHash === where.tokenHash : p.id === where.id)) ?? null,
      updateMany: async ({ where, data }: { where: { id: string; itemCount?: { lt?: number; gt?: number }; expiresAt?: { gt: Date } }; data: { itemCount: { increment?: number; decrement?: number } } }) => {
        const p = db.pairings.find(x => x.id === where.id)
        if (!p) return { count: 0 }
        if (where.itemCount?.lt !== undefined && !(p.itemCount < where.itemCount.lt)) return { count: 0 }
        if (where.itemCount?.gt !== undefined && !(p.itemCount > where.itemCount.gt)) return { count: 0 }
        if (where.expiresAt && !(p.expiresAt > where.expiresAt.gt)) return { count: 0 }
        if ('revokedAt' in where && p.revokedAt) return { count: 0 }
        p.itemCount += (data.itemCount.increment ?? 0) - (data.itemCount.decrement ?? 0)
        return { count: 1 }
      },
    },
    mediaInboxItem: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const item = { id: `i${db.items.length}`, createdAt: new Date(), ...data }
        db.items.push(item)
        return item
      },
    },
  },
}))
vi.mock('@/lib/media/storage.server', () => ({
  StorageNotConfigured: class extends Error {},
  putObject: vi.fn(async () => {}),
  removeObjects: vi.fn(async () => {}),
  publicUrl: (p: string) => `https://proiect.supabase.co/storage/v1/object/public/images/${p}`,
  signedUpload: vi.fn(async () => ({ signedUrl: 'https://x' })),
  moveObject: vi.fn(),
  readHead: vi.fn(),
}))
vi.mock('@/lib/sign/assets.server', () => ({
  AssetError: class extends Error {},
  ingestPhoto: async () => {
    const publicPath = `inbox/${crypto.randomUUID()}.webp`
    return { publicPath, publicUrl: `https://proiect.supabase.co/${publicPath}`, thumbPath: null, thumbUrl: null, width: 10, height: 10, signed: true }
  },
  forgetAssets: async () => {},
}))

const { POST } = await import('./route')
const { POST: VIDEO } = await import('../video/route')

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(60).fill(1)])
const EXE = new Uint8Array([0x4d, 0x5a, 0x90, 0, 3, 0, ...new Array(60).fill(0)])

function addPairing(over: Partial<Pairing> = {}) {
  const token = generateToken()
  db.pairings.push({ id: `p${db.pairings.length}`, tokenHash: hashToken(token), createdByUserId: 'u1', itemCount: 0, expiresAt: new Date(Date.now() + 60_000), revokedAt: null, createdAt: new Date(), ...over })
  return token
}

let ip = 0
function upload(token: string, bytes: Uint8Array, name = 'poza.jpg') {
  const fd = new FormData()
  fd.append('file', new File([bytes as BlobPart], name, { type: 'image/jpeg' }))
  return POST(new Request(`http://localhost/api/media/pairing/${token}/upload`, { method: 'POST', body: fd, headers: { 'x-forwarded-for': `10.0.0.${++ip % 250}` } }), { params: Promise.resolve({ token }) })
}

beforeEach(() => { db.pairings = []; db.items = [] })

describe('POST /api/media/pairing/[token]/upload', () => {
  it('token valid + JPEG → 201, nume nou în cale', async () => {
    const t = addPairing()
    const res = await upload(t, JPEG, 'IMG_0001 secret.jpg')
    expect(res.status).toBe(201)
    const item = db.items[0] as { storagePath: string; originalName: string }
    expect(item.storagePath).toMatch(/^inbox\/[0-9a-f-]{36}\.webp$/)
    expect(item.storagePath).not.toContain('IMG')
    expect(item.originalName).toBe('IMG_0001 secret.jpg')
  })

  it('token inventat (formă corectă) → 404', async () => {
    expect((await upload(generateToken(), JPEG)).status).toBe(404)
  })

  it('token cu formă greșită → 404', async () => {
    expect((await upload('abc', JPEG)).status).toBe(404)
    expect((await upload('', JPEG)).status).toBe(404)
  })

  it('token expirat → 410', async () => {
    const t = addPairing({ expiresAt: new Date(Date.now() - 1000) })
    const res = await upload(t, JPEG)
    expect(res.status).toBe(410)
    expect((await res.json()).code).toBe('expired')
  })

  it('token revocat → 410', async () => {
    const t = addPairing({ revokedAt: new Date() })
    const res = await upload(t, JPEG)
    expect(res.status).toBe(410)
    expect((await res.json()).code).toBe('revoked')
  })

  it('.exe redenumit .jpg → 415, nimic salvat', async () => {
    const t = addPairing()
    const res = await upload(t, EXE, 'poza.jpg')
    expect(res.status).toBe(415)
    expect(db.items).toHaveLength(0)
    expect(db.pairings[0].itemCount).toBe(0)
  })

  it('peste 25 MB → 413', async () => {
    const t = addPairing()
    const big = new Uint8Array(25 * 1024 * 1024 + 10)
    big.set([0xff, 0xd8, 0xff, 0xe0])
    expect((await upload(t, big)).status).toBe(413)
  })

  it('al 31-lea fișier → 429, primele 30 acceptate', async () => {
    const t = addPairing({ itemCount: 29 })
    expect((await upload(t, JPEG)).status).toBe(201)
    const res = await upload(t, JPEG)
    expect(res.status).toBe(429)
    expect((await res.json()).code).toBe('limit')
  })

  it('fără fișier → 400; corp corupt → 400', async () => {
    const t = addPairing()
    const empty = await POST(new Request('http://localhost/x', { method: 'POST', body: new FormData() }), { params: Promise.resolve({ token: t }) })
    expect(empty.status).toBe(400)
    const bad = await POST(new Request('http://localhost/x', { method: 'POST', headers: { 'content-type': 'multipart/form-data; boundary=z' }, body: '--z\r\nincomplet' }), { params: Promise.resolve({ token: t }) })
    expect(bad.status).toBe(400)
  })

  it('rate limit pe IP → 429 JSON', async () => {
    const t = addPairing()
    let last = 0
    for (let i = 0; i < 70; i++) {
      const fd = new FormData()
      const r = await POST(new Request('http://localhost/x', { method: 'POST', body: fd, headers: { 'x-forwarded-for': '9.9.9.9' } }), { params: Promise.resolve({ token: t }) })
      last = r.status
    }
    expect(last).toBe(429)
  })
})

describe('POST /api/media/pairing/[token]/video', () => {
  const call = (token: string, body: unknown) => VIDEO(new Request('http://localhost/x', { method: 'POST', body: JSON.stringify(body), headers: { 'x-forwarded-for': `10.1.0.${++ip % 250}` } }), { params: Promise.resolve({ token }) })

  it('video peste limită → 413 cu mesaj clar', async () => {
    const t = addPairing()
    const res = await call(t, { action: 'start', size: 300 * 1024 * 1024, type: 'video/mp4' })
    expect(res.status).toBe(413)
    expect((await res.json()).error).toMatch(/50 MB/)
  })

  it('tip neacceptat → 415; cerere invalidă → 400', async () => {
    const t = addPairing()
    expect((await call(t, { action: 'start', size: 1000, type: 'application/x-msdownload' })).status).toBe(415)
    expect((await call(t, { action: 'nimic' })).status).toBe(400)
  })

  it('video valid → URL semnat, rând „uploading”', async () => {
    const t = addPairing()
    const res = await call(t, { action: 'start', size: 1000, type: 'video/mp4', name: 'v.mp4' })
    expect(res.status).toBe(201)
    expect(db.items[0]).toMatchObject({ status: 'uploading', mime: 'video/mp4' })
  })
})

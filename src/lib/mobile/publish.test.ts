import { beforeEach, describe, expect, it, vi } from 'vitest'

type Row = Record<string, unknown> & { id: string }
const db = vi.hoisted(() => ({ article: new Map<string, Row>(), media: [] as Row[], draftsDeleted: 0 }))
vi.mock('@/lib/prisma', () => ({
  prisma: {
    article: {
      findUnique: async ({ where }: { where: { id?: string; slug?: string } }) => [...db.article.values()].find(a => (where.id ? a.id === where.id : a.slug === where.slug)) ?? null,
      create: async ({ data }: { data: Row }) => { if (db.article.has(data.id)) throw Object.assign(new Error('dup'), { code: 'P2002' }); db.article.set(data.id, data); return data },
      update: async ({ where, data }: { where: { id: string }; data: Row }) => { const a = { ...db.article.get(where.id)!, ...data }; db.article.set(where.id, a); return a },
    },
    mediaItem: {
      findMany: async ({ where }: { where: Row }) => db.media.filter(m => m.entityId === where.entityId),
      deleteMany: async ({ where }: { where: Row }) => { db.media = db.media.filter(m => m.entityId !== where.entityId) },
      createMany: async ({ data }: { data: Row[] }) => { const fresh = data.filter(d => !d.id || !db.media.some(m => m.id === d.id)); db.media.push(...fresh); return { count: fresh.length } },
    },
    priest: { findFirst: async () => null },
    mobileDraft: { deleteMany: async () => { db.draftsDeleted++ } },
    $transaction: async (ops: Promise<unknown>[]) => Promise.all(ops),
  },
}))

const { publishDraft, publishedAtFor } = await import('./publish.server')
const S = 'https://proba.supabase.co/storage/v1/object/public/images'
const ID = 'mAbCdEfGh12'
const photo = (n: number) => ({ id: `p${n}`, url: `${S}/admin/${n}.webp`, thumbnailUrl: null, seq: n })
const draft = (payload: object = {}, type = 'stire', title = 'Hram') => ({ type, title, rev: 1, payload: { text: 'Text', ...payload } })

beforeEach(() => { process.env.SUPABASE_URL = 'https://proba.supabase.co'; db.article.clear(); db.media = []; db.draftsDeleted = 0 })

describe('publicare de pe telefon', () => {
  it('trimisă de două ori (răspuns pierdut) → o singură postare', async () => {
    const a = await publishDraft('u', ID, draft({ photos: [photo(1)] }), 'publish')
    const b = await publishDraft('u', ID, draft({ photos: [photo(1), photo(2)] }), 'publish')
    expect(b.id).toBe(a.id)
    expect(b.url).toBe(a.url)
    expect(db.article.size).toBe(1)
    expect(db.media).toHaveLength(2)
  })
  it('două cereri simultane cu aceeași ciornă → o singură postare', async () => {
    const r = await Promise.all([1, 2, 3].map(() => publishDraft('u', ID, draft(), 'publish')))
    expect(new Set(r.map(x => x.id)).size).toBe(1)
    expect(db.article.size).toBe(1)
  })
  it('video: la sfârșitul textului; doar din folderul video al bibliotecii', async () => {
    const r = await publishDraft('u', ID, draft({ videos: [{ id: 'v', url: `${S}/video/a.mp4` }] }), 'publish')
    expect(db.article.get(r.id)!.contentRo).toBe(`<p>Text</p><video controls="true" preload="metadata" playsinline="true" src="${S}/video/a.mp4"></video>`)
    for (const url of ['https://evil.example/video/a.mp4', `${S}/admin/a.webp`]) {
      await expect(publishDraft('u', ID, draft({ videos: [{ id: 'v', url }] }), 'publish')).rejects.toMatchObject({ status: 400 })
    }
  })
  it('galerie: se adaugă la sfârșit, fără dubluri la reluare, cu limita galeriei', async () => {
    db.media.push({ id: 'vechi', url: `${S}/admin/0.webp`, entityId: 'main', order: 4 })
    const d = draft({ gallery: 'donatii', photos: [photo(1), photo(2)] }, 'galerie', '')
    const r = await publishDraft('u', ID, d, 'publish')
    await publishDraft('u', ID, d, 'publish')
    expect(r).toMatchObject({ kind: 'gallery', url: '/donatii', status: 'publicat' })
    expect(db.media.map(m => m.order)).toEqual([4, 5, 6])
    const many = draft({ gallery: 'donatii', photos: Array.from({ length: 30 }, (_, i) => photo(i + 10)) }, 'galerie', '')
    await expect(publishDraft('u', 'mAltaCiorna1', many, 'publish')).rejects.toThrow(/cel mult 30/)
    await expect(publishDraft('u', ID, draft({ gallery: 'donatii' }, 'galerie', ''), 'publish')).rejects.toThrow(/cel puțin o poză/)
    await expect(publishDraft('u', ID, draft({ photos: [photo(1)] }, 'galerie', ''), 'publish')).rejects.toThrow(/Alege galeria/)
  })
})

describe('data știrii', () => {
  const now = new Date('2026-12-27T10:00:00Z')
  it('gol / azi = acum; altă zi = ora 12 la Chișinău; viitor = refuz', () => {
    expect(publishedAtFor(null, null, now)).toEqual(now)
    expect(publishedAtFor('2026-12-27', null, now)).toEqual(now)
    expect(publishedAtFor('2026-12-20', null, now).toISOString()).toBe('2026-12-20T10:00:00.000Z')
    expect(() => publishedAtFor('2026-12-28', null, now)).toThrow(/viitor/)
  })
  it('editarea nu mută data postării dacă nu e schimbată', () => {
    const old = new Date('2026-12-01T17:35:00Z')
    expect(publishedAtFor('2026-12-01', old, now)).toBe(old)
    expect(publishedAtFor(null, old, now)).toBe(old)
    expect(publishedAtFor('2026-12-02', old, now).toISOString()).toBe('2026-12-02T10:00:00.000Z')
  })
})

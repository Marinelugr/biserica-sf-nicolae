// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Motorul ciornelor, cu IndexedDB și server imitate: salvare, repornire, reluarea încărcării, ștergere după publicare.
const disk = vi.hoisted(() => ({ drafts: new Map<string, unknown>(), blobs: new Map<string, unknown>() }))
vi.mock('./idb', () => {
  const of = (s: string) => (s === 'drafts' ? disk.drafts : disk.blobs)
  const key = (s: string, v: { id: string; doc: { clientId: string } }) => (s === 'drafts' ? v.doc.clientId : v.id)
  return {
    DRAFTS: 'drafts', BLOBS: 'blobs',
    idbAll: async (s: string) => [...of(s).values()], idbGet: async (s: string, k: string) => of(s).get(k),
    idbPut: async (s: string, v: never) => { of(s).set(key(s, v), v) }, idbDelete: async (s: string, k: string) => { of(s).delete(k) },
    storeFile: async (id: string, _c: string, f: File) => { disk.blobs.set(id, f) }, loadFile: async (id: string) => disk.blobs.get(id) ?? null,
  }
})
vi.mock('@/lib/media/clientPrepare', async orig => ({ ...(await orig<object>()), prepareImage: async (file: File) => ({ file, thumb: null, originalSize: file.size }) }))
const up = vi.hoisted(() => ({ photo: [] as unknown[], video: [] as unknown[], calls: 0 }))
vi.mock('@/lib/media/xhr', () => ({
  errorText: (r: { body: { error?: string } | null }) => r.body?.error ?? 'eroare',
  xhrSend: async () => { up.calls++; const r = up.photo.shift() ?? { status: 201, body: { id: `i${up.calls}` } }; if (r instanceof Error) throw r; return r },
  sendVideo: async () => { up.calls++; const r = up.video.shift() ?? { ok: true, item: { id: `i${up.calls}` } }; if (r instanceof Error) throw r; return r },
}))

let server: { url: string; method: string; body: Record<string, never> }[]
let publish: () => { status: number; body: unknown }
const start = async () => { vi.resetModules(); const e = (await import('./engine')).getEngine()!; await e.ready; return e }
const settle = (ms: number) => vi.advanceTimersByTimeAsync(ms)
const file = (name: string, size = 10, type = 'image/jpeg') => { const f = new File(['x'], name, { type, lastModified: 1 }); Object.defineProperty(f, 'size', { value: size }); return f }

beforeEach(() => {
  vi.useFakeTimers()
  disk.drafts.clear(); disk.blobs.clear(); localStorage.clear()
  up.photo = []; up.video = []; up.calls = 0; server = []
  publish = () => ({ status: 200, body: { kind: 'article', id: 'a', url: '/stiri/a', status: 'publicat' } })
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    server.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : null })
    const r = url.endsWith('/publish') ? publish() : url.endsWith('/use') ? { status: 200, body: { url: 'https://s/x', thumbnailUrl: null, width: 3, height: 2 } } : { status: 200, body: { saved: true } }
    return new Response(JSON.stringify(r.body), { status: r.status })
  })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('ciorne locale', () => {
  it('textul se salvează în telefon și pe server și revine după repornire', async () => {
    const e = await start()
    const id = e.create('stire')
    e.update(id, d => ({ ...d, title: 'Hram', payload: { ...d.payload, text: 'Text lung' } }))
    await settle(6000)
    expect(server.some(c => c.method === 'PUT' && c.url.endsWith(id))).toBe(true)
    const again = await start()
    expect(again.drafts.get(id)?.doc).toMatchObject({ title: 'Hram', payload: { text: 'Text lung' } })
  })
  it('închidere bruscă: copia de urgență din localStorage e folosită la repornire', async () => {
    const e = await start()
    const id = e.create('stire')
    await settle(10)
    const saved = disk.drafts.get(id) as { doc: { rev: number } }
    localStorage.setItem(`pm-mobil-rescue:${id}`, JSON.stringify({ ...saved, doc: { ...saved.doc, rev: 99, title: 'Ultima frază' } }))
    const again = await start()
    expect(again.drafts.get(id)?.doc.title).toBe('Ultima frază')
    expect(localStorage.length).toBe(0)
  })
  it('după publicare ciorna dispare din telefon; în stocarea locală nu rămâne nimic', async () => {
    const e = await start()
    const id = e.create('stire')
    e.update(id, d => ({ ...d, title: 'Hram' }))
    await e.addPhotos(id, [file('a.jpg')])
    await settle(500)
    const r = await e.publish(id, 'publish')
    expect(r?.url).toBe('/stiri/a')
    await settle(6000)
    expect(disk.drafts.size + disk.blobs.size + localStorage.length).toBe(0)
  })
  it('răspuns pierdut la publicare: cererea rămâne în așteptare și pleacă din nou cu aceeași ciornă', async () => {
    const e = await start()
    const id = e.create('stire')
    e.update(id, d => ({ ...d, title: 'Hram' }))
    await settle(6000)
    let n = 0
    const ok = publish
    publish = () => { if (++n === 1) throw new TypeError('rețea'); return ok() }
    expect(await e.publish(id, 'publish')).toBeNull()
    expect(e.drafts.get(id)?.pendingAction).toBe('publish')
    await settle(16_000)
    expect(e.results.get(id)?.status).toBe('publicat')
    const sent = server.filter(c => c.url.endsWith('/publish')) as unknown as { body: { draft: { clientId: string } } }[]
    expect(sent.map(s => s.body.draft.clientId)).toEqual([id, id])
  })
})

describe('încărcări', () => {
  it('întreruptă de rețea: se reia singură', async () => {
    const e = await start()
    const id = e.create('stire')
    up.photo = [new Error('Conexiunea s-a întrerupt'), { status: 503, body: null }]
    await e.addPhotos(id, [file('a.jpg')])
    await settle(100)
    expect(e.pendingPhotos(id)).toMatchObject({ total: 1, local: 1, failed: 0 })
    await settle(5000)
    expect(up.calls).toBe(3)
    expect(e.pendingPhotos(id).local).toBe(0)
  })
  it('aplicația închisă în timpul încărcării: poza și video pleacă la repornire', async () => {
    const e = await start()
    const id = e.create('stire')
    window.dispatchEvent(new Event('offline'))
    await e.addPhotos(id, [file('a.jpg')])
    await e.addVideos(id, [file('v.mp4', 1000, 'video/mp4')])
    await settle(400)
    expect(up.calls).toBe(0)
    expect(disk.blobs.size).toBe(2)
    const again = await start()
    await settle(500)
    expect(up.calls).toBe(2)
    expect(again.pendingPhotos(id).local).toBe(0)
    expect(again.drafts.get(id)?.doc.payload.videos[0].url).toBe('https://s/x')
    await settle(1000)
    expect(disk.blobs.size).toBe(0)
  })
  it('fișier respins de server: fără reluare automată, cu mesaj', async () => {
    const e = await start()
    const id = e.create('stire')
    up.photo = [{ status: 415, body: { error: 'Tip de fișier neacceptat.' } }]
    await e.addPhotos(id, [file('rau.jpg')])
    await settle(40_000)
    expect(up.calls).toBe(1)
    expect(e.pendingPhotos(id).failed).toBe(1)
  })
  it('video peste 50 MB sau alt tip: refuzat înainte de încărcare', async () => {
    const e = await start()
    const id = e.create('stire')
    expect(await e.addVideos(id, [file('mare.mov', 51 * 1024 * 1024, 'video/quicktime')])).toMatch(/limita este 50 MB/)
    expect(await e.addVideos(id, [file('a.txt', 5, 'text/plain')])).toMatch(/nu este un video/)
    expect(e.drafts.get(id)?.doc.payload.videos).toEqual([])
    expect(up.calls).toBe(0)
  })
  it('sesiune expirată: se oprește, păstrează totul și reia după login (repornire)', async () => {
    const e = await start()
    const id = e.create('stire')
    up.photo = [{ status: 401, body: { error: 'Sesiunea a expirat' } }]
    await e.addPhotos(id, [file('a.jpg')])
    await settle(40_000)
    expect(e.authOk).toBe(false)
    expect(up.calls).toBe(1)
    expect(e.pendingPhotos(id)).toMatchObject({ local: 1, failed: 0 })
    expect(e.unsent()).toBe(1)
    await e.forgetSynced()
    expect(e.drafts.has(id)).toBe(true)
    const again = await start()
    await settle(500)
    expect(again.pendingPhotos(id).local).toBe(0)
  })
})

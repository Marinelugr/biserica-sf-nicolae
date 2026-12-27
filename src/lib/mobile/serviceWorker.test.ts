import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import { beforeEach, describe, expect, it } from 'vitest'

// Rulează public/admin/sw-mobil.js cu un browser imitat: ce intră în cache și ce se întoarce offline.
const ORIGIN = 'https://parintelemarin.com'
const code = readFileSync('public/admin/sw-mobil.js', 'utf8')
interface FakeRes { status: number; type: string; redirected: boolean; body: string; clone(): FakeRes; text(): Promise<string> }
const res = (body: string, over: Partial<FakeRes> = {}): FakeRes => { const r: FakeRes = { status: 200, type: 'basic', redirected: false, body, clone: () => r, text: async () => body, ...over }; return r }
const abs = (u: string) => new URL(u, ORIGIN).href

let stores: Map<string, Map<string, FakeRes>>
let net: (url: string) => Promise<FakeRes>
let fetched: { url: string; credentials?: string }[]

function boot(version: string) {
  const handlers: Record<string, (e: unknown) => void> = {}
  const cache = (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map())
    const m = stores.get(name)!
    return { put: async (k: string, r: FakeRes) => { m.set(abs(k), r) }, match: async (k: string) => m.get(abs(k)) }
  }
  const self = { location: new URL(`${ORIGIN}/admin/sw-mobil.js?v=${version}`), addEventListener: (t: string, h: (e: unknown) => void) => { handlers[t] = h }, skipWaiting: async () => {}, clients: { claim: async () => {} } }
  vm.runInNewContext(code, {
    self, URL, Promise, setTimeout, clearTimeout,
    caches: { open: async (n: string) => cache(n), keys: async () => [...stores.keys()], delete: async (n: string) => stores.delete(n) },
    fetch: async (r: string | { url: string }, init?: { credentials?: string }) => { const url = abs(typeof r === 'string' ? r : r.url); fetched.push({ url, credentials: init?.credentials }); return net(url) },
  })
  const wait = async (type: string) => { let p: Promise<unknown> = Promise.resolve(); handlers[type]({ waitUntil: (x: Promise<unknown>) => { p = x } }); await p }
  return {
    install: () => wait('install'), activate: () => wait('activate'),
    get: async (path: string, mode = 'cors', method = 'GET') => { let p: Promise<FakeRes> | null = null; handlers.fetch({ request: { url: abs(path), mode, method }, respondWith: (x: Promise<FakeRes>) => { p = x } }); return p as Promise<FakeRes> | null },
  }
}
const cached = () => [...stores.values()].flatMap(m => [...m.keys()]).map(u => new URL(u).pathname)
const online = async (url: string) => res(url.endsWith('/m/aplicatie') ? 'SCHELET <script src="/_next/static/chunks/a-1.js"></script> "/_next/static/chunks/b.css"' : `net:${new URL(url).pathname}`)

beforeEach(() => { stores = new Map(); fetched = []; net = online })

describe('service worker', () => {
  it('la instalare păstrează doar fișiere publice, cerute fără cookie-uri', async () => {
    await boot('b1').install()
    expect(cached().sort()).toEqual(['/_next/static/chunks/a-1.js', '/_next/static/chunks/b.css', '/admin/icons/apple-touch-icon.png', '/admin/icons/icon-192.png', '/admin/offline.html', '/logo.png', '/m/aplicatie'])
    expect(fetched.every(f => f.credentials === 'omit')).toBe(true)
  })
  it('paginile de sub login, API-ul și RSC nu ajung niciodată în cache', async () => {
    const sw = boot('b1'); await sw.install()
    const before = cached().length
    for (const p of ['/admin/mobil', '/admin/mobil/nou?ciorna=x', '/admin/stiri', '/admin']) expect((await sw.get(p, 'navigate') as FakeRes).body).toBe(`net:${p.split('?')[0]}`)
    expect(await sw.get('/api/admin/mobil/posts')).toBeNull()
    expect(await sw.get('/admin/mobil?_rsc=1')).toBeNull()
    expect(await sw.get('/admin/mobil', 'navigate', 'POST')).toBeNull()
    expect(await sw.get('/stiri', 'navigate')).toBeNull()
    expect(cached()).toHaveLength(before)
  })
  it('offline: aplicația → scheletul public; alte pagini de admin → „Ești offline”', async () => {
    const sw = boot('b1'); await sw.install()
    net = async () => { throw new TypeError('offline') }
    expect((await sw.get('/admin/mobil/nou?ciorna=x', 'navigate') as FakeRes).body).toMatch(/^SCHELET/)
    expect((await sw.get('/admin/stiri', 'navigate') as FakeRes).body).toBe('net:/admin/offline.html')
    expect((await sw.get('/_next/static/chunks/a-1.js') as FakeRes).body).toBe('net:/_next/static/chunks/a-1.js')
  })
  it('deploy nou: cache-urile vechi (și cele din prima versiune) se șterg', async () => {
    stores.set('pm-mobil-shell-pm-mobil-v1', new Map([[abs('/admin/mobil'), res('pagină de sub login')]]))
    stores.set('altceva', new Map())
    const a = boot('b1'); await a.install(); await a.activate()
    const b = boot('b2'); await b.install(); await b.activate()
    expect([...stores.keys()].sort()).toEqual(['altceva', 'pm-mobil-b2'])
    expect(cached()).not.toContain('/admin/mobil')
  })
  it('redirect către login sau eroare la descărcare → instalarea eșuează, nu se păstrează', async () => {
    net = async url => (url.endsWith('/m/aplicatie') ? res('login', { redirected: true }) : online(url))
    await expect(boot('b1').install()).rejects.toThrow()
    expect(cached()).not.toContain('/m/aplicatie')
  })
})

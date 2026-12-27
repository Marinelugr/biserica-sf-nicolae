import { beforeEach, describe, expect, it, vi } from 'vitest'

// Toate rutele aplicației de pe telefon: fără sesiune 401, sesiune peste 30 de zile 401 `reauth`, altă origine 403.
const state = vi.hoisted(() => ({ session: null as unknown, touched: 0 }))
vi.mock('@/auth', () => ({ auth: async () => state.session }))
vi.mock('@/lib/prisma', () => {
  const touch = new Proxy({}, { get: () => async () => { state.touched++; return null } })
  return { prisma: new Proxy({}, { get: () => touch }) }
})

type Handler = (req: Request, ctx: { params: Promise<{ clientId: string; id: string }> }) => Promise<Response>
const mods = {
  posts: () => import('./posts/route'), drafts: () => import('./drafts/route'), draft: () => import('./drafts/[clientId]/route'),
  publish: () => import('./publish/route'), unpublish: () => import('./unpublish/route'), delete: () => import('./delete/route'),
  edit: () => import('./edit/route'), rotate: () => import('./rotate/route'), storage: () => import('./storage/route'),
  photo: () => import('../media/phone/upload/route'), video: () => import('../media/phone/video/route'), use: () => import('../media/inbox/[id]/use/route'),
}
const routes: [string, keyof typeof mods, string][] = [
  ['GET', 'posts', ''], ['GET', 'drafts', ''], ['GET', 'draft', ''], ['GET', 'storage', ''],
  ['PUT', 'draft', ''], ['DELETE', 'draft', ''], ['POST', 'publish', ''], ['POST', 'unpublish', ''], ['POST', 'delete', ''], ['POST', 'edit', ''], ['POST', 'rotate', ''],
  ['POST', 'photo', 'media'], ['POST', 'video', 'media'], ['POST', 'use', 'media'],
]
const call = async (method: string, mod: keyof typeof mods, headers: Record<string, string> = {}) => {
  const handler = ((await mods[mod]()) as unknown as Record<string, Handler>)[method]
  const req = new Request('https://parintelemarin.com/api/x', { method, body: method === 'GET' ? undefined : '{}', headers: { host: 'parintelemarin.com', 'content-type': 'application/json', ...headers } })
  return handler(req, { params: Promise.resolve({ clientId: 'mAbCdEfGh12', id: 'x' }) })
}
const own = { origin: 'https://parintelemarin.com' }
const login = (daysAgo: number) => { state.session = { user: { id: 'u1' }, authAt: Date.now() / 1000 - daysAgo * 86_400 } }
beforeEach(() => { state.session = null; state.touched = 0 })

describe('rutele aplicației de pe telefon', () => {
  it.each(routes)('%s %s fără sesiune → 401, fără să atingă baza', async (method, mod) => {
    const r = await call(method, mod, own)
    expect(r.status).toBe(401)
    expect(r.headers.get('cache-control')).toMatch(/no-store/)
    expect(state.touched).toBe(0)
  })
  it.each(routes.filter(r => r[0] !== 'GET'))('%s %s de pe alt site sau fără origine → 403', async (method, mod) => {
    login(1)
    for (const headers of [{ origin: 'https://evil.example' }, {}, { ...own, 'sec-fetch-site': 'cross-site' }] as Record<string, string>[]) {
      const r = await call(method, mod, headers)
      expect(r.status).toBe(403)
      expect((await r.json()).code).toBe('csrf')
    }
    expect(state.touched).toBe(0)
  })
  it.each(routes.filter(r => r[2] === ''))('%s %s la peste 30 de zile de la login → 401 reauth', async (method, mod) => {
    login(31)
    const r = await call(method, mod, own)
    expect(r.status).toBe(401)
    expect((await r.json()).code).toBe('reauth')
  })
  it('limita pe minut: după 120 de acțiuni → 429', async () => {
    login(1)
    ;(state.session as { user: { id: string } }).user.id = 'u-limita'
    let last = 0
    for (let i = 0; i < 121; i++) last = (await call('POST', 'unpublish', own)).status
    expect(last).toBe(429)
  })
})

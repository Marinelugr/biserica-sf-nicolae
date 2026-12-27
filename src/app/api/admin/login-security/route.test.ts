import { beforeEach, describe, expect, it, vi } from 'vitest'

const s = vi.hoisted(() => ({ session: null as unknown, unlocked: [] as string[] }))
vi.mock('@/auth', () => ({ auth: async () => s.session }))
vi.mock('@/lib/login/guard.server', () => ({ guardPassword: vi.fn(), securityOverview: async () => ({ failures: [], blocks: [] }), unlock: async (id: string) => { s.unlocked.push(id); return id !== 'lipsa' } }))
vi.mock('@/lib/prisma', () => ({ prisma: {} }))
const { GET, POST } = await import('./route')
const post = (body: unknown, headers: Record<string, string> = { origin: 'https://parintelemarin.com' }) =>
  POST(new Request('https://parintelemarin.com/api/admin/login-security', { method: 'POST', body: JSON.stringify(body), headers: { host: 'parintelemarin.com', ...headers } }))
beforeEach(() => { s.session = { user: { id: 'u1' } }; s.unlocked = [] })

describe('/api/admin/login-security', () => {
  it('fără sesiune → 401', async () => {
    s.session = null
    expect((await GET()).status).toBe(401)
    expect((await post({ id: 'a' })).status).toBe(401)
    expect(s.unlocked).toEqual([])
  })
  it('de pe alt site → 403; cerere greșită → 400; blocare inexistentă → 404', async () => {
    expect((await post({ id: 'a' }, { origin: 'https://evil.example' })).status).toBe(403)
    expect((await post({})).status).toBe(400)
    expect((await post({ id: 'lipsa' })).status).toBe(404)
  })
  it('cel mult 5 deblocări în 15 minute', async () => {
    s.session = { user: { id: 'u2' } }
    const codes = []
    for (let i = 0; i < 6; i++) codes.push((await post({ id: 'a' })).status)
    expect(codes).toEqual([200, 200, 200, 200, 200, 429])
  })
})

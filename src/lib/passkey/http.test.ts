import bcrypt from 'bcryptjs'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ session: null as unknown, hash: '' }))
vi.mock('@/auth', () => ({ auth: async () => state.session }))
vi.mock('@/lib/prisma', () => ({
  prisma: { user: { findUnique: async () => ({ id: 'u1', password: state.hash }) } },
}))

const { requireRecentPassword, limitLogin } = await import('./http.server')
const now = () => Math.floor(Date.now() / 1000)
const code = async (p: Promise<unknown>) => { try { await p; return 'ok' } catch (e) { return (e as { code?: string }).code } }

describe('reconfirmare la înregistrarea unui passkey', () => {
  beforeEach(async () => { state.hash = state.hash || await bcrypt.hash('parola-corecta', 4) })

  it('login cu parola acum 2 minute → fără parolă', async () => {
    state.session = { user: { id: 'u1', email: 'a@b.md' }, authMethod: 'password', authAt: now() - 120 }
    expect(await requireRecentPassword(undefined)).toBe('u1')
  })

  it('login cu parola acum 11 minute → cere parola; parola corectă trece, greșită nu', async () => {
    state.session = { user: { id: 'u2', email: 'a@b.md' }, authMethod: 'password', authAt: now() - 11 * 60 }
    expect(await code(requireRecentPassword(undefined))).toBe('reauth')
    expect(await code(requireRecentPassword('gresita'))).toBe('reauth')
    expect(await requireRecentPassword('parola-corecta')).toBe('u2')
  })

  it('sesiune pornită cu passkey (ex. telefon furat) → nu poate adăuga alt passkey fără parolă', async () => {
    state.session = { user: { id: 'u3', email: 'a@b.md' }, authMethod: 'passkey', authAt: now() }
    expect(await code(requireRecentPassword(undefined))).toBe('reauth')
    expect(await requireRecentPassword('parola-corecta')).toBe('u3')
  })

  it('sesiune veche, fără metadate (dinainte de această versiune) → cere parola', async () => {
    state.session = { user: { id: 'u4', email: 'a@b.md' } }
    expect(await code(requireRecentPassword(undefined))).toBe('reauth')
  })

  it('confirmarea parolei: max 5 încercări / 15 min / utilizator', async () => {
    state.session = { user: { id: 'u5', email: 'a@b.md' }, authMethod: 'passkey', authAt: now() }
    const codes = []
    for (let i = 0; i < 6; i++) codes.push(await code(requireRecentPassword('gresita')))
    expect(codes).toEqual(['reauth', 'reauth', 'reauth', 'reauth', 'reauth', 'rate'])
  })

  it('fără sesiune → 401', async () => {
    state.session = null
    expect(await code(requireRecentPassword('parola-corecta'))).toBe('auth')
  })
})

describe('rate limit login pe IP', () => {
  it('adrese inventate în fața X-Forwarded-For nu ocolesc limita', () => {
    const results = []
    for (let i = 0; i < 12; i++) {
      try { limitLogin('verify', new Headers({ 'x-forwarded-for': `10.9.${i}.1, 203.0.113.200` })); results.push('ok') } catch (e) { results.push((e as { code: string }).code) }
    }
    expect(results.slice(0, 10).every(r => r === 'ok')).toBe(true)
    expect(results.slice(10)).toEqual(['rate', 'rate'])
  })
})

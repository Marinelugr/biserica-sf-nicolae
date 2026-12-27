import bcrypt from 'bcryptjs'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// Baza imitată: aceleași garanții ca Postgres (cheie unică, scriere condiționată de `version`).
type Row = Record<string, unknown> & { id: string; key: string; kind: string; attempts: number; level: number; version: number; lockedUntil: Date | null; lastAt: Date }
const db = vi.hoisted(() => ({ throttle: new Map<string, Row>(), failures: [] as Record<string, unknown>[], users: [] as Record<string, unknown>[], down: false, userDown: false, n: 0 }))
vi.mock('@/lib/prisma', () => {
  const tick = async () => { await Promise.resolve(); if (db.down) throw Object.assign(new Error('x'), { code: 'P2021' }) }
  const hit = (r: Row, w: Record<string, unknown>) => Object.entries(w).every(([k, v]) => {
    if (v instanceof Date) return (r[k] as Date | null)?.getTime() === v.getTime()
    if (v && typeof v === 'object') return 'gt' in v ? r[k] != null && (r[k] as number) > (v.gt as number) : 'in' in v ? (v.in as unknown[]).includes(r[k]) : 'lt' in v ? (r[k] as Date) < (v.lt as Date) : false
    return r[k] === v
  })
  const loginThrottle = {
    findUnique: async ({ where }: { where: { key: string } }) => { await tick(); const r = db.throttle.get(where.key); return r ? { ...r } : null },
    create: async ({ data }: { data: Row }) => { await tick(); if (db.throttle.has(data.key)) throw Object.assign(new Error('dup'), { code: 'P2002' }); db.throttle.set(data.key, { ...data, version: 0, id: `t${++db.n}` }) },
    updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
      await tick(); let count = 0
      for (const r of db.throttle.values()) if (hit(r, where)) { count++; for (const [k, v] of Object.entries(data)) { const o = v as { increment?: number; decrement?: number } | null; r[k] = o && typeof o === 'object' && !(o instanceof Date) ? (r[k] as number) + (o.increment ?? 0) - (o.decrement ?? 0) : v } }
      return { count }
    },
    deleteMany: async ({ where }: { where: Record<string, unknown> }) => { await tick(); let count = 0; for (const [k, r] of db.throttle) if (hit(r, where)) { db.throttle.delete(k); count++ } return { count } },
    findMany: async ({ where }: { where: Record<string, unknown> }) => [...db.throttle.values()].filter(r => hit(r, where)),
  }
  return { prisma: {
    loginThrottle,
    loginFailure: { create: async ({ data }: { data: Record<string, unknown> }) => { await tick(); db.failures.push(data) }, deleteMany: async () => ({ count: 0 }), findMany: async () => [...db.failures].reverse().slice(0, 20) },
    user: {
      findUnique: async ({ where }: { where: { email: string } }) => { if (db.userDown) throw new Error('baza'); return db.users.find(u => u.email === where.email) ?? null },
      findFirst: async () => db.users[0], findMany: async () => db.users,
    },
  } }
})

const { loginWithPassword, guardPassword, securityOverview, unlock } = await import('./guard.server')
const { clientIp } = await import('@/lib/media/rateLimit')
const GOOD = 'parola-corecta', ME = 'preot@exemplu.md'
let net = 0
/** Altă rețea la fiecare test, ca limitele din memorie să nu se amestece. */
let ip = ''
const login = (email: string, password: string, from = ip) => loginWithPassword(email, password, from, 0)
const repeat = async (n: number, f: (i: number) => Promise<{ status: string }>) => { const out: string[] = []; for (let i = 0; i < n; i++) out.push((await f(i)).status); return out }

beforeEach(async () => {
  db.throttle.clear(); db.failures = []; db.down = db.userDown = false
  ip = `203.0.${++net}.7`
  if (!db.users.length) db.users = [{ id: 'u1', email: ME, name: 'P', role: 'admin', password: await bcrypt.hash(GOOD, 4) }]
  vi.restoreAllMocks(); vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('limita per cont', () => {
  it('5 greșeli → blocat; nici parola corectă nu mai trece, iar parola nici nu se verifică', async () => {
    expect(await repeat(5, () => login(ME, 'gresita'))).toEqual(Array(5).fill('wrong'))
    const compare = vi.spyOn(bcrypt, 'compare')
    expect((await login(ME, GOOD)).status).toBe('blocked')
    expect(compare).not.toHaveBeenCalled()
  })
  it('schimbarea IP-ului nu ocolește blocarea contului; nici scrierea altfel a emailului', async () => {
    const r = await repeat(8, i => login(i % 2 ? ME : ` ${ME.toUpperCase()}`, 'gresita', `198.51.${net}.${i + 1}`))
    expect(r).toEqual([...Array(5).fill('wrong'), ...Array(3).fill('blocked')])
  })
  it('20 de cereri simultane: cel mult 5 parole verificate', async () => {
    const compare = vi.spyOn(bcrypt, 'compare')
    const r = await Promise.all(Array.from({ length: 20 }, (_, i) => login(ME, `ghicit-${i}`, `198.51.${net}.${i + 1}`)))
    expect(compare.mock.calls.length).toBeLessThanOrEqual(5)
    expect(r.filter(x => x.status === 'blocked').length).toBeGreaterThanOrEqual(15)
  })
  it('deblocare automată la termen, apoi pauză dublă', async () => {
    const check = async () => ({ value: null, knownAccount: true })
    const go = (min: number, n = 1) => repeat(n, i => guardPassword({ kind: 'login', account: ME, ip: `198.51.${net}.${min % 200}${i % 5}` }, check, new Date(Date.UTC(2027, 0, 1) + min * 60_000)))
    expect(await go(0, 6)).toEqual([...Array(5).fill('wrong'), 'blocked'])
    expect(await go(14)).toEqual(['blocked'])
    expect(await go(15, 5)).toEqual(Array(5).fill('wrong'))
    expect(await go(44)).toEqual(['blocked'])
    expect(await go(45)).toEqual(['wrong'])
  })
  it('parola corectă șterge contorul contului și nu se numără la IP', async () => {
    for (let round = 0; round < 5; round++) {
      expect(await repeat(1, () => login(ME, 'gresita'))).toEqual(['wrong'])
      expect((await login(ME, GOOD)).status).toBe('ok')
    }
    expect([...db.throttle.values()].map(r => [r.kind, r.attempts, r.lockedUntil])).toEqual([['ip', 5, null]])
  })
  it('parola corectă la a 5-a încercare intră și nu lasă blocare', async () => {
    await repeat(4, () => login(ME, 'gresita'))
    expect(await login(ME, GOOD)).toMatchObject({ status: 'ok', value: { id: 'u1', email: ME } })
    expect([...db.throttle.values()].every(r => !r.lockedUntil)).toBe(true)
  })
})

describe('limita per IP', () => {
  it('10 greșeli pe emailuri diferite → adresa e blocată; altă adresă nu', async () => {
    expect((await repeat(11, i => login(`x${i}@exemplu.md`, 'gresita')))).toEqual([...Array(10).fill('wrong'), 'blocked'])
    expect((await login(ME, GOOD)).status).toBe('blocked')
    expect((await login(ME, GOOD, `198.51.${net}.9`)).status).toBe('ok')
  })
  it('X-Forwarded-For falsificat nu ocolește limita: contează doar adresa scrisă de server', async () => {
    const r = await repeat(12, i => login(`y${i}@exemplu.md`, 'gresita', clientIp(new Headers({ 'x-forwarded-for': `10.0.0.${i}, ${ip}` }))))
    expect(r.slice(10)).toEqual(['blocked', 'blocked'])
  })
  it('un cont deja blocat nu blochează și adresa', async () => {
    await repeat(9, () => login(ME, 'gresita'))
    expect([...db.throttle.values()].find(r => r.kind === 'ip')).toMatchObject({ attempts: 5, lockedUntil: null })
  })
  it('peste 30 de parole pe minut de la o adresă, chiar corecte → pauză de un minut', async () => {
    const r = await repeat(31, () => login(ME, GOOD))
    expect(r.slice(29)).toEqual(['ok', 'blocked'])
  })
})

describe('fără scurgeri de informații', () => {
  it('utilizator inexistent și parolă greșită: același răspuns, aceeași muncă bcrypt, pas cu pas', async () => {
    const compare = vi.spyOn(bcrypt, 'compare')
    const strip = (r: { status: string; until?: Date | null }) => [r.status, r.until ? Math.round((r.until.getTime() - Date.now()) / 60_000) : null]
    const seq = async (email: string, net2: string) => { const out = []; for (let i = 0; i < 7; i++) out.push(strip(await login(email, 'gresita', net2))); return out }
    const known = await seq(ME, `192.0.${net}.1`), calls = compare.mock.calls.length
    const unknown = await seq('nimeni@exemplu.md', `192.0.${net + 100}.2`)
    expect(unknown).toEqual(known)
    expect(compare.mock.calls.length).toBe(calls * 2)
    expect(new Set(compare.mock.calls.map(c => bcrypt.getRounds(c[1] as string)))).toEqual(new Set([4]))
  })
  it('refuzul durează cel puțin pragul, pentru ambele cazuri', async () => {
    for (const email of [ME, 'nimeni@exemplu.md']) {
      const t = performance.now()
      await loginWithPassword(email, 'gresita', ip, 120)
      expect(performance.now() - t).toBeGreaterThanOrEqual(118)
    }
  })
  it('jurnalul și contorul nu conțin parola, emailul sau IP-ul întreg', async () => {
    await login(ME, 'Parola-Mea-Secreta'); await login('parola-tastata-la-email', 'x')
    const all = JSON.stringify([db.failures, [...db.throttle.values()]])
    for (const s of ['Secreta', ME, 'parola-tastata', ip]) expect(all).not.toContain(s)
    expect(db.failures).toMatchObject([{ kind: 'login', ipMasked: `203.0.${net}.x`, knownAccount: true, blocked: false }, { knownAccount: false }])
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('Secreta')
  })
  it('câmpuri lipsă sau de alt tip → refuz simplu', async () => {
    for (const [e, p] of [[undefined, 'x'], [ME, ''], [{ a: 1 }, 'x'], [ME, ['x']]] as [unknown, unknown][]) expect((await loginWithPassword(e, p, ip, 0)).status).toBe('wrong')
  })
})

describe('când baza nu răspunde', () => {
  it('tabelele lipsesc (deploy înaintea migrării): loginul merge, limita se ține în memorie', async () => {
    db.down = true
    expect((await login(ME, GOOD)).status).toBe('ok')
    expect(await repeat(6, () => login('z@exemplu.md', 'gresita'))).toEqual([...Array(5).fill('wrong'), 'blocked'])
  })
  it('eroare la citirea contului: nu se numără ca parolă greșită', async () => {
    db.userDown = true
    for (let i = 0; i < 6; i++) await expect(login(ME, GOOD)).rejects.toThrow('baza')
    db.userDown = false
    expect((await login(ME, GOOD)).status).toBe('ok')
    expect(db.failures).toEqual([])
  })
})

describe('pagina de securitate', () => {
  it('arată blocările și le ridică; confirmarea din sesiune nu se poate debloca de aici', async () => {
    await repeat(5, () => login(ME, 'gresita'))
    await repeat(5, () => guardPassword({ kind: 'confirm', account: 'u1', ip }, async () => ({ value: null, knownAccount: true })))
    const o = await securityOverview()
    expect(o.blocks.map(b => b.label)).toEqual([`Contul ${ME}`])
    expect(o.failures[0]).toMatchObject({ kind: 'confirm', blocked: true })
    const confirm = [...db.throttle.values()].find(r => r.kind === 'confirm')!
    expect(await unlock(confirm.id, 'u1')).toBe('gone')
    expect(await unlock(o.blocks[0].id, 'u1')).toBe('ok')
    // treapta rămâne: alte 5 greșeli (de pe altă adresă) → 30 de minute
    for (let i = 0; i < 4; i++) await login(ME, 'gresita', `198.51.${net}.${i}`)
    const again = await login(ME, 'gresita', `198.51.${net}.8`)
    expect(again.status === 'wrong' && Math.round((again.until!.getTime() - Date.now()) / 60_000)).toBe(30)
    expect(await unlock(o.blocks[0].id, 'u1')).toBe('ok')
    expect((await login(ME, GOOD)).status).toBe('ok')
  })
  it('cel mult 5 deblocări la rând, ținute în bază', async () => {
    const r = []
    for (let i = 0; i < 7; i++) r.push(await unlock('lipsa', 'u9'))
    expect(r).toEqual([...Array(5).fill('gone'), 'rate', 'rate'])
    expect([...db.throttle.values()].map(x => x.kind)).toEqual(['unlock'])
  })
  it('blocarea loginului nu blochează confirmarea parolei din sesiune, și invers', async () => {
    await repeat(5, () => login(ME, 'gresita'))
    expect((await guardPassword({ kind: 'confirm', account: 'u1', ip }, async () => ({ value: true, knownAccount: true }))).status).toBe('ok')
  })
})

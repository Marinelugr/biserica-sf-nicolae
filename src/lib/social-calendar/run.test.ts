import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

interface Row { id: string; day: string; destination: string; status: string; attempts: number; error: string | null; note: string | null; origin: string; externalId: string | null; lockedUntil: Date | null; postedAt: Date | null }
type Where = Record<string, unknown>
const h = vi.hoisted(() => ({ rows: [] as unknown[], settings: new Map<string, string>(), session: null as unknown, saints: 1 }))
const db = h as unknown as { rows: Row[]; settings: Map<string, string>; session: unknown; saints: number }

vi.mock('@/lib/prisma', () => {
  const matches = (r: Record<string, unknown>, w: Where): boolean => Object.entries(w).every(([k, v]) => {
    if (k === 'OR') return (v as Where[]).some(x => matches(r, x))
    if (v && typeof v === 'object' && !(v instanceof Date)) {
      const c = v as { in?: unknown[]; lt?: string; lte?: Date }
      if (c.in) return c.in.includes(r[k])
      if (c.lt !== undefined) return (r[k] as string) < c.lt
      if (c.lte !== undefined) return r[k] !== null && (r[k] as Date) <= c.lte
    }
    return r[k] === v
  })
  const rows = () => h.rows as Record<string, unknown>[]
  const tick = () => new Promise(r => setTimeout(r, 0))
  return { prisma: {
    setting: {
      findUnique: async ({ where }: { where: { key: string } }) => (h.settings.has(where.key) ? { value: h.settings.get(where.key) } : null),
      upsert: async ({ create }: { create: { key: string; value: string } }) => { h.settings.set(create.key, create.value) },
    },
    saint: { findMany: async () => Array.from({ length: h.saints }, (_, i) => ({ id: `s${i}`, nameRo: `Sfântul Mucenic N${i}`, feastType: null })) },
    user: { findUnique: async () => null },
    socialPost: {
      createMany: async ({ data }: { data: Record<string, unknown>[] }) => {
        await tick()
        for (const d of data) if (!rows().some(r => r.day === d.day && r.destination === d.destination)) {
          rows().push({ id: `p${rows().length}`, status: 'new', attempts: 0, error: null, externalId: null, lockedUntil: null, postedAt: null, ...d })
        }
      },
      findUnique: async ({ where }: { where: { day_destination: Where } }) => { await tick(); const r = rows().find(x => matches(x, where.day_destination)); return r ? { ...r } : null },
      findFirst: async ({ where }: { where: Where }) => { const r = rows().filter(x => matches(x, where)).sort((a, b) => (String(a.day) < String(b.day) ? 1 : -1))[0]; return r ? { ...r } : null },
      findMany: async () => rows().map(r => ({ ...r })),
      updateMany: async ({ where, data }: { where: Where; data: Record<string, unknown> }) => {
        await tick()
        const hit = rows().filter(r => matches(r, where)); hit.forEach(r => Object.assign(r, data)); return { count: hit.length }
      },
      deleteMany: async ({ where }: { where: Where }) => { const keep = rows().filter(r => !matches(r, where)); const count = rows().length - keep.length; h.rows = keep; return { count } },
    },
  } }
})
vi.mock('@/auth', () => ({ auth: async () => h.session }))

import { GET as cron } from '@/app/api/cron/social-calendar/route'
import { GET as adminGet, POST as adminPost } from '@/app/api/admin/calendar-social/route'
import { POST as settingsPost } from '@/app/api/admin/settings/route'
import { getDestination, scrub } from './destinations.server'
import { postNow, resolveUncertain, runScheduled, setEnabled } from './run.server'

const TG = '123456789:AAFakeFakeFakeFakeFakeFakeFakeFake_01'
const FB = 'EAAFalsFalsFalsFalsFals123'
const SECRET = 'secretul-de-cron'
const at = (min: number, day = 28) => new Date(Date.UTC(2026, 11, day, 2, min)) // 04:xx, iarna
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const tgOk = () => reply(200, { ok: true, result: { message_id: 77 } })
const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>()
const sends = () => fetchMock.mock.calls.filter(([u, i]) => /sendMessage$|\/feed$/.test(u) && i.method === 'POST').length
const logs: string[] = []
const tgRow = () => db.rows.find(r => r.destination === 'telegram')!

beforeEach(() => {
  h.rows = []; h.settings.clear(); h.session = null; h.saints = 1; logs.length = 0
  fetchMock.mockReset().mockImplementation(async () => tgOk())
  vi.stubGlobal('fetch', fetchMock)
  vi.stubEnv('TELEGRAM_BOT_TOKEN', TG); vi.stubEnv('TELEGRAM_CHANNEL_ID', '@canal_de_proba'); vi.stubEnv('CRON_SECRET', SECRET)
  vi.stubEnv('FACEBOOK_PAGE_ID', '1000'); vi.stubEnv('FACEBOOK_PAGE_TOKEN', FB)
  h.settings.set('social_calendar_telegram', 'on')
  for (const m of ['log', 'error', 'warn'] as const) vi.spyOn(console, m).mockImplementation((...a) => { logs.push(a.join(' ')) })
})
afterEach(() => {
  expect(logs.join('\n') + JSON.stringify(h.rows)).not.toMatch(/AAFake|EAAFals|secretul-de-cron/)
  vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks()
})

describe('o singură postare pe zi', () => {
  it('20 de rulări la rând', async () => {
    for (let i = 0; i < 20; i++) await runScheduled(at(i * 2))
    expect(sends()).toBe(1)
    expect(tgRow()).toMatchObject({ day: '2026-12-28', status: 'posted', externalId: '77', attempts: 1 })
  })
  it('20 de rulări în paralel, plus „Postează acum”', async () => {
    await Promise.all([...Array.from({ length: 20 }, () => runScheduled(at(0))), ...Array.from({ length: 5 }, () => postNow('telegram', at(0)))])
    expect(sends()).toBe(1)
    expect(db.rows).toHaveLength(1)
  })
  it('postat manual înainte de 04:00 → cron-ul nu mai postează', async () => {
    expect((await postNow('telegram', new Date('2026-12-28T00:10:00Z'))).status).toBe('posted')
    expect((await runScheduled(at(0))).results).toEqual([{ destination: 'telegram', status: 'already' }])
    expect(sends()).toBe(1)
  })
  it('ziua următoare postează din nou', async () => {
    await runScheduled(at(0)); await runScheduled(at(0, 29))
    expect(sends()).toBe(2)
  })
})

describe('când se postează', () => {
  it('nimic în afara orei 04:xx locale; schimbarea orei', async () => {
    for (const [m, d] of [[12, 28], [7, 10], [3, 29], [10, 25]]) {
      h.rows = []; fetchMock.mockClear()
      const opened: number[] = []
      for (let i = 0; i < 144; i++) {
        const now = new Date(Date.UTC(2026, m - 1, d, 0, i * 10))
        const before = sends(); await runScheduled(now)
        if (sends() > before) opened.push(now.getUTCHours() * 60 + now.getUTCMinutes())
      }
      expect(opened).toEqual([m === 12 || m === 10 ? 120 : 60])
    }
  })
  it('comutator OPRIT: nici cron, nici manual', async () => {
    h.settings.clear()
    expect((await runScheduled(at(0))).results.map(r => r.status)).toEqual(['off', 'off'])
    expect((await postNow('telegram', at(0))).status).toBe('off')
    expect(fetchMock).not.toHaveBeenCalled(); expect(db.rows).toHaveLength(0)
  })
  it('zi fără sfinți: se postează, cu notă', async () => {
    h.saints = 0; await runScheduled(at(0))
    expect(tgRow()).toMatchObject({ status: 'posted', note: 'fără sfinți în calendar' })
  })
  it('jurnalul mai vechi de 90 de zile se șterge', async () => {
    h.rows = ['2026-09-28', '2026-09-29', '2026-09-30'].map((day, i) => ({ id: `v${i}`, day, destination: 'telegram', status: 'posted' }))
    await runScheduled(at(0))
    expect(db.rows.map(r => r.day)).toEqual(['2026-09-29', '2026-09-30', '2026-12-28'])
  })
})

describe('eșecuri', () => {
  it('refuz → se reîncearcă, oprit la 6', async () => {
    fetchMock.mockImplementation(async () => reply(400, { ok: false, description: 'Bad Request: chat not found' }))
    for (let i = 0; i < 9; i++) await runScheduled(at(i * 6))
    expect(sends()).toBe(6)
    expect(tgRow()).toMatchObject({ status: 'failed', attempts: 6 })
    expect((await postNow('telegram', at(58))).status).toBe('max-attempts')
    expect(sends()).toBe(6)
  })
  it('refuz, apoi reușită', async () => {
    fetchMock.mockImplementationOnce(async () => reply(403, { ok: false, description: 'Forbidden' }))
    expect((await runScheduled(at(0))).results[0].status).toBe('failed')
    expect((await runScheduled(at(10))).results[0].status).toBe('posted')
    expect(tgRow()).toMatchObject({ attempts: 2, error: null })
  })
  it('fără conexiune = sigur nepostat → se reia', async () => {
    fetchMock.mockRejectedValueOnce(Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } }))
    await runScheduled(at(0)); await runScheduled(at(10))
    expect(tgRow()).toMatchObject({ status: 'posted', attempts: 2 })
  })
  it('429: respectă retry_after', async () => {
    fetchMock.mockImplementationOnce(async () => reply(429, { ok: false, description: 'Too Many Requests', parameters: { retry_after: 900 } }))
    await runScheduled(at(0))
    expect((await runScheduled(at(10))).results[0].status).toBe('busy')
    expect((await runScheduled(at(20))).results[0].status).toBe('posted')
  })
  it.each([
    ['timp depășit', async () => { throw new DOMException(`bot${TG}`, 'TimeoutError') }],
    ['502', async () => reply(502, null)],
  ])('Telegram, %s → incert, fără a doua postare până nu verifică omul', async (_n, impl) => {
    fetchMock.mockImplementationOnce(impl)
    expect((await runScheduled(at(0))).results[0].status).toBe('uncertain')
    await runScheduled(at(10)); expect((await postNow('telegram', at(20))).status).toBe('uncertain')
    expect(sends()).toBe(1)
    await resolveUncertain('telegram', '2026-12-28', false)
    expect((await runScheduled(at(30))).results[0].status).toBe('posted')
    await expect(resolveUncertain('telegram', '2026-12-28', true)).rejects.toThrow('incert')
  })
  it('proces oprit la mijloc → incert, nu se repostează', async () => {
    h.rows = [{ id: 'p0', day: '2026-12-28', destination: 'telegram', status: 'posting', attempts: 1, error: null, lockedUntil: at(5) }]
    expect((await runScheduled(at(4))).results[0].status).toBe('busy')
    expect((await runScheduled(at(10))).results[0].status).toBe('uncertain')
    expect(sends()).toBe(0)
  })
  it.each([['lipsă', ''], ['formă greșită', 'abc']])('token %s: eroare clară, fără cereri', async (_n, v) => {
    vi.stubEnv('TELEGRAM_BOT_TOKEN', v)
    const [r] = (await runScheduled(at(0))).results
    expect(r).toMatchObject({ status: 'not-configured', error: expect.stringContaining('TELEGRAM_BOT_TOKEN') })
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it('token Telegram revocat', async () => {
    fetchMock.mockImplementation(async () => reply(401, { ok: false, description: 'Unauthorized' }))
    expect((await runScheduled(at(0))).results[0].error).toContain('nu e valabil')
  })
})

describe('Facebook', () => {
  const URL28 = 'https://parintelemarin.com/calendar?zi=28&luna=12&an=2026'
  let existing: unknown[] = []
  beforeEach(() => {
    existing = []; h.settings.clear(); h.settings.set('social_calendar_facebook', 'on')
    fetchMock.mockImplementation(async (u, i) => (i.method === 'POST' ? reply(200, { id: '1000_5' }) : reply(200, { data: existing })))
  })
  it('postează mesajul și linkul; token-ul doar în antet', async () => {
    await runScheduled(at(0))
    const [url, init] = fetchMock.mock.calls.find(([, i]) => i.method === 'POST')!
    expect(JSON.parse(init.body as string)).toMatchObject({ link: URL28 })
    expect(url + init.body).not.toContain(FB)
    expect(db.rows[0]).toMatchObject({ status: 'posted', externalId: '1000_5' })
  })
  it('postarea zilei există deja în pagină → nu mai postează', async () => {
    existing = [{ id: '1000_4', message: `Calendarul zilei: ${URL28}` }]
    expect((await runScheduled(at(0))).results[0].status).toBe('already')
    expect(sends()).toBe(0); expect(db.rows[0].externalId).toBe('1000_4')
  })
  it('timp depășit: găsește postarea la următoarea rulare, sau o reia dacă nu există', async () => {
    for (const arrived of [true, false]) {
      h.rows = []; existing = []; fetchMock.mockClear()
      let first = true
      fetchMock.mockImplementation(async (_u, i) => {
        if (i.method !== 'POST') return reply(200, { data: existing })
        if (first) { first = false; throw new DOMException('x', 'TimeoutError') }
        return reply(200, { id: '1000_6' })
      })
      await runScheduled(at(0))
      if (arrived) existing = [{ id: '1000_5', message: `x ${URL28}` }]
      await runScheduled(at(10))
      expect(sends()).toBe(arrived ? 1 : 2)
      expect(db.rows[0]).toMatchObject({ status: 'posted', externalId: arrived ? '1000_5' : '1000_6' })
    }
  })
  it('token expirat (190) → mesaj clar, nimic postat', async () => {
    fetchMock.mockImplementation(async () => reply(400, { error: { code: 190, message: `Error validating access token ${FB}` } }))
    expect((await runScheduled(at(0))).results[0]).toMatchObject({ status: 'failed', error: expect.stringContaining('a expirat') })
    expect(sends()).toBe(0)
  })
  it('căderea unei destinații nu o oprește pe cealaltă', async () => {
    h.settings.set('social_calendar_telegram', 'on')
    fetchMock.mockImplementation(async u => (u.includes('telegram') ? reply(403, { ok: false }) : u.endsWith('/feed') ? reply(200, { id: '1' }) : reply(200, { data: [] })))
    expect((await runScheduled(at(0))).results.map(r => r.status)).toEqual(['failed', 'posted'])
  })
  it('pornirea cere confirmare și un token de pagină valabil', async () => {
    h.settings.clear()
    await expect(setEnabled('facebook', true, false)).rejects.toThrow('Confirmă')
    fetchMock.mockImplementation(async () => reply(200, { id: '999' }))
    await expect(setEnabled('facebook', true, true)).rejects.toThrow('nu e al paginii')
    expect(h.settings.size).toBe(0)
    fetchMock.mockImplementation(async u => reply(200, u.includes('/me') ? { id: '1000' } : { data: [] }))
    await setEnabled('facebook', true, true)
    expect(h.settings.get('social_calendar_facebook')).toBe('on')
    expect(sends()).toBe(0)
  })
})

describe('rute', () => {
  const req = (auth?: string) => new Request('http://localhost/api/cron/social-calendar', { headers: auth ? { authorization: auth } : {} })
  const post = (body: unknown, headers: Record<string, string> = {}) => adminPost(new Request('http://localhost/api/admin/calendar-social', {
    method: 'POST', body: JSON.stringify(body), headers: { host: 'localhost', origin: 'http://localhost', 'content-type': 'application/json', 'sec-fetch-site': 'same-origin', ...headers },
  }))
  it('cron: 401 fără secret, cu secret greșit sau cu secretul nesetat', async () => {
    expect((await cron(req())).status).toBe(401)
    expect((await cron(req('Bearer altul'))).status).toBe(401)
    vi.stubEnv('CRON_SECRET', '')
    expect((await cron(req('Bearer '))).status).toBe(401)
    expect((await cron(req('Bearer undefined'))).status).toBe(401)
  })
  it('cron: success true la reușită și în afara orei, false la eșec', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-12-28T01:30:00Z'))
    expect(await (await cron(req(`Bearer ${SECRET}`))).json()).toEqual({ success: true, window: false, results: [] })
    fetchMock.mockImplementationOnce(async () => reply(403, { ok: false }))
    vi.setSystemTime(at(0)); expect((await (await cron(req(`Bearer ${SECRET}`))).json()).success).toBe(false)
    vi.setSystemTime(at(10)); expect((await (await cron(req(`Bearer ${SECRET}`))).json()).success).toBe(true)
  })
  it('admin: fără sesiune 401; cereri din alt site 403', async () => {
    expect((await adminGet()).status).toBe(401)
    expect((await post({ action: 'post', destination: 'telegram', confirmed: true })).status).toBe(401)
    h.session = { user: { id: 'u1' } }
    const body = { action: 'post', destination: 'telegram', confirmed: true }
    expect((await post(body, { origin: 'https://rau.example' })).status).toBe(403)
    expect((await post(body, { 'sec-fetch-site': 'cross-site' })).status).toBe(403)
    expect((await post(body, { 'content-type': 'text/plain' })).status).toBe(403)
    expect(fetchMock).not.toHaveBeenCalled()
  })
  it('admin: „Postează acum” cere confirmare; starea nu conține secrete', async () => {
    h.session = { user: { id: 'u1' } }
    expect((await post({ action: 'post', destination: 'telegram' })).status).toBe(400)
    expect(await (await post({ action: 'post', destination: 'telegram', confirmed: true })).json()).toMatchObject({ status: 'posted' })
    expect(await (await post({ action: 'post', destination: 'telegram', confirmed: true })).json()).toMatchObject({ status: 'already' })
    const state = await (await adminGet()).text()
    expect(state).not.toMatch(/AAFake|EAAFals|canal_de_proba/)
    expect(sends()).toBe(1)
  })
  it('setările generale nu pot porni destinațiile pe ocolite', async () => {
    h.session = { user: { id: 'u1' } }
    const r = await settingsPost(new Request('http://localhost/api/admin/settings', { method: 'POST', body: JSON.stringify({ key: 'social_calendar_facebook', value: 'on' }) }) as never)
    expect(r.status).toBe(403); expect(h.settings.has('social_calendar_facebook')).toBe(false)
  })
  it('Telegram: verificarea cere dreptul de a publica și nu postează', async () => {
    let can = false
    fetchMock.mockImplementation(async u => reply(200, { ok: true, result: u.endsWith('getMe') ? { id: 5 } : { status: 'administrator', can_post_messages: can } }))
    expect(await getDestination('telegram').check()).toMatchObject({ ok: false })
    can = true
    expect(await getDestination('telegram').check()).toMatchObject({ ok: true })
    expect(sends()).toBe(0)
  })
  it('scrub ascunde token-urile', () => {
    expect(scrub(`x ${TG} y ${FB} access_token=abc ${SECRET}`)).toBe('x [ascuns] y [ascuns] access_token=[ascuns] [ascuns]')
  })
})

// Protecția parolei: limită per cont și per IP, cu pauză crescătoare (docs/login-protectie.md).
// Refolosește mecanismul existent: `clientIp` + `RateLimiter` (passkeys, media de pe telefon) și cheia HMAC de la
// raportările din Biblie. Numărătoarea stă în bază pentru că Passenger oprește procesul după 5 minute fără cereri și
// poate porni două: în memorie, o blocare de 15 minute s-ar pierde.
import { randomBytes } from 'node:crypto'
import bcrypt from 'bcryptjs'
import { prisma } from '@/lib/prisma'
import { throttleKey } from '@/lib/bible/reportCore'
import { RateLimiter } from '@/lib/media/rateLimit'
import { ipBucket, LEVEL_TTL_MS, maskIp, MAX_PER_ACCOUNT, MAX_PER_IP, step, WINDOW_MS } from './policy'

type Kind = 'account' | 'ip' | 'confirm' | 'unlock'
interface Slot { kind: Kind; key: string; label: string | null; max: number }
type Reserved = { ok: true; until: Date | null; memory?: boolean } | { ok: false; until: Date }

/** Orice parolă trimisă, corectă sau nu: ține baza și procesorul (bcrypt) departe de un val de cereri. */
const perMinute = new RateLimiter(30, 60_000)
/** Deblocări la rând din Setări, apoi pauză: o sesiune furată nu poate debloca la nesfârșit ca să ghicească parola. */
const MAX_UNLOCKS = 5
/** Rezerva când tabelele lipsesc sau baza refuză: aceleași limite, în memorie. */
const memory = { account: new RateLimiter(MAX_PER_ACCOUNT, WINDOW_MS), confirm: new RateLimiter(MAX_PER_ACCOUNT, WINDOW_MS), ip: new RateLimiter(MAX_PER_IP, WINDOW_MS), unlock: new RateLimiter(MAX_UNLOCKS, WINDOW_MS) }

const RETRIES = 8
const FAILURES_KEEP_MS = 30 * 24 * 3600_000

export const normalizeAccount = (email: string): string => email.normalize('NFKC').trim().toLowerCase().slice(0, 320)

export function guardKey(kind: Kind, value: string): string {
  return throttleKey(value, `login:${kind}`, process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET || 'fara-secret')
}

const isDuplicate = (e: unknown) => (e as { code?: unknown } | null)?.code === 'P2002'
const errName = (e: unknown) => (e as { code?: string } | null)?.code ?? (e instanceof Error ? e.name : typeof e)

async function reserve(s: Slot, now: Date): Promise<Reserved> {
  try {
    for (let i = 0; i < RETRIES; i++) {
      const row = await prisma.loginThrottle.findUnique({ where: { key: s.key } })
      const r = step(row, s.max, now)
      if (!r.ok) return r
      if (row) {
        const { count } = await prisma.loginThrottle.updateMany({ where: { key: s.key, version: row.version }, data: { ...r.next, version: { increment: 1 } } })
        if (count === 1) return { ok: true, until: r.next.lockedUntil }
      } else {
        try {
          await prisma.loginThrottle.create({ data: { key: s.key, kind: s.kind, label: s.label, ...r.next } })
          return { ok: true, until: r.next.lockedUntil }
        } catch (e) { if (!isDuplicate(e)) throw e }
      }
    }
    return { ok: false, until: new Date(now.getTime() + 60_000) } // prea multe cereri simultane pe aceeași cheie
  } catch (e) {
    console.error(`[login] contorul din bază nu răspunde (${errName(e)}): limita se ține în memorie`)
    return memory[s.kind].take(s.key, now.getTime()) ? { ok: true, until: null, memory: true } : { ok: false, until: new Date(now.getTime() + WINDOW_MS) }
  }
}

/** Dă înapoi o încercare care nu a fost o parolă greșită; ridică blocarea doar dacă ea a pus-o. */
async function refund(s: Slot, r: Reserved): Promise<void> {
  if (!r.ok || r.memory) return
  try {
    await prisma.loginThrottle.updateMany({
      where: { key: s.key, attempts: { gt: 0 }, ...(r.until ? { lockedUntil: r.until } : {}) },
      data: { attempts: { decrement: 1 }, version: { increment: 1 }, ...(r.until ? { lockedUntil: null, level: { decrement: 1 } } : {}) },
    })
  } catch (e) { console.error(`[login] refund: ${errName(e)}`) }
}

async function clear(s: Slot): Promise<void> {
  memory[s.kind].clear(s.key)
  try { await prisma.loginThrottle.deleteMany({ where: { key: s.key } }) } catch (e) { console.error(`[login] clear: ${errName(e)}`) }
}

async function journal(kind: 'login' | 'confirm', ip: string, knownAccount: boolean, blocked: boolean, now: Date): Promise<void> {
  try {
    await prisma.loginFailure.create({ data: { kind, ipMasked: maskIp(ip), knownAccount, blocked, createdAt: now } })
    if (Math.random() < 0.1) {
      await prisma.loginFailure.deleteMany({ where: { createdAt: { lt: new Date(now.getTime() - FAILURES_KEEP_MS) } } })
      await prisma.loginThrottle.deleteMany({ where: { lastAt: { lt: new Date(now.getTime() - 2 * LEVEL_TTL_MS) } } })
    }
  } catch (e) { console.error(`[login] jurnal: ${errName(e)}`) }
}

export type GuardResult<T> = { status: 'ok'; value: T } | { status: 'wrong'; until: Date | null } | { status: 'blocked'; until: Date }

/**
 * Rulează verificarea unei parole sub limite. `check` întoarce `value` null la parolă greșită. Cât ține blocarea, `check`
 * nu se cheamă deloc: nici parola corectă nu trece și răspunsul nu spune nimic despre ea.
 */
export async function guardPassword<T>(
  o: { kind: 'login' | 'confirm'; account: string; ip: string },
  check: () => Promise<{ value: T | null; knownAccount: boolean }>,
  now = new Date(),
): Promise<GuardResult<T>> {
  const bucket = ipBucket(o.ip)
  if (!perMinute.take(bucket, now.getTime())) return { status: 'blocked', until: new Date(now.getTime() + 60_000) }
  const accountKind = o.kind === 'login' ? 'account' : 'confirm'
  const account: Slot = { kind: accountKind, key: guardKey(accountKind, o.account), label: null, max: MAX_PER_ACCOUNT }
  const ip: Slot = { kind: 'ip', key: guardKey('ip', bucket), label: maskIp(o.ip), max: MAX_PER_IP }

  // Reconfirmarea are deja o sesiune: doar limita per cont, ca un străin din aceeași rețea să nu o poată bloca.
  const byIp: Reserved = o.kind === 'login' ? await reserve(ip, now) : { ok: true, until: null, memory: true }
  if (!byIp.ok) return { status: 'blocked', until: byIp.until }
  const byAccount = await reserve(account, now)
  if (!byAccount.ok) { await refund(ip, byIp); return { status: 'blocked', until: byAccount.until } }

  let r: Awaited<ReturnType<typeof check>>
  try { r = await check() } catch (e) {
    await Promise.all([refund(ip, byIp), refund(account, byAccount)]) // eroare de server, nu parolă greșită
    throw e
  }
  if (r.value !== null) {
    await Promise.all([refund(ip, byIp), clear(account)])
    return { status: 'ok', value: r.value }
  }
  const until = [byIp.until, byAccount.until].reduce((a, b) => (a && b ? (a > b ? a : b) : a ?? b), null)
  await journal(o.kind, o.ip, r.knownAccount, !!until, now)
  return { status: 'wrong', until }
}

// ─── Loginul cu parolă ─────────────────────────────────────────────────────

const DEFAULT_COST = 12 // ca prisma/create-admin.ts
let dummy: Promise<string> | null = null

/** Hash fals cu costul celor reale: un email inexistent durează cât unul existent. */
function dummyHash(): Promise<string> {
  dummy ??= (async () => {
    const real = await prisma.user.findFirst({ where: { password: { not: null } }, orderBy: { createdAt: 'asc' }, select: { password: true } }).catch(() => null)
    let cost = DEFAULT_COST
    try { if (real?.password) cost = bcrypt.getRounds(real.password) } catch { /* hash neobișnuit */ }
    return bcrypt.hash(randomBytes(24).toString('hex'), cost)
  })()
  return dummy
}

/** Orice refuz de parolă răspunde după cel puțin atât: diferențele mici (bază, jurnal) nu se mai văd din afară. */
export const FAIL_FLOOR_MS = 900

export async function loginWithPassword(email: unknown, password: unknown, ip: string, floorMs = FAIL_FLOOR_MS) {
  if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) return { status: 'wrong' as const, until: null }
  const started = performance.now()
  const result = await guardPassword({ kind: 'login', account: normalizeAccount(email), ip }, async () => {
    const [fake, user] = await Promise.all([dummyHash(), prisma.user.findUnique({ where: { email: email.slice(0, 320) } })])
    const valid = await bcrypt.compare(password.slice(0, 200), user?.password ?? fake)
    return { value: user?.password && valid ? { id: user.id, email: user.email, name: user.name, role: user.role } : null, knownAccount: !!user }
  })
  if (result.status === 'wrong') await new Promise(r => setTimeout(r, Math.max(0, floorMs - (performance.now() - started))))
  return result
}

// ─── Pagina de securitate ──────────────────────────────────────────────────

export async function securityOverview(now = new Date()) {
  const [failures, rows, users] = await Promise.all([
    prisma.loginFailure.findMany({ orderBy: { createdAt: 'desc' }, take: 20, select: { id: true, kind: true, ipMasked: true, knownAccount: true, blocked: true, createdAt: true } }),
    prisma.loginThrottle.findMany({ where: { lockedUntil: { gt: now }, kind: { in: ['account', 'ip'] } }, orderBy: { lockedUntil: 'desc' }, take: 20 }),
    prisma.user.findMany({ select: { email: true } }),
  ])
  const real = new Map(users.map(u => [guardKey('account', normalizeAccount(u.email)), u.email]))
  const blocks = rows.map(r => ({
    id: r.id, kind: r.kind, lockedUntil: r.lockedUntil,
    label: r.kind === 'ip' ? `Adresa ${r.label ?? 'necunoscută'}` : real.has(r.key) ? `Contul ${real.get(r.key)}` : 'Un email fără cont pe site',
  }))
  return { failures, blocks }
}

/**
 * Ridică o blocare, dar păstrează treapta: dacă greșelile continuă, pauza următoare e tot mai lungă. Limita deblocărilor
 * stă tot în bază. „confirm” nu se poate debloca de aici: o sesiune furată și-ar reseta singură limita.
 */
export async function unlock(id: string, userId: string, now = new Date()): Promise<'ok' | 'gone' | 'rate'> {
  const quota = await reserve({ kind: 'unlock', key: guardKey('unlock', userId), label: null, max: MAX_UNLOCKS + 1 }, now)
  if (!quota.ok || quota.until) return 'rate'
  const { count } = await prisma.loginThrottle.updateMany({
    where: { id, kind: { in: ['account', 'ip'] }, lockedUntil: { gt: now } },
    data: { lockedUntil: null, attempts: 0, version: { increment: 1 } },
  })
  return count === 1 ? 'ok' : 'gone'
}

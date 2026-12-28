// Regulile blocării la parolă greșită: funcții pure (docs/login-protectie.md).

const MIN = 60_000
/** Încercările se adună cât timp între ele sunt cel mult 15 minute. */
export const WINDOW_MS = 15 * MIN
export const MAX_PER_ACCOUNT = 5
/** Mai larg decât contul: de la aceeași adresă pot intra mai mulți oameni, iar contul are oricum limita lui. */
export const MAX_PER_IP = 10
/** Prima blocare, a doua la rând, a treia, apoi mereu ultima. Se ridică singură. */
export const PAUSES_MS = [15 * MIN, 30 * MIN, 60 * MIN, 120 * MIN]
/** După 24 de ore fără greșeli, pauza pornește din nou de la prima treaptă. */
export const LEVEL_TTL_MS = 24 * 60 * MIN

export interface Counter { attempts: number; level: number; lastAt: Date; lockedUntil: Date | null }
export type Step = { ok: false; until: Date } | { ok: true; next: Counter; locksNow: boolean }

export const pauseFor = (level: number): number => PAUSES_MS[Math.min(Math.max(level, 0), PAUSES_MS.length - 1)]

/**
 * O încercare nouă. Se numără ÎNAINTE de verificarea parolei, iar ultima permisă pune blocarea din start: cereri
 * trimise simultan nu pot încerca mai multe parole decât limita. Parola corectă anulează totul.
 */
export function step(c: Counter | null, max: number, now: Date): Step {
  if (c?.lockedUntil && c.lockedUntil > now) return { ok: false, until: c.lockedUntil }
  const idle = c ? now.getTime() - c.lastAt.getTime() : Infinity
  const attempts = !c || c.lockedUntil || idle > WINDOW_MS ? 1 : c.attempts + 1
  const level = c && idle <= LEVEL_TTL_MS ? c.level : 0
  const locksNow = attempts >= max
  return {
    ok: true, locksNow,
    next: { attempts, level: locksNow ? level + 1 : level, lastAt: now, lockedUntil: locksNow ? new Date(now.getTime() + pauseFor(level)) : null },
  }
}

/** Pentru afișare: 203.0.113.x, 2001:db8:1:x. */
export function maskIp(ip: string): string {
  const v4 = /^(?:::ffff:)?(\d{1,3}\.\d{1,3}\.\d{1,3})\.\d{1,3}$/i.exec(ip)
  if (v4) return `${v4[1]}.x`
  return ip.includes(':') ? `${ip.split(':').slice(0, 3).join(':')}:x`.slice(0, 60) : 'necunoscut'
}

/** La IPv6 un singur abonat are un /64 întreg: se numără rețeaua, nu adresa. */
export function ipBucket(ip: string): string {
  const v4 = /^(?:::ffff:)?(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip)
  if (v4) return v4[1]
  if (!ip.includes(':')) return ip
  const [head, tail] = ip.toLowerCase().split('%')[0].split('::')
  const h = head ? head.split(':') : []
  const t = tail ? tail.split(':') : []
  const full = tail === undefined ? h : [...h, ...Array(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t]
  return full.slice(0, 4).map(g => g.replace(/^0+(?=.)/, '')).join(':')
}

export const minutesLeft = (until: Date, now = new Date()): number => Math.max(1, Math.ceil((until.getTime() - now.getTime()) / MIN))

const CODE = /^blocat-(\d{1,4})$/
/** Codul trimis paginii de login (apare în adresa de răspuns NextAuth): doar minutele, nimic despre cont. */
export const blockedCode = (minutes: number): string => `blocat-${minutes}`
export function blockedMinutes(code: string | null | undefined): number | null {
  const m = CODE.exec(code ?? '')
  return m ? Number(m[1]) : null
}
export const minutesText = (n: number): string => (n === 1 ? 'un minut' : n < 20 ? `${n} minute` : `${n} de minute`)

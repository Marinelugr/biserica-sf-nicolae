// Calculul zilei curente și al „acatistului de azi” pentru urmărirea personală (doar în browser).

/** Dată calendaristică locală, YYYY-MM-DD. */
export type Ymd = string

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/

export function isYmd(v: unknown): v is Ymd {
  if (typeof v !== 'string') return false
  const m = YMD.exec(v)
  if (!m) return false
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]
}

/** Data de azi în fusul orar dat (implicit cel al browserului). */
export function localYmd(date: Date = new Date(), timeZone?: string): Ymd {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date)
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}`
}

/** Zile întregi de calendar între două date (fără ore: schimbarea orei de vară nu contează). */
export function daysBetween(from: Ymd, to: Ymd): number {
  const a = YMD.exec(from)!, b = YMD.exec(to)!
  return Math.round((Date.UTC(+b[1], +b[2] - 1, +b[3]) - Date.UTC(+a[1], +a[2] - 1, +a[3])) / 86_400_000)
}

export function addDays(ymd: Ymd, n: number): Ymd {
  const m = YMD.exec(ymd)!
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + n)).toISOString().slice(0, 10)
}

export interface DayInfo {
  /** Ziua programului, de la 1 la durationDays (plafonată) */
  day: number
  /** before: ceasul arată o dată dinaintea începutului (fus orar / ceas schimbat) → ziua 1 */
  status: 'active' | 'finished' | 'before'
}

export function programDay(start: Ymd, today: Ymd, durationDays: number): DayInfo {
  const n = daysBetween(start, today) + 1
  if (n < 1) return { day: 1, status: 'before' }
  if (n > durationDays) return { day: durationDays, status: 'finished' }
  return { day: n, status: 'active' }
}

/** Elementul de azi din rotație: în ordinea listei, reluat ciclic. */
export function rotationFor<T>(rotation: readonly T[], day: number): T | null {
  if (rotation.length === 0 || day < 1) return null
  return rotation[(day - 1) % rotation.length]
}

/** Bifele pe zile: { "1": ["idElement", ...] }. */
export type Checks = Record<string, string[]>

/** Zilele trecute (înainte de azi) fără nicio bifă. */
export function missedDays(checks: Checks, info: DayInfo, durationDays: number): number[] {
  const last = info.status === 'finished' ? durationDays : info.day - 1
  const out: number[] = []
  for (let d = 1; d <= last; d++) if (!(checks[d]?.length)) out.push(d)
  return out
}

/** Câte zile au măcar o bifă (din cele ale programului). */
export function daysWithChecks(checks: Checks, durationDays: number): number {
  let n = 0
  for (let d = 1; d <= durationDays; d++) if (checks[d]?.length) n++
  return n
}

// ─── Starea din localStorage ───────────────────────────────────────────────

export interface TrackerState { v: 1; start: Ymd; checks: Checks }

export const storageKey = (slug: string) => `pm-program:${slug}`

/** Citire tolerantă: orice altceva decât o stare validă → null (nu aruncă). */
export function parseState(raw: string | null, durationDays: number): TrackerState | null {
  if (!raw) return null
  try {
    const v = JSON.parse(raw) as Partial<TrackerState>
    if (!v || v.v !== 1 || !isYmd(v.start)) return null
    const checks: Checks = {}
    if (v.checks && typeof v.checks === 'object') {
      for (const [k, ids] of Object.entries(v.checks)) {
        const d = Number(k)
        if (Number.isInteger(d) && d >= 1 && d <= durationDays && Array.isArray(ids)) {
          const clean = ids.filter((x): x is string => typeof x === 'string' && x.length <= 64).slice(0, 100)
          if (clean.length) checks[d] = [...new Set(clean)]
        }
      }
    }
    return { v: 1, start: v.start, checks }
  } catch {
    return null
  }
}

export function toggleCheck(state: TrackerState, day: number, itemId: string): TrackerState {
  const cur = state.checks[day] ?? []
  const next = cur.includes(itemId) ? cur.filter(x => x !== itemId) : [...cur, itemId]
  const checks = { ...state.checks }
  if (next.length) checks[day] = next
  else delete checks[day]
  return { ...state, checks }
}

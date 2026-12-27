/** Ziua și ora din Chișinău, indiferent de fusul serverului (iarna UTC+2, vara UTC+3). */
const TZ = 'Europe/Chisinau'
export const POST_HOUR = 4

export interface LocalTime { year: number; month: number; day: number; hour: number; minute: number }

export function chisinauNow(now: Date): LocalTime {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23',
  }).formatToParts(now)
  const get = (type: string) => Number(parts.find(p => p.type === type)?.value)
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour'), minute: get('minute') }
}

export function dayKey(d: { year: number; month: number; day: number }): string {
  return `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`
}

/** Postarea automată e permisă doar între 04:00 și 04:59, ora Chișinăului. */
export function inPostingWindow(now: Date): boolean {
  return chisinauNow(now).hour === POST_HOUR
}

export function daysBefore(now: Date, days: number): string {
  const t = chisinauNow(now)
  const d = new Date(Date.UTC(t.year, t.month - 1, t.day - days))
  return dayKey({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() })
}

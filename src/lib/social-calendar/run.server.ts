/**
 * Postarea zilnică: o singură dată pe zi și destinație.
 * Garanții: constrângerea unică (day, destination) + revendicarea atomică a rândului (updateMany condiționat).
 * Un rezultat incert nu se reia automat decât dacă destinația poate arăta că postarea nu există.
 */
import { prisma } from '@/lib/prisma'
import { ContentError } from '@/lib/content/errors'
import { DESTINATIONS, getDestination, scrub, type DestinationId } from './destinations.server'
import { buildDayPost, type DayPost } from './text'
import { chisinauNow, dayKey, daysBefore, inPostingWindow } from './time'

export const MAX_ATTEMPTS = 6
export const KEEP_DAYS = 90
const LOCK_MS = 5 * 60_000

export type RunStatus = 'posted' | 'already' | 'off' | 'not-configured' | 'failed' | 'uncertain' | 'busy' | 'max-attempts'
export interface RunResult { destination: DestinationId; status: RunStatus; error?: string }

const settingKey = (id: DestinationId) => `social_calendar_${id}`

export async function isEnabled(id: DestinationId): Promise<boolean> {
  return (await prisma.setting.findUnique({ where: { key: settingKey(id) } }))?.value === 'on'
}

export async function todayPost(now: Date): Promise<DayPost & { day: string }> {
  const t = chisinauNow(now)
  const rows = await prisma.saint.findMany({ where: { month: t.month, day: t.day }, select: { id: true, nameRo: true, feastType: true } })
  return { day: dayKey(t), ...buildDayPost(t, rows) }
}

function log(day: string, id: DestinationId, status: string, detail = '') {
  console.log(`[calendar-social] ${day} ${id} ${status}${detail ? ` ${scrub(detail)}` : ''}`)
}

async function runOne(id: DestinationId, post: DayPost & { day: string }, origin: 'cron' | 'manual', now: Date): Promise<RunResult> {
  const { day } = post
  const dest = getDestination(id)
  const done = (status: RunStatus, error?: string): RunResult => {
    if (status !== 'already' && status !== 'busy') log(day, id, status, error)
    return { destination: id, status, ...(error ? { error } : {}) }
  }
  if (!(await isEnabled(id))) return { destination: id, status: 'off' }

  await prisma.socialPost.createMany({ data: [{ day, destination: id, origin, note: post.note }], skipDuplicates: true })
  const row = await prisma.socialPost.findUnique({ where: { day_destination: { day, destination: id } } })
  if (!row) throw new Error('Rândul zilei nu a putut fi creat')
  if (row.status === 'posted') return done('already')

  const problems = dest.problems()
  if (problems.length) {
    const error = scrub(`${dest.label}: ${problems.join('; ')}.`)
    await prisma.socialPost.updateMany({ where: { id: row.id, status: { in: ['new', 'failed'] } }, data: { status: 'failed', error } })
    return done('not-configured', error)
  }
  if (row.lockedUntil && row.lockedUntil > now) return done('busy')

  // „posting” cu blocarea expirată = procesul a murit la mijloc: la fel de incert ca un răspuns pierdut.
  const unclear = row.status === 'posting' || row.status === 'uncertain'
  if (unclear && !dest.findExisting) {
    const error = row.error ?? `${dest.label}: postarea s-a întrerupt; nu se știe dacă a ajuns.`
    await prisma.socialPost.updateMany({ where: { id: row.id, status: row.status, attempts: row.attempts }, data: { status: 'uncertain', error, lockedUntil: null } })
    return done('uncertain', error)
  }
  if (row.attempts >= MAX_ATTEMPTS && !unclear) return done('max-attempts', row.error ?? undefined)

  // Revendicarea: doar cine schimbă rândul exact în starea citită merge mai departe.
  const attempts = row.attempts + 1
  const claim = await prisma.socialPost.updateMany({
    where: { id: row.id, status: row.status, attempts: row.attempts, OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }] },
    data: { status: 'posting', attempts, origin, note: post.note, error: null, lockedUntil: new Date(now.getTime() + LOCK_MS) },
  })
  if (claim.count !== 1) return done('busy')
  const finish = (data: { status: string; error?: string | null; externalId?: string; postedAt?: Date; lockedUntil?: Date | null }) =>
    prisma.socialPost.updateMany({ where: { id: row.id, status: 'posting', attempts }, data: { lockedUntil: null, ...data } })

  if (dest.findExisting) {
    const found = await dest.findExisting(post.url)
    if ('error' in found) {
      const status = unclear ? 'uncertain' : 'failed'
      await finish({ status, error: found.error })
      return done(status, found.error)
    }
    if (found.id) {
      await finish({ status: 'posted', externalId: found.id, postedAt: now })
      return done('already')
    }
    if (row.attempts >= MAX_ATTEMPTS) {
      await finish({ status: 'failed', error: row.error })
      return done('max-attempts', row.error ?? undefined)
    }
  }

  const sent = await dest.send(post.text, post.url)
  if (sent.status === 'posted') {
    await finish({ status: 'posted', externalId: sent.externalId.slice(0, 120), postedAt: new Date() })
    return done('posted')
  }
  const wait = sent.status === 'rejected' && sent.retryAfterSec ? new Date(now.getTime() + sent.retryAfterSec * 1000) : null
  const status = sent.status === 'rejected' ? 'failed' : 'uncertain'
  await finish({ status, error: sent.error, lockedUntil: wait })
  return done(status, sent.error)
}

/** Apelat de cron la 10 minute; în afara intervalului 04:00–04:59 nu atinge nici baza de date. */
export async function runScheduled(now = new Date()): Promise<{ window: boolean; results: RunResult[] }> {
  if (!inPostingWindow(now)) return { window: false, results: [] }
  await prisma.socialPost.deleteMany({ where: { day: { lt: daysBefore(now, KEEP_DAYS) } } })
  const enabled = (await Promise.all(DESTINATIONS.map(async id => ((await isEnabled(id)) ? id : null)))).filter(id => id !== null)
  if (!enabled.length) return { window: true, results: DESTINATIONS.map(destination => ({ destination, status: 'off' as const })) }
  const post = await todayPost(now)
  const results: RunResult[] = []
  for (const id of enabled) {
    // O destinație căzută nu o oprește pe cealaltă.
    try { results.push(await runOne(id, post, 'cron', now)) } catch (e) {
      log(post.day, id, 'eroare', e instanceof Error ? e.name : 'necunoscută')
      results.push({ destination: id, status: 'failed', error: 'Eroare internă (baza de date).' })
    }
  }
  return { window: true, results }
}

// ─── Admin ────────────────────────────────────────────────────────────────────

export async function postNow(id: DestinationId, now = new Date()): Promise<RunResult> {
  return runOne(id, await todayPost(now), 'manual', now)
}

export async function setEnabled(id: DestinationId, on: boolean, confirmed: boolean): Promise<void> {
  if (on) {
    const dest = getDestination(id)
    const problems = dest.problems()
    if (problems.length) throw new ContentError(409, `${dest.label} nu poate fi pornit: ${problems.join('; ')}.`)
    if (id === 'facebook' && !confirmed) throw new ContentError(409, 'Confirmă întâi că token-ul Facebook a fost verificat.')
    const check = await dest.check()
    if (!check.ok) throw new ContentError(409, `${dest.label} nu poate fi pornit. ${check.error}`)
  }
  const value = on ? 'on' : 'off'
  await prisma.setting.upsert({ where: { key: settingKey(id) }, update: { value }, create: { key: settingKey(id), value } })
}

/** După un rezultat incert, omul se uită în canal/pagină și spune ce a găsit. */
export async function resolveUncertain(id: DestinationId, day: string, posted: boolean): Promise<void> {
  const r = await prisma.socialPost.updateMany({
    where: { day, destination: id, status: 'uncertain' },
    data: posted ? { status: 'posted', postedAt: new Date(), error: null } : { status: 'failed', error: 'Verificat manual: nu s-a postat.' },
  })
  if (r.count !== 1) throw new ContentError(409, 'Postarea nu mai e în starea „incert”. Reîncarcă pagina.')
}

export async function adminState(now = new Date()) {
  const [post, rows, enabled] = await Promise.all([
    todayPost(now),
    prisma.socialPost.findMany({ orderBy: [{ day: 'desc' }, { destination: 'asc' }], take: 14 }),
    Promise.all(DESTINATIONS.map(isEnabled)),
  ])
  const latest = await Promise.all(DESTINATIONS.map(destination => prisma.socialPost.findFirst({ where: { destination }, orderBy: { day: 'desc' } })))
  return {
    preview: { day: post.day, text: post.text, note: post.note, length: post.text.length },
    destinations: DESTINATIONS.map((id, i) => {
      const dest = getDestination(id)
      return { id, label: dest.label, enabled: enabled[i], problems: dest.problems(), last: latest[i] ? publicRow(latest[i]) : null }
    }),
    history: rows.map(publicRow),
  }
}
export type AdminState = Awaited<ReturnType<typeof adminState>>

function publicRow(r: { day: string; destination: string; status: string; attempts: number; error: string | null; note: string | null; origin: string; externalId: string | null; postedAt: Date | null; lockedUntil: Date | null }) {
  return {
    day: r.day, destination: r.destination, status: r.status, attempts: r.attempts, error: r.error, note: r.note, origin: r.origin,
    externalId: r.externalId, postedAt: r.postedAt?.toISOString() ?? null,
  }
}

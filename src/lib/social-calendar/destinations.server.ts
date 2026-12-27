/**
 * Destinațiile sociale. Fiecare spune limpede ce s-a întâmplat cu cererea:
 *  - posted:    a răspuns cu succes;
 *  - rejected:  a refuzat sau nu s-a ajuns la server (sigur NU s-a postat, se poate reîncerca);
 *  - uncertain: nu se știe (timp depășit, conexiune ruptă, 5xx) — nu se reîncearcă orbește.
 * Token-urile stau doar în variabile de mediu și nu ajung în erori, jurnale sau răspunsuri.
 */
export const DESTINATIONS = ['telegram', 'facebook'] as const
export type DestinationId = (typeof DESTINATIONS)[number]
export const isDestination = (v: unknown): v is DestinationId => DESTINATIONS.includes(v as DestinationId)

export type SendResult =
  | { status: 'posted'; externalId: string }
  | { status: 'rejected'; error: string; retryAfterSec?: number }
  | { status: 'uncertain'; error: string }
export type CheckResult = { ok: true; detail: string } | { ok: false; error: string }

export interface Destination {
  id: DestinationId
  label: string
  /** Numele variabilelor lipsă sau greșite; [] = configurat. Fără valori. */
  problems(): string[]
  send(text: string, url: string): Promise<SendResult>
  /** Id-ul postării zilei, dacă există deja în pagină; null = nu există; undefined = destinația nu poate verifica. */
  findExisting?(url: string): Promise<{ id: string | null } | { error: string }>
  /** Verifică token-ul și drepturile doar prin citire, fără să posteze. */
  check(): Promise<CheckResult>
}

const TIMEOUT_MS = 20_000
export const GRAPH_VERSION = 'v27.0'

const SECRET_NAMES = ['TELEGRAM_BOT_TOKEN', 'FACEBOOK_PAGE_TOKEN', 'CRON_SECRET'] as const

/** Scoate din mesaj orice seamănă a secret. */
export function scrub(message: string): string {
  let s = message
  for (const name of SECRET_NAMES) {
    const v = process.env[name]?.trim()
    if (v && v.length >= 6) s = s.split(v).join('[ascuns]')
  }
  return s
    .replace(/\d{6,}:[A-Za-z0-9_-]{20,}/g, '[ascuns]')
    .replace(/\bEAA[A-Za-z0-9]{10,}/g, '[ascuns]')
    .replace(/(access_token|token)=[^&\s"']+/gi, '$1=[ascuns]')
    .replace(/\s+/g, ' ').trim().slice(0, 280)
}

/** Doar pentru teste: un server local. Alte gazde sunt ignorate, ca token-ul să nu poată pleca în altă parte. */
function apiBase(envName: string, real: string): string {
  const v = process.env[envName]
  return v && /^http:\/\/127\.0\.0\.1:\d+$/.test(v) ? v : real
}

type Reply = { status: number; json: Record<string, unknown> | null } | { networkError: string; sent: boolean }

/** Erori la care conexiunea nici nu s-a deschis: cererea sigur n-a ajuns. */
const NOT_SENT = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'EHOSTUNREACH', 'ENETUNREACH', 'UND_ERR_CONNECT_TIMEOUT', 'CERT_HAS_EXPIRED'])

async function call(url: string, init: RequestInit): Promise<Reply> {
  try {
    const res = await fetch(url, { ...init, cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) })
    const json = await res.json().catch(() => null)
    return { status: res.status, json: json && typeof json === 'object' ? json as Record<string, unknown> : null }
  } catch (e) {
    const err = e as { name?: string; cause?: { code?: string } }
    const code = err.cause?.code ?? err.name ?? 'eroare'
    return { networkError: String(code), sent: !NOT_SENT.has(String(code)) }
  }
}

function interpretFailure(r: Reply, describe: (json: Record<string, unknown> | null, status: number) => string): Exclude<SendResult, { status: 'posted' }> {
  if ('networkError' in r) {
    return r.sent
      ? { status: 'uncertain', error: scrub(`Fără răspuns (${r.networkError}); nu se știe dacă s-a postat.`) }
      : { status: 'rejected', error: scrub(`Nu s-a putut face conexiunea (${r.networkError}).`) }
  }
  const text = scrub(describe(r.json, r.status))
  // 4xx cu răspuns JSON = refuz sigur; 2xx neînțeles sau 5xx = nu se știe.
  if (r.status >= 400 && r.status < 500 && r.json) return { status: 'rejected', error: text }
  return { status: 'uncertain', error: scrub(`${text} Nu se știe dacă s-a postat.`) }
}

const env = (name: string) => process.env[name]?.trim() ?? ''

// ─── Telegram ─────────────────────────────────────────────────────────────────

function telegramCall(method: string, body: Record<string, unknown>) {
  return call(`${apiBase('SOCIAL_TEST_TELEGRAM_BASE', 'https://api.telegram.org')}/bot${env('TELEGRAM_BOT_TOKEN')}/${method}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  })
}

function telegramError(json: Record<string, unknown> | null, status: number): string {
  const d = typeof json?.description === 'string' ? json.description : ''
  if (status === 401 || status === 404) return 'Telegram: token-ul botului nu e valabil (șters sau înlocuit în BotFather).'
  if (status === 403) return `Telegram: botul nu are voie să posteze în canal. ${d}`
  if (status === 400 && /chat not found/i.test(d)) return 'Telegram: canalul nu a fost găsit (TELEGRAM_CHANNEL_ID greșit sau botul nu e în canal).'
  return `Telegram: eroare ${status}. ${d}`
}

const telegram: Destination = {
  id: 'telegram',
  label: 'Telegram',
  problems() {
    const out: string[] = []
    if (!env('TELEGRAM_BOT_TOKEN')) out.push('lipsește TELEGRAM_BOT_TOKEN')
    else if (!/^\d+:[A-Za-z0-9_-]{20,}$/.test(env('TELEGRAM_BOT_TOKEN'))) out.push('TELEGRAM_BOT_TOKEN nu are forma corectă')
    if (!env('TELEGRAM_CHANNEL_ID')) out.push('lipsește TELEGRAM_CHANNEL_ID')
    else if (!/^(@[A-Za-z][A-Za-z0-9_]{3,}|-100\d+)$/.test(env('TELEGRAM_CHANNEL_ID'))) out.push('TELEGRAM_CHANNEL_ID trebuie să fie @nume sau -100…')
    return out
  },
  async send(text) {
    const r = await telegramCall('sendMessage', { chat_id: env('TELEGRAM_CHANNEL_ID'), text })
    if (!('networkError' in r) && r.status === 200 && r.json?.ok === true) {
      const id = (r.json.result as { message_id?: number } | undefined)?.message_id
      return { status: 'posted', externalId: id === undefined ? '' : String(id) }
    }
    const fail = interpretFailure(r, telegramError)
    const wait = 'json' in r ? Number((r.json?.parameters as { retry_after?: number } | undefined)?.retry_after) : NaN
    return fail.status === 'rejected' && wait > 0 ? { ...fail, retryAfterSec: Math.min(wait, 3600) } : fail
  },
  async check() {
    const chatId = env('TELEGRAM_CHANNEL_ID')
    const me = await telegramCall('getMe', {})
    if ('networkError' in me || me.json?.ok !== true) return { ok: false, error: interpretFailureText(me, telegramError) }
    const botId = (me.json.result as { id?: number }).id
    const member = await telegramCall('getChatMember', { chat_id: chatId, user_id: botId })
    if ('networkError' in member || member.json?.ok !== true) return { ok: false, error: interpretFailureText(member, telegramError) }
    const m = member.json.result as { status?: string; can_post_messages?: boolean }
    if (m.status !== 'administrator' || m.can_post_messages !== true) return { ok: false, error: 'Telegram: botul trebuie să fie administrator al canalului, cu dreptul de a publica mesaje.' }
    return { ok: true, detail: 'Token valabil; botul e administrator și poate publica în canal.' }
  },
}

function interpretFailureText(r: Reply, describe: (json: Record<string, unknown> | null, status: number) => string): string {
  return 'networkError' in r ? scrub(`Nu s-a primit răspuns (${r.networkError}).`) : scrub(describe(r.json, r.status))
}

// ─── Facebook ─────────────────────────────────────────────────────────────────

function facebookCall(path: string, body?: Record<string, unknown>) {
  return call(`${apiBase('SOCIAL_TEST_FACEBOOK_BASE', 'https://graph.facebook.com')}/${GRAPH_VERSION}/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { authorization: `Bearer ${env('FACEBOOK_PAGE_TOKEN')}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  })
}

function facebookError(json: Record<string, unknown> | null, status: number): string {
  const e = json?.error as { code?: number; message?: string } | undefined
  if (e?.code === 190) return 'Facebook: token-ul paginii a expirat sau a fost retras; trebuie generat altul.'
  if (e?.code === 10 || (e?.code !== undefined && e.code >= 200 && e.code < 300)) return `Facebook: lipsește o permisiune (cod ${e.code}).`
  return `Facebook: eroare ${status}${e?.code !== undefined ? ` (cod ${e.code})` : ''}. ${e?.message ?? ''}`
}

const facebook: Destination = {
  id: 'facebook',
  label: 'Facebook',
  problems() {
    const out: string[] = []
    if (!env('FACEBOOK_PAGE_ID')) out.push('lipsește FACEBOOK_PAGE_ID')
    else if (!/^\d+$/.test(env('FACEBOOK_PAGE_ID'))) out.push('FACEBOOK_PAGE_ID trebuie să conțină doar cifre')
    if (!env('FACEBOOK_PAGE_TOKEN')) out.push('lipsește FACEBOOK_PAGE_TOKEN')
    return out
  },
  async send(text, url) {
    const r = await facebookCall(`${env('FACEBOOK_PAGE_ID')}/feed`, { message: text, link: url })
    if (!('networkError' in r) && r.status === 200 && typeof r.json?.id === 'string') return { status: 'posted', externalId: r.json.id }
    return interpretFailure(r, facebookError)
  },
  async findExisting(url) {
    const r = await facebookCall(`${env('FACEBOOK_PAGE_ID')}/posts?fields=id,message&limit=25`)
    if ('networkError' in r || r.status !== 200 || !Array.isArray(r.json?.data)) return { error: interpretFailureText(r, facebookError) }
    const hit = (r.json.data as { id?: string; message?: string }[]).find(p => p.message?.split(/\s/).includes(url))
    return { id: hit?.id ?? null }
  },
  async check() {
    const me = await facebookCall('me?fields=id')
    if ('networkError' in me || me.status !== 200) return { ok: false, error: interpretFailureText(me, facebookError) }
    if (me.json?.id !== env('FACEBOOK_PAGE_ID')) return { ok: false, error: 'Facebook: token-ul nu e al paginii din FACEBOOK_PAGE_ID (probabil e token de utilizator).' }
    const posts = await facebook.findExisting!('-')
    if ('error' in posts) return { ok: false, error: posts.error }
    return { ok: true, detail: 'Token-ul paginii e valabil și poate citi postările. Dreptul de a publica se confirmă doar la prima postare.' }
  },
}

const ALL: Record<DestinationId, Destination> = { telegram, facebook }
export const getDestination = (id: DestinationId): Destination => ALL[id]

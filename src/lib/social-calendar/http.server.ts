import { timingSafeEqual } from 'node:crypto'
import { ContentError } from '@/lib/content/errors'
import { requestOrigin } from '@/lib/media/adminAuth.server'
import { NO_STORE } from '@/lib/mobile/http.server'

export function cronAuthorized(header: string | null): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret || !header) return false
  const a = Buffer.from(header)
  const b = Buffer.from(`Bearer ${secret}`)
  return a.length === b.length && timingSafeEqual(a, b)
}

/** CSRF: comenzile vin doar din paginile noastre, ca JSON (peste cookie-ul de sesiune SameSite). */
export function requireSameOrigin(req: Request): void {
  const origin = req.headers.get('origin')
  const site = req.headers.get('sec-fetch-site')
  const json = (req.headers.get('content-type') ?? '').toLowerCase().startsWith('application/json')
  if (!json || !origin || origin !== requestOrigin(req.headers, '') || (site && site !== 'same-origin')) {
    throw new ContentError(403, 'Cerere respinsă: nu vine din pagina de administrare.')
  }
}

export function socialError(e: unknown, where: string): Response {
  if (e instanceof ContentError) return Response.json({ error: e.message }, { status: e.status, headers: NO_STORE })
  const code = (e as { code?: unknown } | null)?.code
  console.error(`[calendar-social] ${where}:`, e instanceof Error ? e.name : typeof e, typeof code === 'string' ? code : '')
  const error = code === 'P2021' ? 'Tabela SocialPost lipsește: rulează SQL-ul din docs/calendar-social.md.' : 'Eroare la server. Încearcă din nou.'
  return Response.json({ error }, { status: 500, headers: NO_STORE })
}

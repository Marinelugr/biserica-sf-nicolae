import { auth } from '@/auth'
import { prisma } from '@/lib/prisma'
import { ContentError } from '@/lib/content/errors'
import { RateLimiter } from '@/lib/media/rateLimit'
import { CSRF_MESSAGE, isSameOrigin, needsOriginCheck } from '@/lib/sameOrigin'
import { needsReauth } from './session'

export const NO_STORE = { 'Cache-Control': 'no-store, private' }

// Autosalvarea trimite cel mult ~12 cereri/min; restul e rezervă pentru rotiri și publicări.
const actionsPerUser = new RateLimiter(120, 60_000)
const deletesPerUser = new RateLimiter(10, 60_000)

async function sessionUser() {
  const session = await auth()
  let id = session?.user?.id
  if (!id && session?.user?.email) id = (await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } }))?.id
  if (!session || !id) throw new ContentError(401, 'Sesiunea a expirat. Intră din nou (Face ID sau parolă).')
  return { id, authAt: session.authAt }
}

/** Utilizatorul din sesiunea de admin (parolă sau passkey); altfel 401. */
export async function requireAdminUser(): Promise<string> {
  return (await sessionUser()).id
}

/**
 * Pentru aplicația de pe telefon, în plus: la 30 de zile de la login 401 cu codul `reauth` (din nou Face ID), iar
 * acțiunile (nu GET) doar din paginile noastre (CSRF) și cu limită pe minut.
 */
export async function requireMobileUser(req: Request): Promise<string> {
  const { id, authAt } = await sessionUser()
  if (needsReauth(authAt)) throw new ContentError(401, 'Au trecut 30 de zile de la ultima autentificare. Intră din nou cu Face ID.', 'reauth')
  if (needsOriginCheck(req.method)) {
    if (!isSameOrigin(req.headers)) throw new ContentError(403, CSRF_MESSAGE, 'csrf')
    if (!actionsPerUser.take(id)) throw new ContentError(429, 'Prea multe cereri. Așteaptă un minut.', 'rate')
  }
  return id
}

/** Ștergerile definitive au o limită separată, mai mică. */
export function limitDeletes(userId: string) {
  if (!deletesPerUser.take(userId)) throw new ContentError(429, 'Prea multe ștergeri. Așteaptă un minut.', 'rate')
}

export async function readJson(req: Request, maxBytes = 512 * 1024): Promise<unknown> {
  const len = Number(req.headers.get('content-length') || 0)
  if (len > maxBytes) throw new ContentError(413, 'Ciorna e prea mare.')
  try { return await req.json() } catch { throw new ContentError(400, 'Cerere invalidă.') }
}

export function errorJson(e: unknown, where: string): Response {
  if (e instanceof ContentError) return Response.json({ error: e.message, code: e.code }, { status: e.status, headers: NO_STORE })
  console.error(`[mobil] ${where}:`, e instanceof Error ? e.name : typeof e)
  return Response.json({ error: 'Eroare la server. Ciorna e păstrată; încearcă din nou.' }, { status: 500, headers: NO_STORE })
}

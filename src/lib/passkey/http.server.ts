import { auth } from '@/auth'
import { prisma } from '@/lib/prisma'
import { RateLimiter, clientIp } from '@/lib/media/rateLimit'
import { PasskeyError } from './passkey.server'

// Login public: 20 cereri de opțiuni și 10 verificări pe minut / IP (în memorie, per proces).
const optionsPerIp = new RateLimiter(20, 60_000)
const verifyPerIp = new RateLimiter(10, 60_000)
// Admin: înregistrare/gestiune, mai larg.
const adminPerUser = new RateLimiter(30, 60_000)

export function limitLogin(kind: 'options' | 'verify', headers: Headers) {
  const ok = (kind === 'options' ? optionsPerIp : verifyPerIp).take(clientIp(headers))
  if (!ok) throw new PasskeyError(429, 'rate', 'Prea multe încercări. Așteaptă un minut și încearcă din nou.')
}

/** Id-ul utilizatorului din sesiunea de admin (login cu parolă sau passkey); altfel 401. */
export async function requireAdminUserId(): Promise<string> {
  const session = await auth()
  let id = session?.user?.id
  if (!id && session?.user?.email) {
    id = (await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } }))?.id
  }
  if (!session || !id) throw new PasskeyError(401, 'auth', 'Sesiunea a expirat. Autentifică-te din nou cu parola.')
  if (!adminPerUser.take(id)) throw new PasskeyError(429, 'rate', 'Prea multe încercări. Așteaptă un minut.')
  return id
}

export async function readJson(req: Request): Promise<unknown> {
  const len = Number(req.headers.get('content-length') || 0)
  if (len > 64 * 1024) throw new PasskeyError(413, 'bad-request', 'Cerere prea mare.')
  try { return await req.json() } catch { throw new PasskeyError(400, 'bad-request', 'Cerere invalidă.') }
}

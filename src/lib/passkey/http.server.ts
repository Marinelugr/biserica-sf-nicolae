import bcrypt from 'bcryptjs'
import { auth } from '@/auth'
import { prisma } from '@/lib/prisma'
import { guardPassword } from '@/lib/login/guard.server'
import { minutesLeft, minutesText } from '@/lib/login/policy'
import { RateLimiter, clientIp } from '@/lib/media/rateLimit'
import { PasskeyError } from './passkey.server'

// Login public: 20 cereri de opțiuni și 10 verificări pe minut / IP (în memorie, per proces).
const optionsPerIp = new RateLimiter(20, 60_000)
const verifyPerIp = new RateLimiter(10, 60_000)
// Admin: înregistrare/gestiune, mai larg. Confirmarea parolei are limita loginului (src/lib/login), ținută în bază.
const adminPerUser = new RateLimiter(30, 60_000)

/** Înregistrarea unui passkey cere un login cu parola din ultimele 10 minute sau parola reintrodusă. */
export const REAUTH_WINDOW_S = 10 * 60

export function limitLogin(kind: 'options' | 'verify', headers: Headers) {
  const ok = (kind === 'options' ? optionsPerIp : verifyPerIp).take(clientIp(headers))
  if (!ok) throw new PasskeyError(429, 'rate', 'Prea multe încercări. Așteaptă un minut și încearcă din nou.')
}

/** Id-ul utilizatorului din sesiunea de admin (login cu parolă sau passkey); altfel 401. */
export async function requireAdminUserId(): Promise<string> {
  return (await requireAdmin()).userId
}

/**
 * Reconfirmare înainte de a adăuga un passkey: o sesiune furată (sau un passkey pierdut) nu poate înrola
 * un passkey nou fără parolă. Trece dacă sesiunea a pornit cu parola acum < 10 min sau dacă parola e corectă.
 */
export async function requireRecentPassword(password: unknown, headers = new Headers()): Promise<string> {
  const { userId, session } = await requireAdmin()
  const now = Math.floor(Date.now() / 1000)
  if (session.authMethod === 'password' && typeof session.authAt === 'number' && now - session.authAt < REAUTH_WINDOW_S) return userId
  if (typeof password !== 'string' || !password) {
    throw new PasskeyError(403, 'reauth', 'Pentru siguranță, confirmă parola contului ca să adaugi un dispozitiv.')
  }
  const r = await guardPassword({ kind: 'confirm', account: userId, ip: clientIp(headers) }, async () => {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { password: true } })
    const ok = !!user?.password && await bcrypt.compare(password.slice(0, 200), user.password)
    return { value: ok || null, knownAccount: true }
  })
  if (r.status === 'blocked') throw new PasskeyError(429, 'rate', `Prea multe încercări. Așteaptă ${minutesText(minutesLeft(r.until))}.`)
  if (r.status === 'wrong') throw new PasskeyError(403, 'reauth', 'Parola nu este corectă.')
  return userId
}

async function requireAdmin() {
  const session = await auth()
  let id = session?.user?.id
  if (!id && session?.user?.email) {
    id = (await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } }))?.id
  }
  if (!session || !id) throw new PasskeyError(401, 'auth', 'Sesiunea a expirat. Autentifică-te din nou cu parola.')
  if (!adminPerUser.take(id)) throw new PasskeyError(429, 'rate', 'Prea multe încercări. Așteaptă un minut.')
  return { userId: id, session }
}

export async function readJson(req: Request): Promise<unknown> {
  const len = Number(req.headers.get('content-length') || 0)
  if (len > 64 * 1024) throw new PasskeyError(413, 'bad-request', 'Cerere prea mare.')
  try { return await req.json() } catch { throw new PasskeyError(400, 'bad-request', 'Cerere invalidă.') }
}

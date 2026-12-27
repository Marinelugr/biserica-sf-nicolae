import { auth } from '@/auth'
import { CSRF_MESSAGE, isSameOrigin, needsOriginCheck } from '@/lib/sameOrigin'
import { MediaError } from './inbox.server'

/** Cu `req`: acțiunile (nu GET) trebuie să vină din paginile noastre (CSRF). */
export async function requireAdminId(req?: Request): Promise<string> {
  const session = await auth()
  const id = session?.user?.id ?? (session?.user as { email?: string } | undefined)?.email
  if (!session || !id) throw new MediaError(401, 'Sesiunea a expirat. Autentifică-te din nou.', 'auth')
  if (req && needsOriginCheck(req.method) && !isSameOrigin(req.headers)) throw new MediaError(403, CSRF_MESSAGE, 'csrf')
  return id
}

/** Adresa la care a fost deschis admin-ul (aceeași gazdă trebuie să fie accesibilă de pe telefon). */
export function requestOrigin(headers: Headers, fallback: string): string {
  const host = headers.get('x-forwarded-host')?.split(',')[0]?.trim() || headers.get('host')
  if (!host || !/^[A-Za-z0-9.:[\]-]+$/.test(host)) return fallback
  const proto = headers.get('x-forwarded-proto')?.split(',')[0]?.trim()
  const scheme = proto === 'http' || proto === 'https' ? proto : (/^(localhost|127\.|0\.0\.0\.0|192\.168\.|10\.)/.test(host) ? 'http' : 'https')
  return `${scheme}://${host}`
}

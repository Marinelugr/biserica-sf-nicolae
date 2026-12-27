// CSRF: acțiunile din admin vin doar din paginile noastre (peste cookie-ul de sesiune SameSite=Lax).
// Browserele trimit mereu `Origin` la POST/PUT/PATCH/DELETE; o pagină străină nu îl poate falsifica.

const hostOf = (origin: string): string | null => { try { return new URL(origin).host.toLowerCase() } catch { return null } }

/** true doar dacă cererea vine sigur de pe același site: `Origin` cu gazda noastră și, dacă există, `Sec-Fetch-Site: same-origin`. */
export function isSameOrigin(headers: Headers): boolean {
  const site = headers.get('sec-fetch-site')
  if (site && site !== 'same-origin') return false
  const origin = hostOf(headers.get('origin') ?? '')
  if (!origin) return false
  const hosts = [headers.get('x-forwarded-host')?.split(',')[0], headers.get('host')].map(h => h?.trim().toLowerCase())
  return hosts.includes(origin)
}

export const CSRF_MESSAGE = 'Cerere respinsă: nu vine din pagina de administrare.'
const SAFE = new Set(['GET', 'HEAD', 'OPTIONS'])
export const needsOriginCheck = (method: string): boolean => !SAFE.has(method.toUpperCase())

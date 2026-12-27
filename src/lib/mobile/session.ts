// Sesiunea din aplicația de pe telefon: cookie-ul se prelungește singur la folosire, dar la 30 de zile de la
// ultima autentificare reală se cere din nou Face ID (sau parola). Regula e verificată pe server.

export const REAUTH_DAYS = 30

/** `authAt` = secunde epoch de la ultimul login (din JWT). Fără el (sesiuni foarte vechi) se cere din nou. */
export function needsReauth(authAt: number | undefined, nowMs = Date.now()): boolean {
  if (typeof authAt !== 'number' || !Number.isFinite(authAt)) return true
  return nowMs / 1000 - authAt > REAUTH_DAYS * 86_400
}

export const reauthDate = (authAt: number): Date => new Date((authAt + REAUTH_DAYS * 86_400) * 1000)

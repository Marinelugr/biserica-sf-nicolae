// Configurația WebAuthn. RP ID și originea vin DOAR din variabile de mediu (niciodată din antetele cererii).
// Implicit: din AUTH_URL / NEXTAUTH_URL / NEXT_PUBLIC_SITE_URL, care în producție sunt https://parintelemarin.com.

export const RP_NAME = 'Parohia Sfântul Ierarh Nicolae'
export const CHALLENGE_TTL_MS = 5 * 60_000
export const TICKET_TTL_MS = 60_000
export const LABEL_MAX = 60

export type WebAuthnConfig = { rpID: string; origin: string }

export function webAuthnConfig(env: Record<string, string | undefined> = process.env): WebAuthnConfig {
  const base = env.WEBAUTHN_ORIGIN || env.AUTH_URL || env.NEXTAUTH_URL || env.NEXT_PUBLIC_SITE_URL || 'https://parintelemarin.com'
  const url = new URL(base)
  return { origin: url.origin, rpID: env.WEBAUTHN_RP_ID || url.hostname }
}

/** Eticheta implicită a dispozitivului, din User-Agent (doar pentru afișare). */
export function defaultLabel(ua: string | null | undefined): string {
  const s = ua ?? ''
  if (/iPhone/.test(s)) return 'iPhone'
  if (/iPad/.test(s)) return 'iPad'
  if (/Android/.test(s)) return 'Telefon Android'
  if (/Macintosh|Mac OS X/.test(s)) return 'Mac'
  if (/Windows/.test(s)) return 'Calculator Windows'
  return 'Dispozitiv'
}

export function cleanLabel(input: unknown, fallback: string): string {
  const s = typeof input === 'string' ? input.replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, LABEL_MAX) : ''
  return s || fallback
}

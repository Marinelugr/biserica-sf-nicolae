// Tokenul de împerechere: 32 de octeți aleatori (256 biți), base64url (43 de caractere).
// În baza de date stă doar SHA-256 al lui; tokenul brut există doar în URL-ul arătat adminului.
import { createHash, randomBytes } from 'node:crypto'

export const TOKEN_BYTES = 32
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/

export function generateToken(): string {
  return randomBytes(TOKEN_BYTES).toString('base64url')
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token, 'utf8').digest('hex')
}

/** Forma corectă (lungime + alfabet). Orice altceva e refuzat fără interogare în bază. */
export function isTokenShape(value: unknown): value is string {
  return typeof value === 'string' && TOKEN_RE.test(value)
}

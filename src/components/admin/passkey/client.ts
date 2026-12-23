'use client'

import { browserSupportsWebAuthn, platformAuthenticatorIsAvailable, startAuthentication, startRegistration } from '@simplewebauthn/browser'
import { signIn } from 'next-auth/react'
import { useSyncExternalStore } from 'react'

/** Marcaj local: pe acest dispozitiv există un passkey (doar pentru a nu repeta propunerea). */
export const LOCAL_FLAG = 'pm-passkey-device'
export const OFFER_FLAG = 'pm-passkey-offer' // sessionStorage: tocmai s-a intrat cu parola
export const OFFER_DISMISSED = 'pm-passkey-offer-dismissed'

export class PasskeyClientError extends Error {
  constructor(readonly code: string, message: string) { super(message) }
}

const MESSAGES: Record<string, string> = {
  cancelled: 'Operațiunea a fost anulată sau a expirat. Încearcă din nou.',
  unsupported: 'Acest browser sau dispozitiv nu acceptă Face ID / amprentă pentru site-uri. Intră cu parola.',
  duplicate: 'Acest dispozitiv este deja înregistrat.',
  network: 'Fără conexiune la server. Verifică internetul și încearcă din nou.',
}

/** Mesaj în română pentru erorile din browser (WebAuthn) și de la server. */
export function toMessage(e: unknown): string {
  if (e instanceof PasskeyClientError) return e.message
  const name = (e as { name?: string })?.name
  const code = (e as { code?: string })?.code
  if (code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED' || name === 'InvalidStateError') return MESSAGES.duplicate
  if (name === 'NotAllowedError' || name === 'AbortError' || code === 'ERROR_CEREMONY_ABORTED') return MESSAGES.cancelled
  if (name === 'NotSupportedError' || name === 'SecurityError' || code === 'ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY') return MESSAGES.unsupported
  if (name === 'TypeError') return MESSAGES.network
  return 'Nu a reușit. Încearcă din nou sau intră cu parola.'
}

const noSubscribe = () => () => {}

/** Valoare citită doar în browser (pe server: `serverValue`), fără setState în efecte. */
export function useClientValue<T extends string | boolean | null>(read: () => T, serverValue: T): T {
  return useSyncExternalStore(noSubscribe, read, () => serverValue)
}

export const usePasskeysSupported = () => useClientValue(passkeysSupported, false)

export function passkeysSupported(): boolean {
  return typeof window !== 'undefined' && 'PublicKeyCredential' in window && browserSupportsWebAuthn()
}

async function post<T>(url: string, body?: unknown, method = 'POST'): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw new PasskeyClientError(data.code || String(res.status), data.error || 'Eroare la server. Încearcă din nou.')
  return data as T
}

export const api = {
  list: () => post<{ passkeys: Device[]; hasPassword: boolean }>('/api/admin/passkey', undefined, 'GET'),
  rename: (id: string, label: string) => post(`/api/admin/passkey/${encodeURIComponent(id)}`, { label }, 'PATCH'),
  revoke: (id: string) => post(`/api/admin/passkey/${encodeURIComponent(id)}`, undefined, 'DELETE'),
}

export type Device = { id: string; deviceLabel: string; createdAt: string; lastUsedAt: string | null; backedUp: boolean }

/** Înregistrează un passkey pentru contul logat. `label` gol = eticheta implicită (din tipul dispozitivului). */
export async function registerPasskey(label?: string, password?: string) {
  if (!passkeysSupported()) throw new PasskeyClientError('unsupported', MESSAGES.unsupported)
  // Serverul cere parola doar dacă login-ul cu parola e mai vechi de 10 minute (eroare „reauth”).
  const { options } = await post<{ options: Parameters<typeof startRegistration>[0]['optionsJSON'] }>('/api/admin/passkey/register/options', password ? { password } : {})
  const response = await startRegistration({ optionsJSON: options })
  const { passkey } = await post<{ passkey: { id: string; deviceLabel: string } }>('/api/admin/passkey/register/verify', { response, label })
  try { localStorage.setItem(LOCAL_FLAG, '1') } catch { /* mod privat */ }
  return passkey
}

/** Login cu passkey. `autofill` = UI condițional (propunerea apare în câmpul de email). */
export async function loginWithPasskey({ autofill = false } = {}) {
  const { options } = await post<{ options: Parameters<typeof startAuthentication>[0]['optionsJSON'] }>('/api/auth/passkey/options')
  const response = await startAuthentication({ optionsJSON: options, useBrowserAutofill: autofill })
  const { ticket } = await post<{ ticket: string }>('/api/auth/passkey/verify', { response })
  const result = await signIn('passkey', { ticket, redirect: false })
  if (!result || result.error) throw new PasskeyClientError('invalid', 'Autentificarea nu a reușit. Încearcă din nou sau intră cu parola.')
  try { localStorage.setItem(LOCAL_FLAG, '1') } catch { /* mod privat */ }
}

/** După login cu parola: propune Face ID doar pe telefon/tabletă cu autentificator integrat și fără passkey aici. */
export async function markOfferAfterPasswordLogin() {
  try {
    if (!passkeysSupported() || localStorage.getItem(LOCAL_FLAG) || localStorage.getItem(OFFER_DISMISSED)) return
    if (!window.matchMedia('(pointer: coarse)').matches) return
    if (!(await platformAuthenticatorIsAvailable())) return
    sessionStorage.setItem(OFFER_FLAG, '1')
  } catch { /* fără propunere */ }
}

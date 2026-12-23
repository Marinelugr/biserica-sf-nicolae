import {
  generateAuthenticationOptions, generateRegistrationOptions, verifyAuthenticationResponse, verifyRegistrationResponse,
  type AuthenticationResponseJSON, type RegistrationResponseJSON,
} from '@simplewebauthn/server'
import { prisma } from '@/lib/prisma'
import { CHALLENGE_TTL_MS, RP_NAME, cleanLabel, defaultLabel, webAuthnConfig } from './config'
import { challengeState, consumeChallenge, issueChallenge } from './challenge.server'

export type PasskeyErrorCode = 'auth' | 'reauth' | 'expired' | 'invalid' | 'unknown' | 'duplicate' | 'last' | 'notfound' | 'rate' | 'bad-request'

export class PasskeyError extends Error {
  constructor(readonly status: number, readonly code: PasskeyErrorCode, message: string) { super(message) }
}

const MSG = {
  expired: 'Cererea a expirat. Încearcă din nou.',
  invalid: 'Verificarea nu a reușit. Încearcă din nou sau intră cu parola.',
  unknown: 'Dispozitiv necunoscut sau revocat. Intră cu parola.',
} as const

/** userHandle-ul WebAuthn al unui utilizator: octeții UTF-8 ai id-ului (fără date personale). */
export const userHandleOf = (userId: string) => Buffer.from(userId, 'utf8').toString('base64url')

/** Challenge-ul din clientDataJSON. Nu e de încredere până nu e găsit (după hash) în baza de date. */
export function clientChallenge(response: unknown): string | null {
  try {
    const raw = (response as { response?: { clientDataJSON?: unknown } })?.response?.clientDataJSON
    if (typeof raw !== 'string' || raw.length > 4096) return null
    const data = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as { challenge?: unknown }
    return typeof data.challenge === 'string' ? data.challenge : null
  } catch { return null }
}

async function claim(response: unknown, purpose: 'register' | 'login') {
  const challenge = clientChallenge(response)
  const row = await consumeChallenge(challenge, purpose)
  if (row) return { challenge: challenge as string, userId: row.userId }
  const state = await challengeState(challenge)
  if (state === 'expired') throw new PasskeyError(400, 'expired', MSG.expired)
  throw new PasskeyError(400, 'invalid', MSG.invalid)
}

// ─── Înregistrare (doar dintr-o sesiune de admin) ──────────────────────────

export async function registrationOptions(userId: string, userAgent: string | null) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true, name: true } })
  if (!user) throw new PasskeyError(401, 'auth', 'Sesiunea a expirat. Autentifică-te din nou.')
  const { rpID } = webAuthnConfig()
  const active = await prisma.passkey.findMany({ where: { userId, revokedAt: null }, select: { credentialId: true, transports: true } })
  const { bytes } = await issueChallenge('register', userId)
  const options = await generateRegistrationOptions({
    rpName: RP_NAME,
    rpID,
    userName: user.email,
    userDisplayName: user.name || user.email,
    userID: new Uint8Array(Buffer.from(user.id, 'utf8')),
    challenge: bytes,
    timeout: CHALLENGE_TTL_MS,
    attestationType: 'none',
    excludeCredentials: active.map(p => ({ id: p.credentialId, transports: p.transports })),
    authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'preferred', userVerification: 'required' },
  })
  return { options, defaultLabel: defaultLabel(userAgent) }
}

export async function registrationVerify(userId: string, body: unknown, userAgent: string | null) {
  const { response, label } = (body ?? {}) as { response?: RegistrationResponseJSON; label?: unknown }
  const { challenge, userId: owner } = await claim(response, 'register')
  if (owner !== userId) throw new PasskeyError(400, 'invalid', MSG.invalid)
  const { origin, rpID } = webAuthnConfig()
  let verification
  try {
    verification = await verifyRegistrationResponse({
      response: response as RegistrationResponseJSON,
      expectedChallenge: challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
    })
  } catch { throw new PasskeyError(400, 'invalid', MSG.invalid) } // mesajul bibliotecii poate conține challenge-uri: nu se loghează
  if (!verification.verified || !verification.registrationInfo.userVerified) throw new PasskeyError(400, 'invalid', MSG.invalid)
  const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo
  try {
    const row = await prisma.passkey.create({
      data: {
        userId,
        credentialId: credential.id,
        publicKey: new Uint8Array(credential.publicKey),
        counter: BigInt(credential.counter),
        transports: credential.transports ?? [],
        deviceLabel: cleanLabel(label, defaultLabel(userAgent)),
        deviceType: credentialDeviceType,
        backedUp: credentialBackedUp,
      },
      select: { id: true, deviceLabel: true },
    })
    return row
  } catch (e) {
    if ((e as { code?: unknown })?.code === 'P2002') {
      throw new PasskeyError(409, 'duplicate', 'Acest dispozitiv este deja înregistrat.')
    }
    throw e
  }
}

// ─── Autentificare (publică) ───────────────────────────────────────────────

export async function authenticationOptions() {
  const { rpID } = webAuthnConfig()
  const { bytes } = await issueChallenge('login', null)
  return generateAuthenticationOptions({ rpID, challenge: bytes, userVerification: 'required', timeout: CHALLENGE_TTL_MS })
}

/** Verifică răspunsul și întoarce un tichet de unică folosință (60 s) pentru sesiunea NextAuth. */
export async function authenticationVerify(body: unknown): Promise<{ ticket: string }> {
  const response = (body as { response?: AuthenticationResponseJSON } | null)?.response
  const { challenge } = await claim(response, 'login')
  const credentialId = typeof response?.id === 'string' ? response.id : ''
  const passkey = credentialId.length > 0 && credentialId.length <= 1024
    ? await prisma.passkey.findUnique({ where: { credentialId }, include: { user: { select: { id: true } } } })
    : null
  if (!passkey || passkey.revokedAt || !passkey.user) throw new PasskeyError(400, 'unknown', MSG.unknown)
  const handle = response?.response?.userHandle
  if (handle && handle !== userHandleOf(passkey.userId)) throw new PasskeyError(400, 'unknown', MSG.unknown)

  const { origin, rpID } = webAuthnConfig()
  let verification
  try {
    verification = await verifyAuthenticationResponse({
      response: response as AuthenticationResponseJSON,
      expectedChallenge: challenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
      credential: {
        id: passkey.credentialId,
        publicKey: new Uint8Array(passkey.publicKey),
        counter: Number(passkey.counter),
        transports: passkey.transports,
      },
    })
  } catch { throw new PasskeyError(400, 'invalid', MSG.invalid) }
  if (!verification.verified || !verification.authenticationInfo.userVerified) throw new PasskeyError(400, 'invalid', MSG.invalid)

  // Contorul se actualizează doar dacă nu s-a schimbat între timp (două cereri paralele cu același răspuns).
  const updated = await prisma.passkey.updateMany({
    where: { id: passkey.id, counter: passkey.counter, revokedAt: null },
    data: { counter: BigInt(verification.authenticationInfo.newCounter), lastUsedAt: new Date() },
  })
  if (updated.count !== 1) throw new PasskeyError(400, 'invalid', MSG.invalid)
  const { value } = await issueChallenge('ticket', passkey.userId, new Date(), passkey.id)
  return { ticket: value }
}

/** Folosit de providerul NextAuth „passkey”: tichet valid → utilizatorul pentru sesiune. */
export async function redeemLoginTicket(ticket: unknown) {
  const row = await consumeChallenge(ticket, 'ticket')
  if (!row?.userId) return null
  const user = await prisma.user.findUnique({ where: { id: row.userId }, select: { id: true, email: true, name: true, role: true } })
  if (!user || !row.passkeyId || !(await isPasskeyActive(row.passkeyId, user.id))) return null
  return { ...user, passkeyId: row.passkeyId }
}

/** Sesiunile pornite cu un passkey rămân valabile doar cât passkey-ul nu e revocat (vezi callback-ul jwt din auth.ts). */
export async function isPasskeyActive(passkeyId: string, userId?: string): Promise<boolean> {
  const n = await prisma.passkey.count({ where: { id: passkeyId, revokedAt: null, ...(userId ? { userId } : {}) } })
  return n === 1
}

// ─── Dispozitive de încredere ──────────────────────────────────────────────

export async function listPasskeys(userId: string) {
  const [rows, user] = await Promise.all([
    prisma.passkey.findMany({
      where: { userId, revokedAt: null },
      orderBy: { createdAt: 'asc' },
      select: { id: true, deviceLabel: true, createdAt: true, lastUsedAt: true, backedUp: true },
    }),
    prisma.user.findUnique({ where: { id: userId }, select: { password: true } }),
  ])
  return { passkeys: rows, hasPassword: !!user?.password }
}

export async function renamePasskey(userId: string, id: string, label: unknown) {
  const deviceLabel = cleanLabel(label, '')
  if (!deviceLabel) throw new PasskeyError(400, 'bad-request', 'Scrie un nume pentru dispozitiv.')
  const r = await prisma.passkey.updateMany({ where: { id, userId, revokedAt: null }, data: { deviceLabel } })
  if (r.count !== 1) throw new PasskeyError(404, 'notfound', 'Dispozitivul nu a fost găsit.')
  return { id, deviceLabel }
}

export async function revokePasskey(userId: string, id: string) {
  const [user, others] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { password: true } }),
    prisma.passkey.count({ where: { userId, revokedAt: null, NOT: { id } } }),
  ])
  if (!user?.password && others === 0) {
    throw new PasskeyError(409, 'last', 'Aceasta este ultima metodă de autentificare a contului: nu poate fi revocată.')
  }
  const r = await prisma.passkey.updateMany({ where: { id, userId, revokedAt: null }, data: { revokedAt: new Date() } })
  if (r.count !== 1) throw new PasskeyError(404, 'notfound', 'Dispozitivul nu a fost găsit.')
  return { id }
}

// ─── Răspunsuri HTTP ───────────────────────────────────────────────────────

export const NO_STORE = { 'Cache-Control': 'no-store' }

export function passkeyErrorResponse(e: unknown): Response {
  if (e instanceof PasskeyError) {
    return Response.json({ error: e.message, code: e.code }, { status: e.status, headers: NO_STORE })
  }
  // Fără detalii în log: mesajele pot conține challenge-uri sau ID-uri de credential.
  console.error('[passkey] eroare internă:', e instanceof Error ? e.name : typeof e)
  return Response.json({ error: 'Eroare la server. Încearcă din nou sau intră cu parola.', code: 'server' }, { status: 500, headers: NO_STORE })
}

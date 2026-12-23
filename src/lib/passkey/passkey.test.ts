import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createFakePrisma } from './fakePrisma.test-helper'
import { createSoftAuthenticator } from './softAuthenticator.test-helper'

const db = vi.hoisted(() => ({ current: null as unknown }))
vi.mock('@/lib/prisma', () => ({ get prisma() { return db.current } }))

const ORIGIN = 'https://parintelemarin.com'
const RP = 'parintelemarin.com'
const ok = { origin: ORIGIN, rpID: RP }

let fake: ReturnType<typeof createFakePrisma>
let mod: typeof import('./passkey.server')
let challenges: typeof import('./challenge.server')

beforeEach(async () => {
  vi.stubEnv('WEBAUTHN_ORIGIN', ORIGIN)
  vi.stubEnv('WEBAUTHN_RP_ID', RP)
  fake = createFakePrisma()
  db.current = fake
  await fake.user.create({ data: { id: 'u1', email: 'admin@exemplu.md', name: 'Admin', password: 'hash' } })
  await fake.user.create({ data: { id: 'u2', email: 'altul@exemplu.md', name: 'Altul', password: 'hash' } })
  mod = await import('./passkey.server')
  challenges = await import('./challenge.server')
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs() })

async function registered(userId = 'u1') {
  const auth = createSoftAuthenticator()
  const { options } = await mod.registrationOptions(userId, 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')
  const pk = await mod.registrationVerify(userId, { response: auth.register(options, ok) }, 'iPhone')
  return { auth, pk }
}
async function loginResponse(auth: ReturnType<typeof createSoftAuthenticator>, o: Partial<{ origin: string; rpID: string; uv: boolean; counter: number; userHandle: string }> = {}) {
  const options = await mod.authenticationOptions()
  return { response: auth.authenticate(options, { ...ok, ...o }), options }
}
const code = async (p: Promise<unknown>) => { try { await p; return 'ok' } catch (e) { return (e as { code?: string }).code } }

describe('înregistrare', () => {
  it('opțiuni: platform, UV obligatoriu, challenge salvat doar ca hash', async () => {
    const { options, defaultLabel } = await mod.registrationOptions('u1', 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)')
    expect(options.rp.id).toBe(RP)
    expect(options.authenticatorSelection).toMatchObject({ authenticatorAttachment: 'platform', residentKey: 'preferred', userVerification: 'required' })
    expect(defaultLabel).toBe('iPhone')
    const row = fake.authChallenge.rows[0]
    expect(row.challengeHash).toBe(challenges.sha256(options.challenge))
    expect(JSON.stringify(fake.authChallenge.rows)).not.toContain(options.challenge)
    expect(row.purpose).toBe('register')
    expect((row.expiresAt as Date).getTime() - Date.now()).toBeGreaterThan(4 * 60_000)
  })

  it('verificare reușită: passkey salvat, etichetă curățată', async () => {
    const auth = createSoftAuthenticator()
    const { options } = await mod.registrationOptions('u1', null)
    const pk = await mod.registrationVerify('u1', { response: auth.register(options, ok), label: '  <b>iPhone</b>   Părinte ' }, null)
    expect(pk.deviceLabel).toBe('biPhone/b Părinte')
    expect(fake.passkey.rows).toHaveLength(1)
    expect(fake.passkey.rows[0].credentialId).toBe(auth.id)
  })

  it('challenge refolosit → refuzat', async () => {
    const auth = createSoftAuthenticator()
    const { options } = await mod.registrationOptions('u1', null)
    const response = auth.register(options, ok)
    await mod.registrationVerify('u1', { response }, null)
    expect(await code(mod.registrationVerify('u1', { response }, null))).toBe('invalid')
  })

  it('challenge expirat (după 5 min) → „expired”', async () => {
    const auth = createSoftAuthenticator()
    const { options } = await mod.registrationOptions('u1', null)
    vi.useFakeTimers({ now: Date.now() + 5 * 60_000 + 1000 })
    expect(await code(mod.registrationVerify('u1', { response: auth.register(options, ok) }, null))).toBe('expired')
  })

  it('challenge emis pentru alt utilizator → refuzat', async () => {
    const auth = createSoftAuthenticator()
    const { options } = await mod.registrationOptions('u2', null)
    expect(await code(mod.registrationVerify('u1', { response: auth.register(options, ok) }, null))).toBe('invalid')
  })

  it('origin greșit / rpID greșit / fără user verification → refuzat', async () => {
    for (const bad of [{ origin: 'https://evil.example' }, { rpID: 'evil.example' }, { uv: false }]) {
      const auth = createSoftAuthenticator()
      const { options } = await mod.registrationOptions('u1', null)
      expect(await code(mod.registrationVerify('u1', { response: auth.register(options, { ...ok, ...bad }) }, null))).toBe('invalid')
    }
    expect(fake.passkey.rows).toHaveLength(0)
  })

  it('challenge inventat (neemis de server) → refuzat', async () => {
    const auth = createSoftAuthenticator()
    const response = auth.register({ challenge: Buffer.alloc(32, 7).toString('base64url'), user: { id: 'dTE' } }, ok)
    expect(await code(mod.registrationVerify('u1', { response }, null))).toBe('invalid')
  })

  it('același dispozitiv de două ori → „duplicate”', async () => {
    const { auth } = await registered()
    const { options } = await mod.registrationOptions('u1', null)
    expect(await code(mod.registrationVerify('u1', { response: auth.register(options, ok) }, null))).toBe('duplicate')
  })
})

describe('autentificare', () => {
  it('reușită: tichet de unică folosință → utilizatorul; contor și lastUsedAt actualizate', async () => {
    const { auth } = await registered()
    const { response, options } = await loginResponse(auth)
    expect(options.rpId).toBe(RP)
    expect(options.userVerification).toBe('required')
    const { ticket } = await mod.authenticationVerify({ response })
    expect(await mod.redeemLoginTicket(ticket)).toMatchObject({ id: 'u1', email: 'admin@exemplu.md' })
    expect(await mod.redeemLoginTicket(ticket)).toBeNull()
    expect(fake.passkey.rows[0].counter).toBe(BigInt(1))
    expect(fake.passkey.rows[0].lastUsedAt).toBeInstanceOf(Date)
  })

  it('replay: același răspuns trimis a doua oară → refuzat', async () => {
    const { auth } = await registered()
    const { response } = await loginResponse(auth)
    await mod.authenticationVerify({ response })
    expect(await code(mod.authenticationVerify({ response }))).toBe('invalid')
  })

  it('challenge expirat → „expired”', async () => {
    const { auth } = await registered()
    const { response } = await loginResponse(auth)
    vi.useFakeTimers({ now: Date.now() + 6 * 60_000 })
    expect(await code(mod.authenticationVerify({ response }))).toBe('expired')
  })

  it('challenge de înregistrare folosit la login → refuzat', async () => {
    const { auth } = await registered()
    const { options } = await mod.registrationOptions('u1', null)
    const response = auth.authenticate({ challenge: options.challenge }, ok)
    expect(await code(mod.authenticationVerify({ response }))).toBe('invalid')
  })

  it('origin greșit → refuzat', async () => {
    const { auth } = await registered()
    const { response } = await loginResponse(auth, { origin: 'https://parintelemarin.com.evil.example' })
    expect(await code(mod.authenticationVerify({ response }))).toBe('invalid')
  })

  it('rpID greșit → refuzat', async () => {
    const { auth } = await registered()
    const { response } = await loginResponse(auth, { rpID: 'biserica-sf-nicolae.org' })
    expect(await code(mod.authenticationVerify({ response }))).toBe('invalid')
  })

  it('fără user verification (fără Face ID) → refuzat', async () => {
    const { auth } = await registered()
    const { response } = await loginResponse(auth, { uv: false })
    expect(await code(mod.authenticationVerify({ response }))).toBe('invalid')
  })

  it('contor regresat (credential clonat) → refuzat', async () => {
    const { auth } = await registered()
    await mod.authenticationVerify({ response: (await loginResponse(auth, { counter: 5 })).response })
    expect(await code(mod.authenticationVerify({ response: (await loginResponse(auth, { counter: 3 })).response }))).toBe('invalid')
    expect(await code(mod.authenticationVerify({ response: (await loginResponse(auth, { counter: 5 })).response }))).toBe('invalid')
    expect(fake.passkey.rows[0].counter).toBe(BigInt(5))
  })

  it('credential revocat → „unknown”', async () => {
    const { auth, pk } = await registered()
    await mod.revokePasskey('u1', pk.id)
    const { response } = await loginResponse(auth)
    expect(await code(mod.authenticationVerify({ response }))).toBe('unknown')
  })

  it('credential necunoscut → „unknown”', async () => {
    const auth = createSoftAuthenticator()
    const { response } = await loginResponse(auth, { userHandle: 'dTE' })
    expect(await code(mod.authenticationVerify({ response }))).toBe('unknown')
  })

  it('utilizator inexistent (șters, passkey-urile cad în cascadă) → „unknown”; tichetul lui nu mai deschide sesiune', async () => {
    const { auth } = await registered()
    const { ticket } = await mod.authenticationVerify({ response: (await loginResponse(auth)).response })
    fake.deleteUser('u1')
    expect(await mod.redeemLoginTicket(ticket)).toBeNull()
    expect(await code(mod.authenticationVerify({ response: (await loginResponse(auth)).response }))).toBe('unknown')
  })

  it('userHandle al altui utilizator → „unknown”', async () => {
    const { auth } = await registered()
    const { response } = await loginResponse(auth, { userHandle: mod.userHandleOf('u2') })
    expect(await code(mod.authenticationVerify({ response }))).toBe('unknown')
  })

  it('telefon pierdut: tichetul poartă passkey-ul; după revocare sesiunea lui nu mai e validă', async () => {
    const { auth, pk } = await registered()
    const { ticket } = await mod.authenticationVerify({ response: (await loginResponse(auth)).response })
    const t2 = (await mod.authenticationVerify({ response: (await loginResponse(auth)).response })).ticket
    expect(await mod.redeemLoginTicket(ticket)).toMatchObject({ id: 'u1', passkeyId: pk.id })
    expect(await mod.isPasskeyActive(pk.id, 'u1')).toBe(true)
    expect(await mod.isPasskeyActive(pk.id, 'u2')).toBe(false)
    await mod.revokePasskey('u1', pk.id)
    expect(await mod.isPasskeyActive(pk.id, 'u1')).toBe(false)
    expect(await mod.redeemLoginTicket(t2)).toBeNull()
  })

  it('tichet: inventat, expirat sau folosit → null', async () => {
    expect(await mod.redeemLoginTicket('x'.repeat(43))).toBeNull()
    expect(await mod.redeemLoginTicket(undefined)).toBeNull()
    const { auth } = await registered()
    const { ticket } = await mod.authenticationVerify({ response: (await loginResponse(auth)).response })
    vi.useFakeTimers({ now: Date.now() + 61_000 })
    expect(await mod.redeemLoginTicket(ticket)).toBeNull()
  })

  it('corp invalid → refuzat, fără excepții neprevăzute', async () => {
    for (const body of [null, {}, { response: 'x' }, { response: { response: { clientDataJSON: '!!!' } } }]) {
      expect(await code(mod.authenticationVerify(body))).toBe('invalid')
    }
  })
})

describe('dispozitive de încredere', () => {
  it('redenumire: doar propriile passkey-uri; nume gol refuzat', async () => {
    const { pk } = await registered()
    expect(await mod.renamePasskey('u1', pk.id, 'Telefonul meu')).toMatchObject({ deviceLabel: 'Telefonul meu' })
    expect(await code(mod.renamePasskey('u2', pk.id, 'X'))).toBe('notfound')
    expect(await code(mod.renamePasskey('u1', pk.id, '   '))).toBe('bad-request')
  })

  it('revocare: nu se poate revoca ultima metodă (cont fără parolă); cu parolă, da', async () => {
    const { pk } = await registered()
    fake.user.rows.find(r => r.id === 'u1')!.password = null
    expect(await code(mod.revokePasskey('u1', pk.id))).toBe('last')
    fake.user.rows.find(r => r.id === 'u1')!.password = 'hash'
    expect(await code(mod.revokePasskey('u2', pk.id))).toBe('notfound')
    expect(await mod.revokePasskey('u1', pk.id)).toEqual({ id: pk.id })
    expect(fake.passkey.rows[0].revokedAt).toBeInstanceOf(Date)
    expect((await mod.listPasskeys('u1')).passkeys).toHaveLength(0)
  })

  it('fără parolă, dar cu alt passkey activ → revocarea e permisă', async () => {
    const a = await registered()
    await registered()
    fake.user.rows.find(r => r.id === 'u1')!.password = null
    expect(await code(mod.revokePasskey('u1', a.pk.id))).toBe('ok')
  })
})

// Autentificator WebAuthn software (ES256, atestare „none”) — DOAR pentru teste.
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto'

const b64u = (b: Uint8Array | Buffer) => Buffer.from(b).toString('base64url')
const sha = (b: Uint8Array | string) => createHash('sha256').update(b).digest()

function cborHead(major: number, n: number) {
  if (n < 24) return Buffer.from([(major << 5) | n])
  if (n < 256) return Buffer.from([(major << 5) | 24, n])
  return Buffer.from([(major << 5) | 25, n >> 8, n & 0xff])
}
const cborText = (s: string) => Buffer.concat([cborHead(3, Buffer.byteLength(s)), Buffer.from(s)])
const cborBytes = (b: Buffer) => Buffer.concat([cborHead(2, b.length), b])

export function createSoftAuthenticator() {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const jwk = publicKey.export({ format: 'jwk' }) as { x: string; y: string }
  const x = Buffer.from(jwk.x, 'base64url')
  const y = Buffer.from(jwk.y, 'base64url')
  // COSE EC2: {1: 2, 3: -7, -1: 1, -2: x, -3: y}
  const cose = Buffer.concat([Buffer.from([0xa5, 0x01, 0x02, 0x03, 0x26, 0x20, 0x01, 0x21]), cborBytes(x), Buffer.from([0x22]), cborBytes(y)])
  const credId = randomBytes(16)
  let counter = 0
  let userHandle: string | undefined

  const counterBytes = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b }

  return {
    id: b64u(credId),
    register(options: { challenge: string; user: { id: string } }, o: { origin: string; rpID: string; uv?: boolean }) {
      userHandle = options.user.id
      const clientDataJSON = Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge: options.challenge, origin: o.origin, crossOrigin: false }))
      const flags = 0x01 | (o.uv === false ? 0 : 0x04) | 0x40
      const authData = Buffer.concat([sha(o.rpID), Buffer.from([flags]), counterBytes(counter), Buffer.alloc(16), Buffer.from([0, credId.length]), credId, cose])
      const attestationObject = Buffer.concat([
        Buffer.from([0xa3]), cborText('fmt'), cborText('none'), cborText('attStmt'), Buffer.from([0xa0]), cborText('authData'), cborBytes(authData),
      ])
      return {
        id: b64u(credId), rawId: b64u(credId), type: 'public-key' as const, authenticatorAttachment: 'platform' as const,
        response: { clientDataJSON: b64u(clientDataJSON), attestationObject: b64u(attestationObject), transports: ['internal' as const] },
        clientExtensionResults: {},
      }
    },
    authenticate(options: { challenge: string }, o: { origin: string; rpID: string; uv?: boolean; counter?: number; userHandle?: string }) {
      counter = o.counter ?? counter + 1
      const clientDataJSON = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: options.challenge, origin: o.origin, crossOrigin: false }))
      const authenticatorData = Buffer.concat([sha(o.rpID), Buffer.from([0x01 | (o.uv === false ? 0 : 0x04)]), counterBytes(counter)])
      const signature = sign('sha256', Buffer.concat([authenticatorData, sha(clientDataJSON)]), privateKey)
      return {
        id: b64u(credId), rawId: b64u(credId), type: 'public-key' as const, authenticatorAttachment: 'platform' as const,
        response: { clientDataJSON: b64u(clientDataJSON), authenticatorData: b64u(authenticatorData), signature: b64u(signature), userHandle: o.userHandle ?? userHandle },
        clientExtensionResults: {},
      }
    },
  }
}

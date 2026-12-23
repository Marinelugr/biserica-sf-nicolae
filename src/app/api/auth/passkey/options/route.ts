import { NO_STORE, authenticationOptions, passkeyErrorResponse } from '@/lib/passkey/passkey.server'
import { limitLogin } from '@/lib/passkey/http.server'

export const dynamic = 'force-dynamic'

/** Public: opțiuni pentru login cu passkey (credential descoperibil, fără nume de utilizator). */
export async function POST(req: Request) {
  try {
    limitLogin('options', req.headers)
    return Response.json({ options: await authenticationOptions() }, { headers: NO_STORE })
  } catch (e) { return passkeyErrorResponse(e) }
}

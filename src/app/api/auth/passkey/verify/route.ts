import { NO_STORE, authenticationVerify, passkeyErrorResponse } from '@/lib/passkey/passkey.server'
import { limitLogin, readJson } from '@/lib/passkey/http.server'

export const dynamic = 'force-dynamic'

/** Public: verifică semnătura și întoarce un tichet de unică folosință pentru signIn('passkey'). */
export async function POST(req: Request) {
  try {
    limitLogin('verify', req.headers)
    return Response.json(await authenticationVerify(await readJson(req)), { headers: NO_STORE })
  } catch (e) { return passkeyErrorResponse(e) }
}

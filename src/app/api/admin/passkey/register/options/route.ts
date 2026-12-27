import { NO_STORE, passkeyErrorResponse, registrationOptions } from '@/lib/passkey/passkey.server'
import { readJson, requireRecentPassword } from '@/lib/passkey/http.server'

export const dynamic = 'force-dynamic'

/** Corp opțional: { password } — cerut doar dacă login-ul cu parola e mai vechi de 10 minute (sau a fost cu passkey). */
export async function POST(req: Request) {
  try {
    const body = req.headers.get('content-length') === '0' || !req.headers.get('content-type') ? null : await readJson(req)
    const userId = await requireRecentPassword((body as { password?: unknown } | null)?.password, req.headers)
    return Response.json(await registrationOptions(userId, req.headers.get('user-agent')), { headers: NO_STORE })
  } catch (e) { return passkeyErrorResponse(e) }
}

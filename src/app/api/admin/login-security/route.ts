import { securityOverview, unlock } from '@/lib/login/guard.server'
import { readJson, requireAdminUserId } from '@/lib/passkey/http.server'
import { NO_STORE, PasskeyError, passkeyErrorResponse } from '@/lib/passkey/passkey.server'
import { CSRF_MESSAGE, isSameOrigin } from '@/lib/sameOrigin'

export const dynamic = 'force-dynamic'

/** Ultimele parole greșite și blocările active. */
export async function GET() {
  try {
    await requireAdminUserId()
    return Response.json(await securityOverview(), { headers: NO_STORE })
  } catch (e) { return passkeyErrorResponse(e) }
}

/** Deblochează: { id } */
export async function POST(req: Request) {
  try {
    const userId = await requireAdminUserId()
    if (!isSameOrigin(req.headers)) throw new PasskeyError(403, 'bad-request', CSRF_MESSAGE)
    const id = ((await readJson(req)) as { id?: unknown } | null)?.id
    if (typeof id !== 'string' || !id) throw new PasskeyError(400, 'bad-request', 'Cerere invalidă.')
    const result = await unlock(id, userId)
    if (result === 'rate') throw new PasskeyError(429, 'rate', 'Prea multe deblocări. Așteaptă 15 minute.')
    if (result === 'gone') throw new PasskeyError(404, 'notfound', 'Blocarea nu mai există: s-a ridicat între timp.')
    return Response.json({ ok: true }, { headers: NO_STORE })
  } catch (e) { return passkeyErrorResponse(e) }
}

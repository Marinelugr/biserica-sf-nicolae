import { NO_STORE, passkeyErrorResponse, registrationOptions } from '@/lib/passkey/passkey.server'
import { requireAdminUserId } from '@/lib/passkey/http.server'

export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  try {
    const userId = await requireAdminUserId()
    return Response.json(await registrationOptions(userId, req.headers.get('user-agent')), { headers: NO_STORE })
  } catch (e) { return passkeyErrorResponse(e) }
}

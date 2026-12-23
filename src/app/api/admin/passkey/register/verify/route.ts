import { NO_STORE, passkeyErrorResponse, registrationVerify } from '@/lib/passkey/passkey.server'
import { readJson, requireAdminUserId } from '@/lib/passkey/http.server'

export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  try {
    const userId = await requireAdminUserId()
    const passkey = await registrationVerify(userId, await readJson(req), req.headers.get('user-agent'))
    return Response.json({ passkey }, { status: 201, headers: NO_STORE })
  } catch (e) { return passkeyErrorResponse(e) }
}

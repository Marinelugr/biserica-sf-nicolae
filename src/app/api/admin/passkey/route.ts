import { NO_STORE, listPasskeys, passkeyErrorResponse } from '@/lib/passkey/passkey.server'
import { requireAdminUserId } from '@/lib/passkey/http.server'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    return Response.json(await listPasskeys(await requireAdminUserId()), { headers: NO_STORE })
  } catch (e) { return passkeyErrorResponse(e) }
}

import { NO_STORE, passkeyErrorResponse, renamePasskey, revokePasskey } from '@/lib/passkey/passkey.server'
import { readJson, requireAdminUserId } from '@/lib/passkey/http.server'

export const dynamic = 'force-dynamic'

type Ctx = { params: Promise<{ id: string }> }

/** Redenumire: { label } */
export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const userId = await requireAdminUserId()
    const body = (await readJson(req)) as { label?: unknown } | null
    return Response.json(await renamePasskey(userId, (await params).id, body?.label), { headers: NO_STORE })
  } catch (e) { return passkeyErrorResponse(e) }
}

/** Revocare (rândul rămâne, cu revokedAt). */
export async function DELETE(_req: Request, { params }: Ctx) {
  try {
    const userId = await requireAdminUserId()
    return Response.json(await revokePasskey(userId, (await params).id), { headers: NO_STORE })
  } catch (e) { return passkeyErrorResponse(e) }
}

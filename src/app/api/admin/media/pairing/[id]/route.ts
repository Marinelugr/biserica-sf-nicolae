import { errorResponse, NO_STORE, revokePairing } from '@/lib/media/inbox.server'
import { requireAdminId } from '@/lib/media/adminAuth.server'

export const dynamic = 'force-dynamic'

/** Revocă sesiunea: tokenul nu mai acceptă încărcări. Fișierele deja primite rămân. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const userId = await requireAdminId()
    await revokePairing((await params).id, userId)
    return Response.json({ ok: true }, { headers: NO_STORE })
  } catch (err) {
    return errorResponse(err, 'media-pairing')
  }
}

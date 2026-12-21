import { dismissItem, errorResponse, NO_STORE } from '@/lib/media/inbox.server'
import { requireAdminId } from '@/lib/media/adminAuth.server'

export const dynamic = 'force-dynamic'

/** „Ignoră”: șterge fișierul nefolosit din inbox. */
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAdminId()
    await dismissItem((await params).id)
    return Response.json({ ok: true }, { headers: NO_STORE })
  } catch (err) {
    return errorResponse(err, 'media-inbox')
  }
}

import { errorResponse, listInbox, NO_STORE } from '@/lib/media/inbox.server'
import { requireAdminId } from '@/lib/media/adminAuth.server'

export const dynamic = 'force-dynamic'

/** „Încărcate de pe telefon”: fișierele încă nefolosite. */
export async function GET() {
  try {
    await requireAdminId()
    return Response.json({ items: await listInbox() }, { headers: NO_STORE })
  } catch (err) {
    return errorResponse(err, 'media-inbox')
  }
}

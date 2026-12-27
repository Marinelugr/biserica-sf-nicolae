import { errorResponse, NO_STORE, consumeItem } from '@/lib/media/inbox.server'
import { requireAdminId } from '@/lib/media/adminAuth.server'

export const dynamic = 'force-dynamic'

/** Mută fișierul în biblioteca normală și întoarce adresa finală, ca după un upload obișnuit. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAdminId(req)
    return Response.json(await consumeItem((await params).id), { headers: NO_STORE })
  } catch (err) {
    return errorResponse(err, 'media-use')
  }
}

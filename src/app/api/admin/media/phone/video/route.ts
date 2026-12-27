import { errorResponse } from '@/lib/media/inbox.server'
import { requireAdminId } from '@/lib/media/adminAuth.server'
import { handleVideo } from '@/lib/media/uploadHandlers.server'

export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  try {
    const userId = await requireAdminId(req)
    return await handleVideo(req, { pairingId: null, userId })
  } catch (err) {
    return errorResponse(err, 'media-admin-phone')
  }
}

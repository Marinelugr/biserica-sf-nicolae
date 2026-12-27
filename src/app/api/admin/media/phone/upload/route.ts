import { errorResponse } from '@/lib/media/inbox.server'
import { requireAdminId } from '@/lib/media/adminAuth.server'
import { handleImageUpload } from '@/lib/media/uploadHandlers.server'

export const dynamic = 'force-dynamic'

/** /admin/telefon: adminul logat pe telefon, fără împerechere. */
export async function POST(req: Request) {
  try {
    const userId = await requireAdminId(req)
    return await handleImageUpload(req, { pairingId: null, userId })
  } catch (err) {
    return errorResponse(err, 'media-admin-phone')
  }
}

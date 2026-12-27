import { errorResponse, limitIp, resolveToken } from '@/lib/media/inbox.server'
import { clientIp } from '@/lib/media/rateLimit'
import { parseCollection } from '@/lib/sign/collections'
import { handleImageUpload } from '@/lib/media/uploadHandlers.server'

export const dynamic = 'force-dynamic'

// Public, fără login, dar DOAR cu token valid: permite exclusiv adăugarea unei poze în inbox.
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const ip = clientIp(req.headers)
    limitIp(ip)
    const pairing = await resolveToken((await params).token, ip)
    return await handleImageUpload(req, { pairingId: pairing.id, userId: null, collection: parseCollection(pairing.collection) })
  } catch (err) {
    return errorResponse(err, 'media-phone-upload')
  }
}

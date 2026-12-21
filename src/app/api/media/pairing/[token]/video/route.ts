import { errorResponse, limitIp, resolveToken } from '@/lib/media/inbox.server'
import { clientIp } from '@/lib/media/rateLimit'
import { handleVideo } from '@/lib/media/uploadHandlers.server'

export const dynamic = 'force-dynamic'

// Video: telefonul primește un URL semnat și trimite fișierul direct în Supabase (nu prin Node).
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const ip = clientIp(req.headers)
    limitIp(ip)
    const pairing = await resolveToken((await params).token, ip)
    return await handleVideo(req, { pairingId: pairing.id, userId: null })
  } catch (err) {
    return errorResponse(err, 'media-phone-video')
  }
}

import { NextRequest } from 'next/server'
import { errorResponse, NO_STORE, pairingItems } from '@/lib/media/inbox.server'
import { requireAdminId } from '@/lib/media/adminAuth.server'

export const dynamic = 'force-dynamic'

// Interogat la 2 s de panoul „De pe telefon” (fără SSE/WebSocket: nu sunt garantate pe Passenger).
// ?renew=1 prelungește sesiunea cât timp panoul e deschis.
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const userId = await requireAdminId()
    const data = await pairingItems((await params).id, userId, req.nextUrl.searchParams.get('renew') === '1')
    return Response.json(data, { headers: NO_STORE })
  } catch (err) {
    return errorResponse(err, 'media-pairing-items')
  }
}

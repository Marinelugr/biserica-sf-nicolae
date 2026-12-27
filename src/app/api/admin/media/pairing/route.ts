import { NextRequest } from 'next/server'
import { createPairing, errorResponse, NO_STORE } from '@/lib/media/inbox.server'
import { requireAdminId, requestOrigin } from '@/lib/media/adminAuth.server'
import { parseCollection } from '@/lib/sign/collections'
import { SITE_URL } from '@/lib/site'

export const dynamic = 'force-dynamic'

// Creează o sesiune de împerechere; URL-ul cu tokenul se întoarce o singură dată, doar adminului.
export async function POST(req: NextRequest) {
  try {
    const userId = await requireAdminId()
    const pairing = await createPairing(userId, requestOrigin(req.headers, SITE_URL), parseCollection(req.nextUrl.searchParams.get('collection')))
    return Response.json(pairing, { status: 201, headers: NO_STORE })
  } catch (err) {
    return errorResponse(err, 'media-pairing')
  }
}

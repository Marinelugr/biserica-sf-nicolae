import { timingSafeEqual } from 'node:crypto'
import { cleanup, errorResponse, NO_STORE } from '@/lib/media/inbox.server'

export const dynamic = 'force-dynamic'

function authorized(header: string | null): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret || !header) return false
  const a = Buffer.from(header)
  const b = Buffer.from(`Bearer ${secret}`)
  return a.length === b.length && timingSafeEqual(a, b)
}

// Rulat din cron-ul cPanel prin ~/bin/parohie-cron.sh (același CRON_SECRET ca celelalte cron-uri).
export async function GET(req: Request) {
  if (!authorized(req.headers.get('authorization'))) return Response.json({ error: 'Neautorizat' }, { status: 401, headers: NO_STORE })
  try {
    return Response.json({ success: true, ...(await cleanup()) }, { headers: NO_STORE })
  } catch (err) {
    return errorResponse(err, 'media-cleanup')
  }
}

import { NO_STORE } from '@/lib/mobile/http.server'
import { cronAuthorized, socialError } from '@/lib/social-calendar/http.server'
import { runScheduled } from '@/lib/social-calendar/run.server'

export const dynamic = 'force-dynamic'

// Cron cPanel la 10 minute, 01:00–03:59 UTC, prin ~/bin/parohie-cron.sh. Postează doar la 04:xx, ora Chișinăului.
export async function GET(req: Request) {
  if (!cronAuthorized(req.headers.get('authorization'))) return Response.json({ error: 'Neautorizat' }, { status: 401, headers: NO_STORE })
  try {
    const { window, results } = await runScheduled()
    // În jurnalul cron-ului contează doar success: o postare eșuată trebuie să se vadă și acolo.
    const success = results.every(r => !['failed', 'uncertain', 'not-configured', 'max-attempts'].includes(r.status))
    return Response.json({ success, window, results }, { headers: NO_STORE })
  } catch (e) {
    return socialError(e, 'cron')
  }
}

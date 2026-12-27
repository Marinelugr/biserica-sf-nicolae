import { ContentError } from '@/lib/content/errors'
import { NO_STORE, readJson, requireAdminUser } from '@/lib/mobile/http.server'
import { getDestination, isDestination } from '@/lib/social-calendar/destinations.server'
import { requireSameOrigin, socialError } from '@/lib/social-calendar/http.server'
import { adminState, postNow, resolveUncertain, setEnabled } from '@/lib/social-calendar/run.server'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    await requireAdminUser()
    return Response.json(await adminState(), { headers: NO_STORE })
  } catch (e) { return socialError(e, 'admin GET') }
}

export async function POST(req: Request) {
  try {
    await requireAdminUser()
    requireSameOrigin(req)
    const body = (await readJson(req, 4096)) as Record<string, unknown> | null
    const dest = body?.destination
    if (!body || !isDestination(dest)) throw new ContentError(400, 'Destinație necunoscută.')
    switch (body.action) {
      case 'toggle':
        if (typeof body.enabled !== 'boolean') throw new ContentError(400, 'Cerere invalidă.')
        await setEnabled(dest, body.enabled, body.confirmed === true)
        return Response.json({ ok: true }, { headers: NO_STORE })
      case 'check': {
        const problems = getDestination(dest).problems()
        const r = problems.length ? { ok: false as const, error: `${problems.join('; ')}.` } : await getDestination(dest).check()
        return Response.json(r, { headers: NO_STORE })
      }
      case 'post':
        if (body.confirmed !== true) throw new ContentError(400, 'Postarea trebuie confirmată.')
        return Response.json(await postNow(dest), { headers: NO_STORE })
      case 'resolve':
        if (typeof body.posted !== 'boolean' || typeof body.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.day)) throw new ContentError(400, 'Cerere invalidă.')
        await resolveUncertain(dest, body.day, body.posted)
        return Response.json({ ok: true }, { headers: NO_STORE })
      default:
        throw new ContentError(400, 'Acțiune necunoscută.')
    }
  } catch (e) { return socialError(e, 'admin POST') }
}

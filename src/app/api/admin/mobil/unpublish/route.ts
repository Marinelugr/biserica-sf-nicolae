import { ContentError } from '@/lib/content/errors'
import { NO_STORE, errorJson, readJson, requireMobileUser } from '@/lib/mobile/http.server'
import { unpublishPost } from '@/lib/mobile/posts.server'

export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  try {
    await requireMobileUser(req)
    const body = (await readJson(req)) as { kind?: unknown; id?: unknown } | null
    if (typeof body?.kind !== 'string' || typeof body.id !== 'string') throw new ContentError(400, 'Cerere invalidă.')
    await unpublishPost(body.kind, body.id)
    return Response.json({ ok: true }, { headers: NO_STORE })
  } catch (e) { return errorJson(e, 'unpublish') }
}

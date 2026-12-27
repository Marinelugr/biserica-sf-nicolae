import { ContentError } from '@/lib/content/errors'
import { NO_STORE, errorJson, limitDeletes, readJson, requireMobileUser } from '@/lib/mobile/http.server'
import { deletePost } from '@/lib/mobile/posts.server'

export const dynamic = 'force-dynamic'

/** Șterge definitiv o postare din „Ultimele postări”. Confirmarea se cere în aplicație. */
export async function POST(req: Request) {
  try {
    const userId = await requireMobileUser(req)
    const body = (await readJson(req)) as { kind?: unknown; id?: unknown } | null
    if (typeof body?.kind !== 'string' || typeof body.id !== 'string') throw new ContentError(400, 'Cerere invalidă.')
    limitDeletes(userId)
    await deletePost(body.kind, body.id)
    return Response.json({ ok: true }, { headers: NO_STORE })
  } catch (e) { return errorJson(e, 'delete') }
}

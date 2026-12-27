import { randomBytes } from 'node:crypto'
import { ContentError } from '@/lib/content/errors'
import { NO_STORE, errorJson, readJson, requireMobileUser } from '@/lib/mobile/http.server'
import { draftFromPost } from '@/lib/mobile/posts.server'
import { saveDraft } from '@/lib/mobile/drafts.server'

export const dynamic = 'force-dynamic'

/** „Editare rapidă”: face o ciornă din postarea existentă și o întoarce. */
export async function POST(req: Request) {
  try {
    const userId = await requireMobileUser(req)
    const body = (await readJson(req)) as { kind?: unknown; id?: unknown } | null
    if (typeof body?.kind !== 'string' || typeof body.id !== 'string') throw new ContentError(400, 'Cerere invalidă.')
    const draft = await draftFromPost(body.kind, body.id, `e${randomBytes(12).toString('base64url')}`)
    await saveDraft(userId, draft.clientId, draft)
    return Response.json(draft, { headers: NO_STORE })
  } catch (e) { return errorJson(e, 'edit') }
}

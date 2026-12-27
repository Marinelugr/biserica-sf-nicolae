import { ContentError } from '@/lib/content/errors'
import { NO_STORE, errorJson, readJson, requireMobileUser } from '@/lib/mobile/http.server'
import { publishDraft, type PublishAction } from '@/lib/mobile/publish.server'

export const dynamic = 'force-dynamic'

/** { action: publish|schedule|draft, draft: {clientId, type, title, payload, rev, targetId} } */
export async function POST(req: Request) {
  try {
    const userId = await requireMobileUser(req)
    const body = (await readJson(req)) as { action?: unknown; draft?: { clientId?: unknown } } | null
    const clientId = typeof body?.draft?.clientId === 'string' ? body.draft.clientId : ''
    if (!clientId) throw new ContentError(400, 'Cerere invalidă.')
    return Response.json(await publishDraft(userId, clientId, body!.draft, body!.action as PublishAction), { headers: NO_STORE })
  } catch (e) { return errorJson(e, 'publish') }
}

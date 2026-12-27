import { ContentError } from '@/lib/content/errors'
import { NO_STORE, errorJson, readJson, requireMobileUser } from '@/lib/mobile/http.server'
import { deleteDraft, getDraft, saveDraft } from '@/lib/mobile/drafts.server'

export const dynamic = 'force-dynamic'
type Ctx = { params: Promise<{ clientId: string }> }

export async function GET(req: Request, { params }: Ctx) {
  try {
    const userId = await requireMobileUser(req)
    const draft = await getDraft(userId, (await params).clientId)
    if (!draft) throw new ContentError(404, 'Ciorna nu a fost găsită.')
    return Response.json(draft, { headers: NO_STORE })
  } catch (e) { return errorJson(e, 'draft-get') }
}

/** Autosalvare: se păstrează doar dacă `rev` e mai mare decât cel de pe server. */
export async function PUT(req: Request, { params }: Ctx) {
  try {
    const userId = await requireMobileUser(req)
    return Response.json(await saveDraft(userId, (await params).clientId, await readJson(req)), { headers: NO_STORE })
  } catch (e) { return errorJson(e, 'draft-put') }
}

export async function DELETE(req: Request, { params }: Ctx) {
  try {
    const userId = await requireMobileUser(req)
    await deleteDraft(userId, (await params).clientId)
    return Response.json({ ok: true }, { headers: NO_STORE })
  } catch (e) { return errorJson(e, 'draft-delete') }
}

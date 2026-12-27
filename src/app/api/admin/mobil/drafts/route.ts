import { NO_STORE, errorJson, requireMobileUser } from '@/lib/mobile/http.server'
import { listDrafts } from '@/lib/mobile/drafts.server'

export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  try {
    const userId = await requireMobileUser(req)
    return Response.json({ drafts: await listDrafts(userId) }, { headers: NO_STORE })
  } catch (e) { return errorJson(e, 'drafts') }
}

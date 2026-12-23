import { NO_STORE, errorJson, requireAdminUser } from '@/lib/mobile/http.server'
import { listDrafts } from '@/lib/mobile/drafts.server'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    const userId = await requireAdminUser()
    return Response.json({ drafts: await listDrafts(userId) }, { headers: NO_STORE })
  } catch (e) { return errorJson(e, 'drafts') }
}

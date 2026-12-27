import { NO_STORE, errorJson, requireMobileUser } from '@/lib/mobile/http.server'
import { storageUsage } from '@/lib/mobile/storageUsage.server'

export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
  try {
    await requireMobileUser(req)
    return Response.json({ usage: await storageUsage() }, { headers: NO_STORE })
  } catch (e) { return errorJson(e, 'storage') }
}

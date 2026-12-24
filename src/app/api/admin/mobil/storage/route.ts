import { NO_STORE, errorJson, requireAdminUser } from '@/lib/mobile/http.server'
import { storageUsage } from '@/lib/mobile/storageUsage.server'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    await requireAdminUser()
    return Response.json({ usage: await storageUsage() }, { headers: NO_STORE })
  } catch (e) { return errorJson(e, 'storage') }
}

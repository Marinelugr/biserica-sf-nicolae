import { errorResponse, MediaError, NO_STORE } from '@/lib/media/inbox.server'
import { requireAdminId } from '@/lib/media/adminAuth.server'
import { storageUsage } from '@/lib/mobile/storageUsage.server'
import { originalsUsage } from '@/lib/sign/assets.server'
import { readSignSettings, writeSignSettings } from '@/lib/sign/settings.server'

export const dynamic = 'force-dynamic'

export async function GET() {
  try {
    await requireAdminId()
    const [settings, originals, storage] = await Promise.all([readSignSettings(), originalsUsage(), storageUsage()])
    return Response.json({ settings, originals, storage }, { headers: NO_STORE })
  } catch (err) {
    return errorResponse(err, 'sign-settings')
  }
}

export async function PUT(req: Request) {
  try {
    await requireAdminId()
    const body = await req.json().catch(() => null)
    if (!body || typeof body !== 'object') throw new MediaError(400, 'Cerere invalidă.', 'bad')
    return Response.json({ settings: await writeSignSettings(body) }, { headers: NO_STORE })
  } catch (err) {
    return errorResponse(err, 'sign-settings')
  }
}

import { NO_STORE, errorJson, readJson, requireMobileUser } from '@/lib/mobile/http.server'
import { rotatePhoto } from '@/lib/mobile/rotate.server'
import { StorageNotConfigured } from '@/lib/media/storage.server'
import { ContentError } from '@/lib/content/errors'

export const dynamic = 'force-dynamic'

export async function POST(req: Request) {
  try {
    await requireMobileUser(req)
    const body = (await readJson(req)) as { url?: unknown; degrees?: unknown } | null
    return Response.json(await rotatePhoto(body?.url, body?.degrees), { headers: NO_STORE })
  } catch (e) {
    return errorJson(e instanceof StorageNotConfigured ? new ContentError(503, e.message) : e, 'rotate')
  }
}

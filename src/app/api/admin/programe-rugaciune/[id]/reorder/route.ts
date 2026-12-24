import { requireAdminUser, readJson } from '@/lib/mobile/http.server'
import { ContentError } from '@/lib/content/errors'
import { adminError, ok, reorderItems } from '@/lib/prayer/admin.server'
import { isId, parseIdList } from '@/lib/prayer/validate'

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireAdminUser()
    const { id } = await ctx.params
    if (!isId(id)) throw new ContentError(404, 'Programul nu există.')
    return ok(await reorderItems(id, parseIdList(await readJson(req, 64 * 1024))))
  } catch (e) { return adminError(e, 'reorder') }
}

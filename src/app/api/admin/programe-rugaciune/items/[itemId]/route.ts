import { requireAdminUser, readJson } from '@/lib/mobile/http.server'
import { ContentError } from '@/lib/content/errors'
import { adminError, deleteItem, ok, updateItem } from '@/lib/prayer/admin.server'
import { isId, parseItem } from '@/lib/prayer/validate'

type Ctx = { params: Promise<{ itemId: string }> }
async function idOf(ctx: Ctx) {
  const { itemId } = await ctx.params
  if (!isId(itemId)) throw new ContentError(404, 'Elementul nu există.')
  return itemId
}

export async function PATCH(req: Request, ctx: Ctx) {
  try {
    await requireAdminUser()
    return ok(await updateItem(await idOf(ctx), parseItem(await readJson(req, 64 * 1024), true)))
  } catch (e) { return adminError(e, 'update-item') }
}

export async function DELETE(_req: Request, ctx: Ctx) {
  try {
    await requireAdminUser()
    return ok(await deleteItem(await idOf(ctx)))
  } catch (e) { return adminError(e, 'delete-item') }
}

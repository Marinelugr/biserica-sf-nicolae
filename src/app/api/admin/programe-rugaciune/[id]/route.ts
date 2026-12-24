import { requireAdminUser, readJson } from '@/lib/mobile/http.server'
import { ContentError } from '@/lib/content/errors'
import { adminError, deleteProgram, getForAdmin, ok, updateProgram } from '@/lib/prayer/admin.server'
import { isId, parseProgram } from '@/lib/prayer/validate'

type Ctx = { params: Promise<{ id: string }> }
async function idOf(ctx: Ctx) {
  const { id } = await ctx.params
  if (!isId(id)) throw new ContentError(404, 'Programul nu există.')
  return id
}

export async function GET(_req: Request, ctx: Ctx) {
  try {
    await requireAdminUser()
    return ok(await getForAdmin(await idOf(ctx)))
  } catch (e) { return adminError(e, 'get') }
}

export async function PATCH(req: Request, ctx: Ctx) {
  try {
    await requireAdminUser()
    return ok(await updateProgram(await idOf(ctx), parseProgram(await readJson(req, 64 * 1024), true)))
  } catch (e) { return adminError(e, 'update') }
}

export async function DELETE(_req: Request, ctx: Ctx) {
  try {
    await requireAdminUser()
    await deleteProgram(await idOf(ctx))
    return ok({ ok: true })
  } catch (e) { return adminError(e, 'delete') }
}

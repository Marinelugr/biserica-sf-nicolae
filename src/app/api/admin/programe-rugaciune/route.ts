import { requireAdminUser, readJson } from '@/lib/mobile/http.server'
import { adminError, createProgram, listForAdmin, ok } from '@/lib/prayer/admin.server'
import { parseProgram } from '@/lib/prayer/validate'

export async function GET() {
  try {
    await requireAdminUser()
    return ok(await listForAdmin())
  } catch (e) { return adminError(e, 'list') }
}

export async function POST(req: Request) {
  try {
    await requireAdminUser()
    return ok(await createProgram(parseProgram(await readJson(req, 64 * 1024), false)), 201)
  } catch (e) { return adminError(e, 'create') }
}

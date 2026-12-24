import { requireAdminUser } from '@/lib/mobile/http.server'
import { adminError, ok, searchBooks } from '@/lib/prayer/admin.server'
import { isKind } from '@/lib/prayer/meta'

export async function GET(req: Request) {
  try {
    await requireAdminUser()
    const u = new URL(req.url)
    const q = (u.searchParams.get('q') ?? '').slice(0, 100)
    const kind = u.searchParams.get('kind')
    const label = (u.searchParams.get('label') ?? '').slice(0, 300)
    return ok({ books: await searchBooks(q, isKind(kind) ? kind : undefined, label || undefined) })
  } catch (e) { return adminError(e, 'books') }
}

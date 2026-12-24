import { NO_STORE, errorJson, requireAdminUser } from '@/lib/mobile/http.server'
import { recentPosts } from '@/lib/mobile/posts.server'

export const dynamic = 'force-dynamic'

/** Ultimele 10 postări (știri/articole, rugăciuni/acatiste, anunțuri), cu stare. */
export async function GET() {
  try {
    await requireAdminUser()
    return Response.json({ posts: await recentPosts(10) }, { headers: NO_STORE })
  } catch (e) { return errorJson(e, 'posts') }
}

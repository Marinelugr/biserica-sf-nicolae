import { NO_STORE, errorJson, requireMobileUser } from '@/lib/mobile/http.server'
import { recentPosts } from '@/lib/mobile/posts.server'

export const dynamic = 'force-dynamic'

/** Ultimele 10 postări (știri/articole, rugăciuni/acatiste, anunțuri), cu stare. */
export async function GET(req: Request) {
  try {
    await requireMobileUser(req)
    return Response.json({ posts: await recentPosts(10) }, { headers: NO_STORE })
  } catch (e) { return errorJson(e, 'posts') }
}

import { auth } from '@/auth'
import { prisma } from '@/lib/prisma'
import { ContentError } from '@/lib/content/errors'

export const NO_STORE = { 'Cache-Control': 'no-store, private' }

/** Utilizatorul din sesiunea de admin (parolă sau passkey); altfel 401. */
export async function requireAdminUser(): Promise<string> {
  const session = await auth()
  let id = session?.user?.id
  if (!id && session?.user?.email) id = (await prisma.user.findUnique({ where: { email: session.user.email }, select: { id: true } }))?.id
  if (!session || !id) throw new ContentError(401, 'Sesiunea a expirat. Intră din nou (Face ID sau parolă).')
  return id
}

export async function readJson(req: Request, maxBytes = 512 * 1024): Promise<unknown> {
  const len = Number(req.headers.get('content-length') || 0)
  if (len > maxBytes) throw new ContentError(413, 'Ciorna e prea mare.')
  try { return await req.json() } catch { throw new ContentError(400, 'Cerere invalidă.') }
}

export function errorJson(e: unknown, where: string): Response {
  if (e instanceof ContentError) return Response.json({ error: e.message }, { status: e.status, headers: NO_STORE })
  console.error(`[mobil] ${where}:`, e instanceof Error ? e.name : typeof e)
  return Response.json({ error: 'Eroare la server. Ciorna e păstrată; încearcă din nou.' }, { status: 500, headers: NO_STORE })
}

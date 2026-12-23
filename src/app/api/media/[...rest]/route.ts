import { NO_STORE } from '@/lib/media/inbox.server'

// Orice altă cale sub /api/media (ex. fără token: /api/media/pairing//upload) → 404 JSON.
// Fără ea, un POST multipart spre o cale necunoscută ajunge la Next ca „Server Action” și dă 500.
export const dynamic = 'force-dynamic'

const notFound = () => Response.json({ error: 'Adresă necunoscută. Scanează din nou codul QR de pe calculator.' }, { status: 404, headers: NO_STORE })

export const GET = notFound
export const POST = notFound
export const PUT = notFound
export const DELETE = notFound
export const PATCH = notFound

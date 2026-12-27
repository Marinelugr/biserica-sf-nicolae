import { completeVideo, ingestImage, MediaError, NO_STORE, startVideo, type Uploader } from './inbox.server'
import { IMAGE_MAX_BYTES } from './limits'
import { takenAtHint } from '@/lib/sign/hints'

const MULTIPART_OVERHEAD = 64 * 1024

/** POST multipart cu câmpul `file` (o poză). */
export async function handleImageUpload(req: Request, u: Uploader): Promise<Response> {
  const declared = Number(req.headers.get('content-length'))
  if (Number.isFinite(declared) && declared > IMAGE_MAX_BYTES + MULTIPART_OVERHEAD) {
    throw new MediaError(413, 'Poza depășește 25 MB.', 'size')
  }
  let form: FormData
  try {
    form = await req.formData()
  } catch {
    throw new MediaError(400, 'Încărcare întreruptă sau coruptă. Încearcă din nou.', 'bad')
  }
  const file = form.get('file')
  if (!(file instanceof File)) throw new MediaError(400, 'Niciun fișier trimis.', 'bad')
  return Response.json(await ingestImage(u, file, takenAtHint(form)), { status: 201, headers: NO_STORE })
}

/** POST JSON: {action:'start', size, type, name} → URL semnat; {action:'complete', itemId} → verificare. */
export async function handleVideo(req: Request, u: Uploader): Promise<Response> {
  let body: Record<string, unknown>
  try {
    body = await req.json()
  } catch {
    throw new MediaError(400, 'Cerere invalidă.', 'bad')
  }
  if (body?.action === 'start') return Response.json(await startVideo(u, body), { status: 201, headers: NO_STORE })
  if (body?.action === 'complete') return Response.json(await completeVideo(u, body.itemId), { headers: NO_STORE })
  throw new MediaError(400, 'Cerere invalidă.', 'bad')
}

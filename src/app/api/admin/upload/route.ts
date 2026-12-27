import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/auth'
import { IMAGE_MAX_BYTES } from '@/lib/media/limits'
import { sniffMedia, SNIFF_BYTES } from '@/lib/media/sniff'
import { ingestPhoto } from '@/lib/sign/assets.server'
import { parseCollection } from '@/lib/sign/collections'
import { takenAtHint } from '@/lib/sign/hints'

const MAX_SIZE_MB = IMAGE_MAX_BYTES / (1024 * 1024)

const ALLOWED_TYPES = [
  'image/jpeg', 'image/jpg', 'image/png', 'image/webp',
  'image/gif', 'image/svg+xml', 'image/avif',
  'image/heic', 'image/heif',
]

async function handleUpload(req: NextRequest) {
  const session = await auth()
  if (!session) return NextResponse.json({ error: 'Neautorizat' }, { status: 401 })

  const supabaseUrl = process.env.SUPABASE_URL
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!supabaseUrl || !serviceKey || serviceKey.startsWith('ADAUGA_')) {
    return NextResponse.json({ error: 'SUPABASE_SERVICE_ROLE_KEY nu este configurat în .env' }, { status: 500 })
  }

  let formData: FormData
  try {
    formData = await req.formData()
  } catch {
    return NextResponse.json({ error: 'Încărcare întreruptă sau coruptă. Încearcă din nou.' }, { status: 400 })
  }
  const file = formData.get('file') as File | null
  if (!file) return NextResponse.json({ error: 'Niciun fișier trimis' }, { status: 400 })

  if (file.size > MAX_SIZE_MB * 1024 * 1024) {
    return NextResponse.json({ error: `Fișierul depășește ${MAX_SIZE_MB}MB` }, { status: 400 })
  }

  if (!ALLOWED_TYPES.includes(file.type)) {
    return NextResponse.json({ error: 'Tip fișier neacceptat. Folosiți JPG, PNG, WebP, HEIC, AVIF sau GIF.' }, { status: 400 })
  }

  const safeName = file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60)
  const inputBuffer = Buffer.from(await file.arrayBuffer())
  // tipul real, după octeți: telefoanele trimit și HEIC cu extensia .jpg
  const mime = sniffMedia(inputBuffer.subarray(0, SNIFF_BYTES))?.mime ?? file.type
  const isHeic = mime === 'image/heic' || mime === 'image/heif'
  const asset = await ingestPhoto({
    data: inputBuffer, mime, target: 'library', name: safeName,
    collection: parseCollection(formData.get('collection')), noSign: formData.get('noSign') === 'true', takenAt: takenAtHint(formData),
  })
  if (!asset) {
    return NextResponse.json({
      error: isHeic
        ? 'Formatul HEIC nu poate fi procesat pe server. Exportă poza ca JPG și încearcă din nou.'
        : 'Fișierul nu pare o poză validă.',
    }, { status: 415 })
  }
  return NextResponse.json({ url: asset.publicUrl, thumbnailUrl: asset.thumbUrl, width: asset.width, height: asset.height, signed: asset.signed })
}

// Orice excepție neprevăzută devine JSON (altfel clientul primește o pagină HTML de eroare).
export async function POST(req: NextRequest) {
  try {
    return await handleUpload(req)
  } catch (err) {
    console.error('[upload]', err)
    return NextResponse.json({ error: 'Eroare la salvarea pozei pe server. Încearcă din nou.' }, { status: 500 })
  }
}

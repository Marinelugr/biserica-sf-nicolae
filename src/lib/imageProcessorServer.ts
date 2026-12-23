import sharp from 'sharp'

// Găzduire partajată (TopHost, limită LVE): fără cache intern libvips și un
// singur fir de lucru per imagine, ca un proces să nu umfle memoria.
sharp.cache(false)
sharp.concurrency(1)

// Server-side (Node/sharp) counterpart to imageOptimizer.ts (browser/Canvas).
// Runs on every upload through /api/admin/upload — the single funnel used by
// MediaPicker (all admin forms) and the retroactive recompress script — so
// it's the one place that guarantees a compressed, correctly-oriented result
// regardless of what the client sent (already-optimized WebP, a raw phone
// photo, or a file fetched directly by the retro script).
export const MAX_DIMENSION = 2000
const WEBP_QUALITY = 80

// Vector/animated formats: resizing+recompressing them the same way as
// photos either breaks them (GIF animation collapses to one frame under
// sharp unless explicitly kept animated) or makes no sense (SVG is already
// tiny and resolution-independent). Store as-is.
const SKIP_TYPES = new Set(['image/svg+xml', 'image/gif'])

const EXT_BY_CONTENT_TYPE: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'image/avif': 'avif',
  'image/heic': 'heic',
  'image/heif': 'heif',
}

export function extFromContentType(contentType: string): string {
  return EXT_BY_CONTENT_TYPE[contentType] || 'jpg'
}

export interface ProcessedImage {
  buffer: Buffer
  contentType: string
  ext: string
  originalSize: number
  finalSize: number
  wasOptimized: boolean
  // true = sharp nu a putut decoda fișierul (ex. HEIC/HEVC, nesuportat de binarele
  // precompilate; sau un fișier care nu e poză). Ruta de upload îl refuză.
  failed?: boolean
}

export async function processImageBuffer(input: Buffer, contentType: string): Promise<ProcessedImage> {
  const originalSize = input.length

  if (SKIP_TYPES.has(contentType)) {
    return { buffer: input, contentType, ext: extFromContentType(contentType), originalSize, finalSize: originalSize, wasOptimized: false }
  }

  try {
    const optimized = await sharp(input, { failOn: 'none' })
      .rotate() // aplică orientarea EXIF (poze verticale de telefon) apoi o "coace" în pixeli
      .resize({ width: MAX_DIMENSION, height: MAX_DIMENSION, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: WEBP_QUALITY })
      .toBuffer()

    if (optimized.length >= originalSize) {
      // deja mai mic/egal (ex. rulare a doua oară pe un fișier deja optimizat) — păstrăm originalul
      return { buffer: input, contentType, ext: extFromContentType(contentType), originalSize, finalSize: originalSize, wasOptimized: false }
    }

    return { buffer: optimized, contentType: 'image/webp', ext: 'webp', originalSize, finalSize: optimized.length, wasOptimized: true }
  } catch {
    // nedecodabil (HEIC: „Support for this compression format has not been built in”) — nu mai
    // păstrăm originalul: un .heic salvat nu se poate afișa în Chrome, nici în admin, nici pe site
    return { buffer: input, contentType, ext: extFromContentType(contentType), originalSize, finalSize: originalSize, wasOptimized: false, failed: true }
  }
}

// ─── Pozele de pe telefon (docs/media-telefon.md) ───────────────────────────
// Același pipeline (processImageBuffer), plus două garanții: fără metadate (GPS) chiar dacă
// originalul a fost păstrat pentru că era deja mic, și o miniatură de 480 px pentru previzualizare.

const THUMB_DIMENSION = 480
const REENCODE: Record<string, 'jpeg' | 'png' | 'webp'> = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' }

export interface PhoneImage {
  buffer: Buffer
  contentType: string
  ext: string
  width: number | null
  height: number | null
  thumb: Buffer | null
}

export async function processPhoneImage(input: Buffer, contentType: string): Promise<PhoneImage | null> {
  const processed = await processImageBuffer(input, contentType)
  if (processed.failed) return null
  let buffer = processed.buffer
  if (!processed.wasOptimized && REENCODE[processed.contentType]) {
    // originalul a rămas (deja optimizat în browser): îl rescriem fără EXIF/XMP/GPS, cu orientarea aplicată
    buffer = await sharp(buffer, { failOn: 'none' }).rotate().toFormat(REENCODE[processed.contentType]).toBuffer()
  }
  const meta = await sharp(buffer, { failOn: 'none', animated: processed.contentType === 'image/gif' }).metadata().catch(() => null)
  const thumb = await sharp(buffer, { failOn: 'none' })
    .rotate()
    .resize({ width: THUMB_DIMENSION, height: THUMB_DIMENSION, fit: 'inside', withoutEnlargement: true })
    .webp({ quality: 78 })
    .toBuffer()
    .catch(() => null)
  return {
    buffer,
    contentType: processed.contentType,
    ext: processed.ext,
    width: meta?.width ?? null,
    height: meta?.pageHeight ?? meta?.height ?? null,
    thumb,
  }
}

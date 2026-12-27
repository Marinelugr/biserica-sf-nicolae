import sharp from 'sharp'
import { applySign, type RawImage } from './sign/render.server' // relativ: folosit și de prisma/recompress-storage.ts (ts-node, fără alias „@/”)

// Găzduire partajată (TopHost, limită LVE): fără cache intern libvips și un
// singur fir de lucru per imagine, ca un proces să nu umfle memoria.
sharp.cache(false)
sharp.concurrency(1)

// SINGURUL loc în care se procesează pozele: admin, telefon (QR, /admin/telefon, /admin/mobil), rotire,
// „Fără semn” și imaginile pentru carduri / Open Graph. Pași: orientare EXIF → redimensionare → rotire → semn → codare.
// Metadatele (EXIF, GPS) nu ajung niciodată în rezultat: sharp le scoate dacă nu i se cere altfel.
export const MAX_DIMENSION = 2000
const WEBP_QUALITY = 80

const THUMB_DIMENSION = 480
const THUMB_QUALITY = 78
const JPEG = { quality: 86, progressive: true, mozjpeg: true } as const
/** Peste atât (ex. „bombe” de decompresie), poza e refuzată. 50 MP de telefon și panoramele mari încap. */
const MAX_INPUT_PIXELS = 120_000_000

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

// O singură poză în lucru per proces: memoria rămâne plafonată oricâte încărcări vin deodată.
let tail: Promise<unknown> = Promise.resolve()
function oneAtATime<T>(job: () => Promise<T>): Promise<T> {
  const run = tail.then(job, job)
  tail = run.catch(() => {})
  return run
}

export type Rotation = 0 | 90 | 180 | 270
export type SkipReason = 'small' | 'no-room' | 'animated' | 'off'

export interface RenderedPhoto {
  buffer: Buffer
  contentType: string
  ext: string
  width: number | null
  height: number | null
  thumb: Buffer | null
  signed: boolean
  skipReason: SkipReason | null
  /** GIF/WebP animat sau SVG: fișierul a rămas neatins. */
  untouched: boolean
}

const fromRaw = (img: RawImage) => sharp(img.data, { raw: { width: img.width, height: img.height, channels: img.channels } })

async function toRaw(image: sharp.Sharp): Promise<RawImage> {
  const { data, info } = await image.toColourspace('srgb').raw().toBuffer({ resolveWithObject: true })
  if (info.channels === 3 || info.channels === 4) return { data, width: info.width, height: info.height, channels: info.channels }
  // alb-negru (cu sau fără transparență) → RGB(A)
  const wide = await sharp(data, { raw: { width: info.width, height: info.height, channels: info.channels } }).png().toBuffer()
  const rgb = await sharp(wide).toColourspace('srgb').ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  return { data: rgb.data, width: rgb.info.width, height: rgb.info.height, channels: 4 }
}

const INSIDE = { width: MAX_DIMENSION, height: MAX_DIMENSION, fit: 'inside', withoutEnlargement: true } as const

/** Orientare EXIF → redimensionare (întâi, ca să țină memoria mică) → rotirea cerută. Rezultat: pixeli gata de semn. */
async function decode(input: Buffer, rotation: Rotation): Promise<RawImage> {
  const upright = await toRaw(sharp(input, { failOn: 'none', limitInputPixels: MAX_INPUT_PIXELS }).autoOrient().resize(INSIDE))
  return rotation ? toRaw(fromRaw(upright).rotate(rotation)) : upright
}

function hasTransparency(img: RawImage): boolean {
  if (img.channels !== 4) return false
  for (let i = 3; i < img.data.length; i += 4) if (img.data[i] < 250) return true
  return false
}

/** Procesează o poză de conținut. null = fișierul nu se poate decoda (ex. HEIC sau nu e poză). */
export function renderPhoto(input: Buffer, contentType: string, opts: { sign: boolean; rotation?: Rotation }): Promise<RenderedPhoto | null> {
  return oneAtATime(async () => {
    const asIs = (skipReason: SkipReason): RenderedPhoto => ({
      buffer: input, contentType, ext: extFromContentType(contentType), width: null, height: null, thumb: null, signed: false, skipReason, untouched: true,
    })
    if (contentType === 'image/svg+xml') return asIs('off')
    try {
      const meta = await sharp(input, { failOn: 'none', limitInputPixels: MAX_INPUT_PIXELS }).metadata()
      if ((meta.pages ?? 1) > 1 && (meta.format === 'gif' || meta.format === 'webp')) return { ...asIs('animated'), width: meta.width, height: meta.pageHeight ?? meta.height }

      const base = await decode(input, opts.rotation ?? 0)
      const main = opts.sign ? await applySign(base, 'main') : { image: base, skip: 'off' as const }

      let buffer: Buffer
      let format: 'png' | 'webp' = 'webp'
      if (meta.format === 'png' && hasTransparency(base)) {
        format = 'png'
        buffer = await fromRaw(main.image).png({ compressionLevel: 9 }).toBuffer()
      } else {
        buffer = await fromRaw(main.image).webp({ quality: WEBP_QUALITY }).toBuffer()
        // o poză deja comprimată tare nu are voie să iasă vizibil mai grea decât a intrat
        if (buffer.length > input.length * 1.1) buffer = await fromRaw(main.image).webp({ quality: 70 }).toBuffer()
      }

      // miniatura pornește din pixelii FĂRĂ semn și primește un semn propriu, lizibil la mărimea ei
      const small = await toRaw(fromRaw(base).resize({ width: THUMB_DIMENSION, height: THUMB_DIMENSION, fit: 'inside', withoutEnlargement: true }))
      const thumb = await fromRaw(main.skip === null ? (await applySign(small, 'thumb')).image : small).webp({ quality: THUMB_QUALITY }).toBuffer()

      return {
        buffer, contentType: `image/${format}`, ext: format, width: base.width, height: base.height, thumb,
        signed: main.skip === null, skipReason: main.skip, untouched: false,
      }
    } catch {
      return contentType === 'image/gif' ? asIs('animated') : null // GIF-ul se păstrează mereu neatins, ca până acum
    }
  })
}

/** Decupaj JPEG (card, Open Graph / Facebook) făcut din original, cu semnul așezat pe decupaj, deci niciodată tăiat. */
export function renderCrop(input: Buffer, opts: { width: number; height: number; rotation: Rotation; sign: boolean; focus: 'centre' | 'attention' }): Promise<Buffer> {
  return oneAtATime(async () => {
    const position = opts.focus === 'attention' ? sharp.strategy.attention : 'centre'
    const base = await toRaw(fromRaw(await decode(input, opts.rotation)).resize({ width: opts.width, height: opts.height, fit: 'cover', position }).flatten({ background: '#fff' }))
    return fromRaw(opts.sign ? (await applySign(base, 'main')).image : base).jpeg(JPEG).toBuffer()
  })
}

/** Versiunea redusă a unui original, când depozitul privat se apropie de limită: orientare aplicată, max 3000 px, fără EXIF. */
export function normalizeOriginal(input: Buffer): Promise<Buffer> {
  return oneAtATime(() => sharp(input, { failOn: 'none', limitInputPixels: MAX_INPUT_PIXELS }).autoOrient()
    .resize({ width: 3000, height: 3000, fit: 'inside', withoutEnlargement: true }).webp({ quality: 92 }).toBuffer())
}

// ─── Recomprimarea retroactivă (prisma/recompress-storage.ts) ───────────────

export interface ProcessedImage {
  buffer: Buffer
  contentType: string
  ext: string
  originalSize: number
  finalSize: number
  wasOptimized: boolean
  failed?: boolean
}

/** Doar compresie, fără semn; păstrează fișierul dacă nu se câștigă nimic. */
export async function processImageBuffer(input: Buffer, contentType: string): Promise<ProcessedImage> {
  const originalSize = input.length
  const keep = { buffer: input, contentType, ext: extFromContentType(contentType), originalSize, finalSize: originalSize, wasOptimized: false }
  if (contentType === 'image/gif' || contentType === 'image/svg+xml') return keep
  const r = await renderPhoto(input, contentType, { sign: false })
  if (!r) return { ...keep, failed: true }
  if (r.untouched || r.buffer.length >= originalSize) return keep
  return { buffer: r.buffer, contentType: r.contentType, ext: r.ext, originalSize, finalSize: r.buffer.length, wasOptimized: true }
}

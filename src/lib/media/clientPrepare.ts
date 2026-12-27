// Pregătirea pozelor în browser, comună pentru admin (calculator) și telefon. Poza pleacă în forma ei originală, ca
// serverul să păstreze originalul; se convertește doar ce serverul nu poate primi: HEIC (→ JPEG, heic-to), fișierele
// peste limită și formatele rare. Data fotografierii se citește aici, fiindcă se pierde la conversie.
import { shrinkInBrowser } from '@/lib/imageOptimizer'
import { isHeic, convertHeicToJpeg } from '@/lib/heic'
import { readExif } from '@/lib/mobile/exif'
import { IMAGE_MAX_BYTES } from './limits'
import { sniffMedia, SNIFF_BYTES } from './sniff'

const SENT_AS_IS = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/avif', 'image/gif', 'image/svg+xml'])
/** Vectoriale / animate: nu se micșorează niciodată în canvas. */
const NEVER_SHRINK = new Set(['image/svg+xml', 'image/gif'])
const VIDEO_EXT: Record<string, string> = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', qt: 'video/quicktime', webm: 'video/webm' }

export interface PreparedImage {
  file: File
  /** Milisecunde (ora aparatului), din EXIF; null dacă lipsește. */
  takenAt: number | null
  originalSize: number
}

export async function prepareImage(original: File, opts: { onStatus?: (s: string) => void } = {}): Promise<PreparedImage> {
  const originalSize = original.size
  const head = await original.slice(0, 256 * 1024).arrayBuffer().catch(() => new ArrayBuffer(0))
  let takenAt: number | null = null
  try { takenAt = readExif(head).takenAt } catch { /* EXIF stricat */ }

  let file = original
  // tipul după octeți: unele telefoane salvează HEIC cu extensia .jpg
  const real = sniffMedia(new Uint8Array(head).subarray(0, SNIFF_BYTES))?.mime
  if (real === 'image/heic' || real === 'image/heif' || (!real && isHeic(original))) {
    opts.onStatus?.(`Se convertește ${original.name} din HEIC...`)
    file = await convertHeicToJpeg(original)
  }
  if (!NEVER_SHRINK.has(file.type) && (file.size > IMAGE_MAX_BYTES || !SENT_AS_IS.has(file.type))) {
    opts.onStatus?.(`Se micșorează ${file.name}...`)
    file = await shrinkInBrowser(file).catch(() => file) // nedecodabil în browser: decide serverul
  }
  return { file, takenAt, originalSize }
}

/** Corpul cererii de încărcare, același pentru toate rutele. */
export function photoForm(p: PreparedImage, fields: Record<string, string> = {}): FormData {
  const form = new FormData()
  form.append('file', p.file)
  if (p.takenAt) form.append('takenAt', String(p.takenAt))
  for (const [k, v] of Object.entries(fields)) form.append(k, v)
  return form
}

/** Tipul video, din `type` sau (Android dă uneori `type` gol) din extensie. null = nu e video. */
export function videoMime(file: { name: string; type: string }): string | null {
  if (file.type.startsWith('video/')) return file.type === 'video/x-m4v' ? 'video/mp4' : file.type
  const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
  return VIDEO_EXT[ext] ?? null
}

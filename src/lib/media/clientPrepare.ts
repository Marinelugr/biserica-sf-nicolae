// Pregătirea pozelor în browser, comună pentru admin (calculator) și pagina de pe telefon.
// HEIC → JPEG (heic-to, încărcat doar la nevoie); apoi canvas → WebP 1920 px (fără EXIF, orientare aplicată).
// Dacă micșorarea eșuează, se trimite fișierul ca atare: serverul îl comprimă oricum cu sharp.
import { optimizeImage, blobToFile } from '@/lib/imageOptimizer'
import { isHeic, convertHeicToJpeg } from '@/lib/heic'

// Vector/animat: canvas-ul le-ar strica (SVG rasterizat, GIF fără animație).
const KEEP_AS_IS = new Set(['image/svg+xml', 'image/gif'])
const VIDEO_EXT: Record<string, string> = { mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', qt: 'video/quicktime', webm: 'video/webm' }

export interface PreparedImage {
  file: File
  thumb: File | null
  originalSize: number
}

export async function prepareImage(original: File, opts: { thumbnail?: boolean; onStatus?: (s: string) => void } = {}): Promise<PreparedImage> {
  const originalSize = original.size
  if (KEEP_AS_IS.has(original.type)) return { file: original, thumb: null, originalSize }
  let file = original
  if (isHeic(original)) {
    opts.onStatus?.(`Se convertește ${original.name} din HEIC...`)
    file = await convertHeicToJpeg(original)
  }
  try {
    opts.onStatus?.(`Se optimizează ${file.name}...`)
    const { blob, thumbnailBlob } = await optimizeImage(file)
    return {
      file: blob.size < file.size ? blobToFile(blob, file.name) : file,
      thumb: opts.thumbnail ? blobToFile(thumbnailBlob, `thumb_${file.name}`) : null,
      originalSize,
    }
  } catch {
    return { file, thumb: null, originalSize }
  }
}

/** Tipul video, din `type` sau (Android dă uneori `type` gol) din extensie. null = nu e video. */
export function videoMime(file: { name: string; type: string }): string | null {
  if (file.type.startsWith('video/')) return file.type === 'video/x-m4v' ? 'video/mp4' : file.type
  const ext = file.name.split('.').pop()?.toLowerCase() ?? ''
  return VIDEO_EXT[ext] ?? null
}

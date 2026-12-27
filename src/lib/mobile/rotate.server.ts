import sharp from 'sharp'
import { ContentError } from '@/lib/content/errors'
import { downloadObject, pathFromPublicUrl, publicUrl, putObject } from '@/lib/media/storage.server'
import { libraryPath } from '@/lib/media/paths'
import { AssetError, findAsset, renderVariant } from '@/lib/sign/assets.server'

const THUMB = 400

/**
 * Rotește o poză din bibliotecă cu 90° (sens orar) și o scrie ca fișier NOU (adresele vechi pot fi folosite
 * în altă parte: nu le suprascriem și nu le ștergem; vezi docs/pwa-mobil.md, „Limite”).
 * Pozele din registru se refac din originalul privat, cu semnul pus din nou jos; cele vechi (dinaintea registrului)
 * se rotesc ca până acum, fără semn.
 */
export async function rotatePhoto(url: unknown, degrees: unknown) {
  if (typeof url !== 'string') throw new ContentError(400, 'Poză lipsă.')
  const deg = degrees === -90 || degrees === 270 ? 270 : degrees === 180 ? 180 : 90
  const path = pathFromPublicUrl(url)
  if (!path || !/^admin\/[^/]+\.(webp|jpe?g|png|avif)$/i.test(path)) throw new ContentError(400, 'Poza nu e din biblioteca site-ului.')
  const asset = await findAsset(url)
  if (asset?.originalPath) {
    try {
      const v = await renderVariant(asset, { rotateBy: deg })
      return { url: v.publicUrl, thumbnailUrl: v.thumbUrl, width: v.width, height: v.height, signed: v.signed }
    } catch (e) {
      throw e instanceof AssetError ? new ContentError(e.status, e.message) : e
    }
  }
  let input: Buffer
  try { input = await downloadObject(path) } catch { throw new ContentError(404, 'Poza nu a mai fost găsită.') }
  if (input.length > 30 * 1024 * 1024) throw new ContentError(413, 'Poza e prea mare pentru rotire.')
  let out: Buffer, thumb: Buffer, width: number | null, height: number | null
  try {
    const img = sharp(input, { failOn: 'none' }).rotate().rotate(deg)
    out = await img.clone().webp({ quality: 85 }).toBuffer()
    const meta = await sharp(out).metadata()
    width = meta.width ?? null; height = meta.height ?? null
    thumb = await sharp(out).resize({ width: THUMB, height: THUMB, fit: 'inside', withoutEnlargement: true }).webp({ quality: 78 }).toBuffer()
  } catch {
    throw new ContentError(415, 'Fișierul nu este o imagine validă.')
  }
  const now = Date.now()
  const mainPath = libraryPath('image', 'webp', now)
  const thumbPath = libraryPath('thumb', 'webp', now)
  await putObject(mainPath, out, 'image/webp')
  await putObject(thumbPath, thumb, 'image/webp')
  return { url: publicUrl(mainPath), thumbnailUrl: publicUrl(thumbPath), width, height }
}

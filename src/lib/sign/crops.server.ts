import { prisma } from '@/lib/prisma'
import { renderCrop, type Rotation } from '@/lib/imageProcessorServer'
import { SITE_URL } from '@/lib/site'
import { SIGN_VERSION } from './config'
import { CROPS, cropPath, type CropName } from './crops'
import { readPrivate, writePrivate } from './originals.server'

export type CropMap = Record<string, string>

/** Adresa decupajului pentru fiecare poză semnată; pozele fără semn (sau vechi) lipsesc și se afișează ca până acum. */
export async function cropsFor(urls: (string | null | undefined)[], crop: CropName): Promise<CropMap> {
  const wanted = [...new Set(urls.filter((u): u is string => !!u))]
  if (!wanted.length) return {}
  try {
    const rows = await prisma.mediaAsset.findMany({ where: { publicUrl: { in: wanted }, signed: true, originalPath: { not: null } }, select: { id: true, publicUrl: true } })
    return Object.fromEntries(rows.map(r => [r.publicUrl, cropPath(r.id, crop)]))
  } catch {
    return {} // paginile publice nu depind de registru
  }
}

/** Imaginea pentru Facebook/WhatsApp: decupajul 1200×630 cu semn, altfel poza ca atare. */
export async function socialImage(url: string): Promise<string> {
  const path = (await cropsFor([url], 'og'))[url]
  return path ? `${SITE_URL}${path}` : url
}

export async function cropFile(id: string, file: string): Promise<Buffer | null> {
  const name = (Object.keys(CROPS) as CropName[]).find(k => CROPS[k].file === file)
  if (!name || !/^[a-z0-9]{8,40}$/.test(id)) return null
  const asset = await prisma.mediaAsset.findUnique({ where: { id } })
  // doar pozele semnate și deja folosite; cele din inbox sau marcate „Fără semn” nu au decupaje
  if (!asset?.signed || !asset.originalPath || !asset.publicPath.startsWith('admin/')) return null
  const cached = `derivate/${id}-${name}-v${SIGN_VERSION}.jpg`
  const hit = await readPrivate(cached)
  if (hit) return hit
  const original = await readPrivate(asset.originalPath)
  if (!original) return null
  const { width, height, sign, focus } = CROPS[name]
  const out = await renderCrop(original, { width, height, sign, focus, rotation: asset.rotation as Rotation })
  await writePrivate(cached, out).catch(() => {}) // fără loc pe disc: se servește și așa
  return out
}

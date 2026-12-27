// Registrul pozelor (MediaAsset): intrarea unică pentru orice poză încărcată și pentru orice versiune nouă a ei.
// Ordinea: original în depozitul privat → randare (semn) → fișier public nou în Supabase → rând în registru.
import { createHash, randomBytes } from 'node:crypto'
import type { MediaAsset } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { extFromContentType, normalizeOriginal, renderPhoto, type Rotation } from '@/lib/imageProcessorServer'
import { readExif } from '@/lib/mobile/exif'
import { inboxPath } from '@/lib/media/paths'
import { publicUrl, putObject, readHead, removeObjects } from '@/lib/media/storage.server'
import { shouldSign, type SignCollection } from './collections'
import { SIGN_TEXT, SIGN_VERSION } from './config'
import { hasPrivate, originalRelPath, originalsLimitBytes, readPrivate, removePrivate, writePrivate } from './originals.server'
import { readSignSettings } from './settings.server'

export class AssetError extends Error {
  constructor(readonly status: number, message: string) { super(message) }
}

const sha256 = (data: Buffer | string) => createHash('sha256').update(data).digest('hex')
const LIBRARY = /^admin\//

function renderKey(originalHash: string, rotation: number, sign: boolean): string {
  return sha256(`${originalHash}|${rotation}|${sign ? `${SIGN_VERSION}:${SIGN_TEXT}` : 'fara'}`)
}

export interface IngestInput {
  data: Buffer
  mime: string
  /** inbox = de pe telefon, nefolosită încă; library = folosită direct într-un formular */
  target: 'inbox' | 'library'
  /** Doar pentru calea din bibliotecă (curățat). */
  name?: string
  collection: SignCollection
  noSign?: boolean
  takenAt?: number | null
}

/** Primește o poză nouă. null = fișierul nu se poate decoda. */
export async function ingestPhoto(p: IngestInput): Promise<MediaAsset | null> {
  let { data, mime } = p
  let hash = sha256(data)
  let rotation: Rotation = 0
  let takenAt = takenAtOf(data, p.takenAt)
  let override: 'on' | 'off' | null = p.noSign ? 'off' : null
  let originalPath: string | null = null
  let originalSize = 0

  // O poză descărcată de pe site și reîncărcată are deja semnul: pornim din originalul ei, nu semnăm a doua oară.
  const already = await prisma.mediaAsset.findFirst({ where: { signed: true, publicHash: hash }, orderBy: { createdAt: 'desc' } })
  if (already) {
    const original = already.originalPath ? await readPrivate(already.originalPath) : null
    if (original) {
      data = original
      mime = already.originalMime
      hash = already.originalHash
      rotation = already.rotation as Rotation
      takenAt = already.takenAt
      originalPath = already.originalPath
      originalSize = already.originalSize
    } else override = 'off'
  }

  const sign = shouldSign(p.collection, await readSignSettings(), override)
  const key = renderKey(hash, rotation, sign)
  if (p.target === 'library') {
    const same = await reusable(key, mime)
    if (same && same.collection === p.collection && same.signOverride === override) return same
  }

  const rendered = await renderPhoto(data, mime, { sign, rotation })
  if (!rendered) return null
  if (!originalPath && !rendered.untouched) ({ originalPath, originalSize } = await storeOriginal(data, hash, extFromContentType(mime)))

  return publish({
    paths: p.target === 'inbox' ? inboxPaths(rendered.ext) : libraryPaths(key, rendered.ext, p.name),
    rendered,
    row: {
      originalHash: hash, originalPath, originalMime: mime, originalSize, rotation, collection: p.collection,
      signOverride: override, renderKey: key, takenAt, previousId: null,
    },
  })
}

/** Aceeași poză cu altă rotire, alt semn sau altă colecție: fișier nou, adresă nouă. */
export async function renderVariant(asset: MediaAsset, patch: { rotateBy?: number; override?: 'on' | 'off'; collection?: SignCollection }): Promise<MediaAsset> {
  const collection = patch.collection ?? (asset.collection as SignCollection)
  const override = patch.override ?? (asset.signOverride as 'on' | 'off' | null)
  const rotation = ((((asset.rotation + (patch.rotateBy ?? 0)) % 360) + 360) % 360) as Rotation
  const sign = shouldSign(collection, await readSignSettings(), override)
  const key = renderKey(asset.originalHash, rotation, sign)

  const same = key === asset.renderKey && LIBRARY.test(asset.publicPath) ? asset : await reusable(key, asset.originalMime)
  // fișierul public există deja: refolosit, doar alegerea făcută acum se ține minte
  if (same) {
    if (same.collection === collection && same.signOverride === override) return same
    return prisma.mediaAsset.update({ where: { id: same.id }, data: { collection, signOverride: override } })
  }

  const original = asset.originalPath ? await readPrivate(asset.originalPath) : null
  if (!original) throw new AssetError(409, 'Originalul acestei poze nu e păstrat pe server. Încarc-o din nou.')
  const rendered = await renderPhoto(original, asset.originalMime, { sign, rotation })
  if (!rendered) throw new AssetError(415, 'Fișierul nu este o imagine validă.')
  return publish({
    paths: libraryPaths(key, rendered.ext),
    rendered,
    row: {
      originalHash: asset.originalHash, originalPath: asset.originalPath, originalMime: asset.originalMime, originalSize: asset.originalSize,
      rotation, collection, signOverride: override, renderKey: key, takenAt: asset.takenAt, previousId: asset.id,
    },
  })
}

export function findAsset(url: string): Promise<MediaAsset | null> {
  return prisma.mediaAsset.findUnique({ where: { publicUrl: url } })
}

/** Poza potrivită pentru o colecție (ex. copertă de carte, fără semn). Pozele vechi, din afara registrului, rămân cum sunt. */
export async function forCollection(asset: MediaAsset, collection: SignCollection): Promise<MediaAsset> {
  return asset.collection === collection && LIBRARY.test(asset.publicPath) ? asset : renderVariant(asset, { collection })
}

/** Poza are deja semnul cerut de colecție? (atunci fișierul din inbox se mută, fără altă procesare) */
export async function matchesCollection(asset: MediaAsset, collection: SignCollection): Promise<boolean> {
  const sign = shouldSign(collection, await readSignSettings(), asset.signOverride as 'on' | 'off' | null)
  return asset.renderKey === renderKey(asset.originalHash, asset.rotation, sign)
}

/** Șterge versiunile date din registru și originalele rămase fără nicio versiune. */
export async function forgetAssets(publicPaths: string[]): Promise<void> {
  if (!publicPaths.length) return
  const rows = await prisma.mediaAsset.findMany({ where: { publicPath: { in: publicPaths } }, select: { id: true, originalPath: true } })
  await prisma.mediaAsset.deleteMany({ where: { id: { in: rows.map(r => r.id) } } })
  for (const rel of new Set(rows.flatMap(r => (r.originalPath ? [r.originalPath] : [])))) {
    if (!(await prisma.mediaAsset.findFirst({ where: { originalPath: rel }, select: { id: true } }))) await removePrivate(rel)
  }
}

/** Completează dimensiunile pozelor din galerie: fără ele, caseta e 4:3 până se încarcă poza și îi poate tăia semnul. */
export async function withSizes<T extends { url: string; width?: number | null; height?: number | null }>(rows: T[]): Promise<T[]> {
  const missing = rows.filter(r => !r.width || !r.height).map(r => r.url)
  if (!missing.length) return rows
  try {
    const found = await prisma.mediaAsset.findMany({ where: { publicUrl: { in: missing } }, select: { publicUrl: true, width: true, height: true } })
    const sizes = new Map(found.map(a => [a.publicUrl, { width: a.width, height: a.height }]))
    return rows.map(r => (r.width && r.height ? r : { ...r, ...sizes.get(r.url) }))
  } catch {
    return rows // galeria se salvează și fără dimensiuni
  }
}

export async function originalsUsage(): Promise<{ files: number; bytes: number; limitBytes: number }> {
  const rows = await prisma.mediaAsset.findMany({ where: { originalPath: { not: null } }, distinct: ['originalPath'], select: { originalSize: true } })
  return { files: rows.length, bytes: rows.reduce((n, r) => n + r.originalSize, 0), limitBytes: originalsLimitBytes() }
}

// ─── Interne ────────────────────────────────────────────────────────────────

/** O versiune identică, publicată deja, al cărei fișier există încă (biblioteca se poate curăța manual). */
async function reusable(key: string, mime: string): Promise<MediaAsset | null> {
  const row = await prisma.mediaAsset.findFirst({ where: { renderKey: key, originalMime: mime, publicPath: { startsWith: 'admin/' } }, orderBy: { createdAt: 'asc' } })
  return row && (await readHead(row.publicPath, 1)) ? row : null
}

async function storeOriginal(data: Buffer, hash: string, ext: string): Promise<{ originalPath: string; originalSize: number }> {
  const full = originalRelPath(hash, ext)
  if (await hasPrivate(full)) return { originalPath: full, originalSize: data.length }
  const { bytes, limitBytes } = await originalsUsage()
  if (bytes + data.length <= limitBytes) {
    await writePrivate(full, data)
    return { originalPath: full, originalSize: data.length }
  }
  const reduced = await normalizeOriginal(data)
  const rel = originalRelPath(hash, 'webp', true)
  await writePrivate(rel, reduced)
  return { originalPath: rel, originalSize: reduced.length }
}

const inboxPaths = (ext: string) => {
  const main = inboxPath(ext)
  return { main, thumb: main.replace(/\.[a-z0-9]+$/, '-thumb.webp') }
}

// timp + cheia randării + aleatoriu: adresă nouă la fiecare versiune (browserele și Facebook nu servesc varianta veche)
function libraryPaths(key: string, ext: string, name?: string) {
  const stem = `${Date.now()}-${name ? `${name}-` : ''}${key.slice(0, 8)}${randomBytes(3).toString('hex')}`
  return { main: `admin/${stem}.${ext}`, thumb: `thumbnails/${stem}.webp` }
}

type RowBase = Pick<MediaAsset, 'originalHash' | 'originalPath' | 'originalMime' | 'originalSize' | 'rotation' | 'collection' | 'signOverride' | 'renderKey' | 'takenAt' | 'previousId'>

async function publish({ paths, rendered, row }: { paths: { main: string; thumb: string }; rendered: NonNullable<Awaited<ReturnType<typeof renderPhoto>>>; row: RowBase }): Promise<MediaAsset> {
  const uploaded: string[] = []
  try {
    await putObject(paths.main, rendered.buffer, rendered.contentType)
    uploaded.push(paths.main)
    if (rendered.thumb) {
      await putObject(paths.thumb, rendered.thumb, 'image/webp')
      uploaded.push(paths.thumb)
    }
    return await prisma.mediaAsset.create({
      data: {
        ...row, publicHash: sha256(rendered.buffer), publicPath: paths.main, publicUrl: publicUrl(paths.main),
        thumbPath: rendered.thumb ? paths.thumb : null, thumbUrl: rendered.thumb ? publicUrl(paths.thumb) : null,
        width: rendered.width, height: rendered.height, signed: rendered.signed, skipReason: rendered.skipReason,
      },
    })
  } catch (err) {
    await removeObjects(uploaded).catch(() => {})
    throw err
  }
}

/** Data din EXIF-ul fișierului sau cea citită în browser (HEIC convertit nu mai are EXIF). */
function takenAtOf(data: Buffer, hint: number | null | undefined): Date | null {
  let t: number | null = null
  try {
    const head = data.subarray(0, 256 * 1024)
    t = readExif(head.buffer.slice(head.byteOffset, head.byteOffset + head.length) as ArrayBuffer).takenAt
  } catch { /* EXIF stricat: rămâne indiciul din browser */ }
  t ??= typeof hint === 'number' && Number.isFinite(hint) && hint > 0 && hint < 4102444800000 ? hint : null
  return t === null ? null : new Date(t)
}

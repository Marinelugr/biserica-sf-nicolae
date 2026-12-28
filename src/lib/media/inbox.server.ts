// Nucleul „Adaugă de pe telefon”: sesiuni, încărcări în inbox, folosire, curățare.
// Rutele sunt subțiri și doar transformă MediaError în răspunsuri JSON.
// Tokenul brut nu se loghează și nu se salvează nicăieri: doar hash-ul lui.
import type { MediaAsset, MediaInboxItem, MediaPairing } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { AssetError, findAsset, forgetAssets, ingestPhoto, matchesCollection, renderVariant } from '@/lib/sign/assets.server'
import type { SignCollection } from '@/lib/sign/collections'
import { generateToken, hashToken, isTokenShape } from './token'
import { initialExpiry, pairingStatus, renewedExpiry } from './pairingState'
import { sniffMedia, SNIFF_BYTES } from './sniff'
import { RateLimiter } from './rateLimit'
import { extOf, inboxPath, isInboxPath, libraryPath, sanitizeDisplayName } from './paths'
import {
  HISTORY_TTL_MS, IMAGE_MAX_BYTES, MAX_FILES_PER_PAIRING, MAX_PENDING_ADMIN_INBOX, PENDING_ADMIN_TTL_MS,
  PENDING_PAIRED_TTL_MS, UPLOADING_TTL_MS, formatMb, videoMaxBytes,
} from './limits'
import { StorageNotConfigured, moveObject, publicUrl, readHead, removeObjects, signedUpload } from './storage.server'

export class MediaError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message) }
}

const EXPIRED_MSG = 'Codul a expirat. Generează un cod nou de pe calculator („📱 De pe telefon”).'
const REVOKED_MSG = 'Codul a fost anulat de pe calculator. Generează un cod nou.'
const INVALID_MSG = 'Codul nu este valid. Scanează din nou codul QR de pe calculator.'

// ─── Rate limit ─────────────────────────────────────────────────────────────

const perIp = new RateLimiter(60, 60_000)
const perToken = new RateLimiter(45, 60_000)
const badTokenPerIp = new RateLimiter(20, 60_000)
const pagePerIp = new RateLimiter(30, 60_000)
const pairingsPerUser = new RateLimiter(20, 60_000)

export function limitIp(ip: string) {
  if (!perIp.take(ip)) throw new MediaError(429, 'Prea multe cereri. Așteaptă un minut și încearcă din nou.', 'rate')
}

// ─── Cine încarcă ───────────────────────────────────────────────────────────

export interface Uploader {
  pairingId: string | null
  userId: string | null
  /** Pentru ce formular e poza (implicit conținut obișnuit). */
  collection?: SignCollection
}

/** Validează tokenul de pe telefon. Aruncă 404 (inexistent) sau 410 (expirat/anulat). */
export async function resolveToken(token: unknown, ip: string): Promise<MediaPairing> {
  if (!isTokenShape(token)) {
    if (!badTokenPerIp.take(ip)) throw new MediaError(429, 'Prea multe încercări. Așteaptă un minut.', 'rate')
    throw new MediaError(404, INVALID_MSG, 'invalid')
  }
  const tokenHash = hashToken(token)
  if (!perToken.take(tokenHash)) throw new MediaError(429, 'Prea multe cereri. Așteaptă un minut și încearcă din nou.', 'rate')
  const pairing = await prisma.mediaPairing.findUnique({ where: { tokenHash } })
  if (!pairing) {
    if (!badTokenPerIp.take(ip)) throw new MediaError(429, 'Prea multe încercări. Așteaptă un minut.', 'rate')
    throw new MediaError(404, INVALID_MSG, 'invalid')
  }
  const status = pairingStatus(pairing)
  if (status === 'revoked') throw new MediaError(410, REVOKED_MSG, 'revoked')
  if (status === 'expired') throw new MediaError(410, EXPIRED_MSG, 'expired')
  return pairing
}

/** Starea tokenului pentru pagina /m/[token], fără excepții. Peste 30 de deschideri pe minut de la o adresă: `busy`. */
export async function tokenState(token: string, ip: string): Promise<'active' | 'expired' | 'revoked' | 'invalid' | 'busy'> {
  if (!isTokenShape(token)) return 'invalid'
  if (!pagePerIp.take(ip)) return 'busy'
  const pairing = await prisma.mediaPairing.findUnique({ where: { tokenHash: hashToken(token) } })
  return pairing ? pairingStatus(pairing) : 'invalid'
}

// Locurile din sesiune se rezervă atomic: UPDATE … WHERE itemCount < 30 (fără cursă între cereri simultane).
async function reserveSlot(u: Uploader): Promise<void> {
  if (u.pairingId) {
    const now = new Date()
    const { count } = await prisma.mediaPairing.updateMany({
      where: { id: u.pairingId, itemCount: { lt: MAX_FILES_PER_PAIRING }, revokedAt: null, expiresAt: { gt: now } },
      data: { itemCount: { increment: 1 } },
    })
    if (count === 1) return
    const p = await prisma.mediaPairing.findUnique({ where: { id: u.pairingId } })
    if (!p || pairingStatus(p, now) === 'revoked') throw new MediaError(410, REVOKED_MSG, 'revoked')
    if (pairingStatus(p, now) === 'expired') throw new MediaError(410, EXPIRED_MSG, 'expired')
    throw new MediaError(429, `Ai trimis deja ${MAX_FILES_PER_PAIRING} de fișiere cu acest cod. Generează un cod nou de pe calculator.`, 'limit')
  }
  const pending = await prisma.mediaInboxItem.count({ where: { pairingId: null, status: { in: ['pending', 'uploading'] } } })
  if (pending >= MAX_PENDING_ADMIN_INBOX) {
    throw new MediaError(429, `Sunt deja ${MAX_PENDING_ADMIN_INBOX} de fișiere nefolosite în „Încărcate de pe telefon”. Folosește-le sau ignoră-le întâi.`, 'limit')
  }
}

async function releaseSlot(u: Uploader) {
  if (!u.pairingId) return
  await prisma.mediaPairing.updateMany({ where: { id: u.pairingId, itemCount: { gt: 0 } }, data: { itemCount: { decrement: 1 } } })
}

// ─── Imagini (prin server, același pipeline ca upload-ul normal) ───────────

export async function ingestImage(u: Uploader, file: File, takenAt?: number | null): Promise<ClientItem> {
  if (file.size > IMAGE_MAX_BYTES) throw new MediaError(413, `Poza depășește ${formatMb(IMAGE_MAX_BYTES)}.`, 'size')
  if (file.size === 0) throw new MediaError(400, 'Fișierul este gol.', 'empty')
  const input = Buffer.from(await file.arrayBuffer())
  const sniffed = sniffMedia(input.subarray(0, SNIFF_BYTES))
  if (!sniffed) throw new MediaError(415, 'Tip de fișier neacceptat. Trimite poze (JPG, PNG, WebP, HEIC, GIF) sau video (MP4, MOV, WebM).', 'type')
  if (sniffed.kind !== 'image') throw new MediaError(415, 'Fișierul este video; trimite-l ca video.', 'type')

  await reserveSlot(u)
  const uploaded: string[] = []
  try {
    const asset = await ingestPhoto({ data: input, mime: sniffed.mime, target: 'inbox', collection: u.collection ?? 'content', takenAt })
    if (!asset) {
      throw new MediaError(415, sniffed.mime === 'image/heic' || sniffed.mime === 'image/heif'
        ? 'Poza HEIC nu a putut fi convertită. Pe iPhone: Setări → Cameră → Formate → „Cel mai compatibil”, apoi trimite din nou.'
        : 'Fișierul nu pare o poză validă.', 'decode')
    }
    uploaded.push(asset.publicPath, ...(asset.thumbPath ? [asset.thumbPath] : []))
    const item = await prisma.mediaInboxItem.create({
      data: {
        pairingId: u.pairingId, uploadedByUserId: u.userId, storagePath: asset.publicPath, thumbPath: asset.thumbPath,
        url: asset.publicUrl, thumbnailUrl: asset.thumbUrl,
        mime: mimeOfPath(asset.publicPath), size: file.size, width: asset.width, height: asset.height,
        originalName: sanitizeDisplayName(file.name), status: 'pending',
      },
    })
    return { ...toClientItem(item), signed: asset.signed }
  } catch (err) {
    await releaseSlot(u).catch(() => {})
    await removeObjects(uploaded).catch(() => {})
    await forgetAssets(uploaded).catch(() => {})
    throw err
  }
}

const mimeOfPath = (p: string) => `image/${extOf(p) === 'jpg' ? 'jpeg' : extOf(p)}`

// ─── Video (direct din telefon în Supabase, prin URL semnat; nu trece prin Node) ──

const VIDEO_EXT: Record<string, string> = { 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm' }

export async function startVideo(u: Uploader, body: { size?: unknown; type?: unknown; name?: unknown }) {
  const size = Number(body.size)
  const max = videoMaxBytes()
  if (!Number.isFinite(size) || size <= 0) throw new MediaError(400, 'Mărimea fișierului lipsește.', 'size')
  if (size > max) {
    throw new MediaError(413, `Video-ul are ${formatMb(size)}; limita este ${formatMb(max)} (limita planului gratuit de stocare). Scurtează-l sau pune-l pe YouTube.`, 'size')
  }
  const ext = typeof body.type === 'string' ? VIDEO_EXT[body.type.toLowerCase()] : undefined
  if (!ext) throw new MediaError(415, 'Format video neacceptat. Folosește MP4, MOV sau WebM.', 'type')

  await reserveSlot(u)
  try {
    const path = inboxPath(ext)
    const { signedUrl } = await signedUpload(path)
    const item = await prisma.mediaInboxItem.create({
      data: {
        pairingId: u.pairingId, uploadedByUserId: u.userId, storagePath: path, url: publicUrl(path),
        mime: body.type as string, size: Math.round(size), originalName: sanitizeDisplayName(body.name), status: 'uploading',
      },
    })
    return { itemId: item.id, signedUrl }
  } catch (err) {
    await releaseSlot(u).catch(() => {})
    throw err
  }
}

export async function completeVideo(u: Uploader, itemId: unknown): Promise<ClientItem> {
  if (typeof itemId !== 'string' || !itemId) throw new MediaError(400, 'Lipsește fișierul.', 'bad')
  const item = await prisma.mediaInboxItem.findFirst({ where: { id: itemId, pairingId: u.pairingId, status: 'uploading' } })
  if (!item) throw new MediaError(404, 'Încărcarea nu a fost găsită. Încearcă din nou.', 'missing')

  const fail = async (status: number, msg: string, code: string): Promise<never> => {
    await removeObjects([item.storagePath]).catch(() => {})
    await prisma.mediaInboxItem.update({ where: { id: item.id }, data: { status: 'expired' } })
    await releaseSlot(u).catch(() => {})
    throw new MediaError(status, msg, code)
  }

  const head = await readHead(item.storagePath, SNIFF_BYTES)
  if (!head) return fail(400, 'Video-ul nu a ajuns pe server. Încearcă din nou.', 'missing')
  const sniffed = sniffMedia(head.head)
  if (!sniffed || sniffed.kind !== 'video') return fail(415, 'Fișierul nu este un video acceptat (MP4, MOV, WebM).', 'type')
  if (head.size > videoMaxBytes()) return fail(413, `Video-ul depășește ${formatMb(videoMaxBytes())}.`, 'size')

  const updated = await prisma.mediaInboxItem.update({
    where: { id: item.id },
    data: { status: 'pending', mime: sniffed.mime, size: head.size },
  })
  return toClientItem(updated)
}

// ─── Admin: sesiuni, listare, folosire ──────────────────────────────────────

export interface ClientItem {
  id: string
  kind: 'image' | 'video'
  mime: string
  url: string
  thumbnailUrl: string | null
  size: number
  width: number | null
  height: number | null
  name: string | null
  status: string
  createdAt: string
  fromPhoneInbox: boolean
  /** Doar la poze: are semnul pe ea. */
  signed?: boolean
}

export function toClientItem(i: MediaInboxItem): ClientItem {
  return {
    id: i.id,
    kind: i.mime.startsWith('video/') ? 'video' : 'image',
    mime: i.mime,
    url: i.url,
    thumbnailUrl: i.thumbnailUrl,
    size: i.size,
    width: i.width,
    height: i.height,
    name: i.originalName,
    status: i.status,
    createdAt: i.createdAt.toISOString(),
    fromPhoneInbox: i.pairingId === null,
  }
}

export async function createPairing(userId: string, origin: string, collection: SignCollection = 'content') {
  if (!pairingsPerUser.take(userId)) throw new MediaError(429, 'Prea multe coduri generate. Așteaptă un minut.', 'rate')
  const token = generateToken()
  const pairing = await prisma.mediaPairing.create({
    data: { tokenHash: hashToken(token), createdByUserId: userId, expiresAt: initialExpiry(), collection },
  })
  return { id: pairing.id, url: `${origin}/m/${token}`, expiresInMs: pairing.expiresAt.getTime() - Date.now(), maxFiles: MAX_FILES_PER_PAIRING }
}

async function ownPairing(id: string, userId: string) {
  const p = await prisma.mediaPairing.findUnique({ where: { id } })
  if (!p || p.createdByUserId !== userId) throw new MediaError(404, 'Sesiunea nu există.', 'missing')
  return p
}

export async function revokePairing(id: string, userId: string) {
  await ownPairing(id, userId)
  await prisma.mediaPairing.updateMany({ where: { id, revokedAt: null }, data: { revokedAt: new Date() } })
}

export async function pairingItems(id: string, userId: string, renew: boolean) {
  let p = await ownPairing(id, userId)
  if (renew) {
    const next = renewedExpiry(p)
    if (next) p = await prisma.mediaPairing.update({ where: { id }, data: { expiresAt: next } })
  }
  const items = await prisma.mediaInboxItem.findMany({
    where: { pairingId: id, status: { in: ['uploading', 'pending', 'used'] } },
    orderBy: { createdAt: 'asc' },
  })
  return {
    status: pairingStatus(p),
    expiresInMs: Math.max(0, p.expiresAt.getTime() - Date.now()),
    count: p.itemCount,
    maxFiles: MAX_FILES_PER_PAIRING,
    items: items.map(toClientItem),
  }
}

/** „Din bibliotecă → Încărcate de pe telefon”: tot ce a venit de pe telefon și n-a fost încă folosit. */
export async function listInbox() {
  const items = await prisma.mediaInboxItem.findMany({
    where: { status: 'pending' },
    orderBy: { createdAt: 'desc' },
    take: 200,
  })
  return items.map(toClientItem)
}

/**
 * Mută fișierul din inbox/ în biblioteca normală (admin/, thumbnails/, video/) și întoarce adresele finale.
 * Un element deja folosit întoarce aceleași adrese (aceeași poză poate fi și copertă, și în galerie).
 * Dacă locul unde e folosită cere alt semn decât are (ex. copertă de carte, fără semn), primește o versiune refăcută din original.
 */
export async function consumeItem(id: string, collection: SignCollection = 'content'): Promise<ClientItem> {
  const item = await prisma.mediaInboxItem.findUnique({ where: { id } })
  if (!item || item.status === 'expired' || item.status === 'uploading') throw new MediaError(404, 'Fișierul nu mai este disponibil.', 'missing')
  const asset = item.mime.startsWith('image/') ? await findAsset(item.url) : null
  if (item.status === 'used') return asset ? withVariant(item, asset, collection) : toClientItem(item)

  // revendicare atomică: două clicuri simultane nu mută fișierul de două ori
  const claimed = await prisma.mediaInboxItem.updateMany({ where: { id, status: 'pending' }, data: { status: 'used', usedAt: new Date() } })
  if (claimed.count === 0) {
    const again = await prisma.mediaInboxItem.findUnique({ where: { id } })
    if (again?.status === 'used') return toClientItem(again)
    throw new MediaError(404, 'Fișierul nu mai este disponibil.', 'missing')
  }

  const kind = item.mime.startsWith('video/') ? 'video' : 'image'
  const now = Date.now()
  const moved: [string, string][] = []
  try {
    if (!isInboxPath(item.storagePath)) throw new Error('cale neașteptată')
    if (asset && !(await matchesCollection(asset, collection))) {
      const v = await renderVariant(asset, { collection })
      const updated = await prisma.mediaInboxItem.update({
        where: { id },
        data: { storagePath: v.publicPath, thumbPath: v.thumbPath, url: v.publicUrl, thumbnailUrl: v.thumbUrl, width: v.width, height: v.height },
      })
      const old = [item.storagePath, item.thumbPath].filter((p): p is string => !!p)
      await removeObjects(old).catch(() => {})
      await forgetAssets(old).catch(() => {})
      return { ...toClientItem(updated), signed: v.signed }
    }
    const main = libraryPath(kind, extOf(item.storagePath), now)
    await moveObject(item.storagePath, main)
    moved.push([main, item.storagePath])
    let thumb: string | null = null
    if (item.thumbPath && isInboxPath(item.thumbPath)) {
      thumb = libraryPath('thumb', 'webp', now)
      await moveObject(item.thumbPath, thumb).then(() => { moved.push([thumb!, item.thumbPath!]) }, () => { thumb = null })
    }
    const urls = { url: publicUrl(main), thumbnailUrl: thumb ? publicUrl(thumb) : null }
    const [updated] = await prisma.$transaction([
      prisma.mediaInboxItem.update({ where: { id }, data: { storagePath: main, thumbPath: thumb, ...urls } }),
      prisma.mediaAsset.updateMany({
        where: { publicPath: item.storagePath },
        data: { publicPath: main, publicUrl: urls.url, thumbPath: thumb, thumbUrl: urls.thumbnailUrl, collection },
      }),
    ])
    return { ...toClientItem(updated), ...(asset ? { signed: asset.signed } : {}) }
  } catch (err) {
    for (const [to, from] of moved.reverse()) await moveObject(to, from).catch(() => {})
    await prisma.mediaInboxItem.update({ where: { id }, data: { status: 'pending', usedAt: null } }).catch(() => {})
    throw err
  }
}

/** Element folosit deja, cerut din nou pentru alt loc: aceeași adresă dacă semnul e cel potrivit, altfel o versiune nouă. */
async function withVariant(item: MediaInboxItem, asset: MediaAsset, collection: SignCollection): Promise<ClientItem> {
  const v = (await matchesCollection(asset, collection)) ? asset : await renderVariant(asset, { collection })
  return { ...toClientItem(item), url: v.publicUrl, thumbnailUrl: v.thumbUrl, width: v.width, height: v.height, signed: v.signed }
}

/** „Ignoră”: șterge fișierul din inbox. Un fișier deja folosit nu se atinge (e în conținut). */
export async function dismissItem(id: string) {
  const item = await prisma.mediaInboxItem.findUnique({ where: { id } })
  if (!item || item.status === 'used') return
  const { count } = await prisma.mediaInboxItem.updateMany({ where: { id, status: { in: ['pending', 'uploading'] } }, data: { status: 'expired' } })
  if (!count) return
  const paths = [item.storagePath, item.thumbPath].filter((p): p is string => !!p && isInboxPath(p))
  await removeObjects(paths)
  await forgetAssets(paths)
}

// ─── Curățare (cron) ────────────────────────────────────────────────────────

export async function cleanup(now: Date = new Date()) {
  const t = now.getTime()
  const stale = await prisma.mediaInboxItem.findMany({
    where: {
      OR: [
        { status: 'pending', pairingId: { not: null }, createdAt: { lt: new Date(t - PENDING_PAIRED_TTL_MS) } },
        { status: 'pending', pairingId: null, createdAt: { lt: new Date(t - PENDING_ADMIN_TTL_MS) } },
        { status: 'uploading', createdAt: { lt: new Date(t - UPLOADING_TTL_MS) } },
      ],
    },
    take: 500,
  })
  const paths = stale.flatMap(i => [i.storagePath, i.thumbPath]).filter((p): p is string => !!p && isInboxPath(p))
  for (let i = 0; i < paths.length; i += 100) {
    await removeObjects(paths.slice(i, i + 100))
    await forgetAssets(paths.slice(i, i + 100)) // și originalele private ale pozelor nefolosite
  }
  const expired = stale.length
    ? (await prisma.mediaInboxItem.updateMany({ where: { id: { in: stale.map(i => i.id) } }, data: { status: 'expired' } })).count
    : 0

  // Sesiunile expirate de peste 24 h (elementele lor nefolosite au fost tratate mai sus; restul se șterg în cascadă).
  const pairings = await prisma.mediaPairing.deleteMany({
    where: { OR: [{ expiresAt: { lt: new Date(t - PENDING_PAIRED_TTL_MS) } }, { revokedAt: { lt: new Date(t - PENDING_PAIRED_TTL_MS) } }] },
  })
  const history = await prisma.mediaInboxItem.deleteMany({
    where: { pairingId: null, status: { in: ['used', 'expired'] }, createdAt: { lt: new Date(t - HISTORY_TTL_MS) } },
  })
  return { filesRemoved: paths.length, itemsExpired: expired, pairingsDeleted: pairings.count, historyDeleted: history.count }
}

// ─── Răspunsuri ─────────────────────────────────────────────────────────────

/** Transformă orice eroare în JSON. Erorile neprevăzute se loghează fără URL (care poate conține tokenul). */
export function errorResponse(err: unknown, tag: string): Response {
  if (err instanceof AssetError) return Response.json({ error: err.message }, { status: err.status, headers: NO_STORE })
  if (err instanceof MediaError) {
    return Response.json({ error: err.message, code: err.code }, { status: err.status, headers: NO_STORE })
  }
  if (err instanceof StorageNotConfigured) return Response.json({ error: 'Stocarea nu este configurată pe server.' }, { status: 503, headers: NO_STORE })
  const name = err instanceof Error ? err.name : 'Error'
  const message = err instanceof Error ? err.message.slice(0, 200) : String(err).slice(0, 200)
  console.error(`[${tag}] ${name}: ${message}`)
  return Response.json({ error: 'Eroare pe server. Încearcă din nou peste un minut.' }, { status: 500, headers: NO_STORE })
}

export const NO_STORE = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' }

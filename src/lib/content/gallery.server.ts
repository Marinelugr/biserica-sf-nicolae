import { withSizes } from '@/lib/sign/assets.server'
import { prisma } from '@/lib/prisma'
import { ContentError } from './errors'

// Galeriile (MediaItem), comune pentru /api/admin/media (calculator) și aplicația de pe telefon.

/** Valorile folosite azi de MediaGallery (admin) și de paginile publice. */
export const GALLERY_ENTITY_TYPES = new Set(['article', 'saint', 'priest', 'history', 'donatii'])
export const MAX_GALLERY_ITEMS = 100

export interface GalleryItemInput { url?: unknown; thumbnailUrl?: unknown; caption?: unknown; width?: unknown; height?: unknown }

/** Prefixul public al Storage-ului nostru: doar imagini de aici pot fi legate (nu adrese străine). */
export function storagePublicPrefix(): string {
  const supabaseUrl = process.env.SUPABASE_URL
  if (!supabaseUrl) throw new ContentError(500, 'SUPABASE_URL nu este configurat')
  return `${supabaseUrl.replace(/\/+$/, '')}/storage/v1/object/public/`
}

export function isOurStorageUrl(v: unknown, prefix = storagePublicPrefix()): v is string {
  return typeof v === 'string' && v.startsWith(prefix) && !v.includes('..')
}

const dim = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v > 0 && v < 100_000 ? v : null)

/** Validare comună; aruncă ContentError(400) cu mesajul de până acum. */
/** `keepUrls`: adrese deja legate de entitate (galerii vechi), păstrate la reordonare chiar dacă nu sunt din Storage. */
export function galleryRows(items: unknown, entityType: unknown, entityId: unknown, keepUrls: ReadonlySet<string> = new Set()) {
  if (!Array.isArray(items) || items.length === 0 || items.length > MAX_GALLERY_ITEMS) {
    throw new ContentError(400, `items trebuie să conțină între 1 și ${MAX_GALLERY_ITEMS} poze`)
  }
  if (typeof entityType !== 'string' || !GALLERY_ENTITY_TYPES.has(entityType)) throw new ContentError(400, 'entityType necunoscut')
  if (typeof entityId !== 'string' || !entityId.trim()) throw new ContentError(400, 'entityId este obligatoriu')
  const prefix = storagePublicPrefix()
  return (items as GalleryItemInput[]).map((item, i) => {
    const ok = (u: unknown) => isOurStorageUrl(u, prefix) || (typeof u === 'string' && keepUrls.has(u))
    if (!item || !ok(item.url) || (item.thumbnailUrl != null && !ok(item.thumbnailUrl))) {
      throw new ContentError(400, `Adresă de imagine nepermisă (poza ${i + 1})`)
    }
    return {
      url: item.url as string,
      thumbnailUrl: (item.thumbnailUrl as string | undefined) || null,
      caption: typeof item.caption === 'string' && item.caption.trim() ? item.caption.trim() : null,
      width: dim(item.width),
      height: dim(item.height),
      order: i,
      entityType,
      entityId,
    }
  })
}

/** Leagă pozele (în ordinea dată) de o entitate — ca înainte, la salvarea unui formular nou. */
export async function attachGallery(items: unknown, entityType: unknown, entityId: unknown) {
  const data = await withSizes(galleryRows(items, entityType, entityId))
  const { count } = await prisma.mediaItem.createMany({ data })
  return count
}

/** Înlocuiește galeria unei entități cu lista dată (ordine nouă, poze scoase/adăugate), într-o tranzacție. */
export async function replaceGallery(items: unknown[], entityType: string, entityId: string) {
  const existing = await prisma.mediaItem.findMany({ where: { entityType, entityId }, select: { url: true, thumbnailUrl: true } })
  const keep = new Set(existing.flatMap(m => [m.url, m.thumbnailUrl]).filter((u): u is string => !!u))
  const data = items.length ? await withSizes(galleryRows(items, entityType, entityId, keep)) : []
  await prisma.$transaction([
    prisma.mediaItem.deleteMany({ where: { entityType, entityId } }),
    ...(data.length ? [prisma.mediaItem.createMany({ data })] : []),
  ])
  return data.length
}

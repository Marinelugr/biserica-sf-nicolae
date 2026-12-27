import { prisma } from '@/lib/prisma'
import { ContentError } from '@/lib/content/errors'
import { updateAnunt } from '@/lib/content/anunturi.server'
import { utcToChisinauLocalInputValue } from '@/lib/chisinauTime'
import { emptyPayload, type DraftDoc, type DraftPhoto, type DraftType, type DraftVideo } from './draft'
import { htmlToText, isSimpleHtml, splitVideos } from './text'

export type PostKind = 'article' | 'book' | 'anunt'
export type PostStatus = 'ciorna' | 'publicat' | 'programat' | 'expirat'

export interface PostSummary {
  kind: PostKind; id: string; type: DraftType; title: string; status: PostStatus
  date: string; url: string | null; cover: string | null; canUnpublish: boolean
}

const BOOK_TYPES: Record<string, DraftType> = { RUGACIUNE: 'rugaciune', ACATIST: 'acatist' }

function articleStatus(a: { published: boolean; scheduledFor: Date | null }, now: Date): PostStatus {
  if (!a.published) return 'ciorna'
  return a.scheduledFor && a.scheduledFor > now ? 'programat' : 'publicat'
}

function anuntStatus(a: { activ: boolean; dataStart: Date; zileAfisare: number }, now: Date): PostStatus {
  if (!a.activ) return 'ciorna'
  const start = a.dataStart.getTime()
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  if (start > today) return 'programat'
  return start + a.zileAfisare * 86400_000 <= today ? 'expirat' : 'publicat'
}

/** Ultimele postări (articole, cărți, anunțuri), cele mai noi întâi. */
export async function recentPosts(limit = 10, now = new Date()): Promise<PostSummary[]> {
  const [articles, books, anunturi] = await Promise.all([
    prisma.article.findMany({ orderBy: { createdAt: 'desc' }, take: limit, select: { id: true, slug: true, titleRo: true, published: true, scheduledFor: true, createdAt: true, imageUrl: true, category: true } }),
    prisma.libraryBook.findMany({ orderBy: { createdAt: 'desc' }, take: limit, select: { id: true, slug: true, titleRo: true, type: true, createdAt: true, imageUrl: true } }),
    prisma.anunt.findMany({ orderBy: { createdAt: 'desc' }, take: limit, select: { id: true, titlu: true, activ: true, dataStart: true, zileAfisare: true, createdAt: true } }),
  ])
  const all: (PostSummary & { at: number })[] = [
    ...articles.map(a => {
      const status = articleStatus(a, now)
      return { kind: 'article' as const, id: a.id, type: (a.category && /eveniment/i.test(a.category) ? 'stire' : 'articol') as DraftType, title: a.titleRo, status, date: a.createdAt.toISOString(), url: status === 'publicat' ? `/stiri/${a.slug}` : null, cover: a.imageUrl, canUnpublish: status !== 'ciorna', at: a.createdAt.getTime() }
    }),
    ...books.map(b => ({ kind: 'book' as const, id: b.id, type: BOOK_TYPES[b.type] ?? ('rugaciune' as DraftType), title: b.titleRo, status: 'publicat' as PostStatus, date: b.createdAt.toISOString(), url: `/carti/${b.slug}`, cover: b.imageUrl, canUnpublish: false, at: b.createdAt.getTime() })),
    ...anunturi.map(a => {
      const status = anuntStatus(a, now)
      return { kind: 'anunt' as const, id: a.id, type: 'anunt' as DraftType, title: a.titlu, status, date: a.createdAt.toISOString(), url: null, cover: null, canUnpublish: a.activ, at: a.createdAt.getTime() }
    }),
  ]
  return all.sort((a, b) => b.at - a.at).slice(0, limit).map(p => { const { at, ...rest } = p; void at; return rest })
}

/** Depublicare: articolul devine ciornă; anunțul se dezactivează. Cărțile nu au stare de publicare. */
export async function unpublishPost(kind: string, id: string) {
  if (kind === 'article') {
    const r = await prisma.article.updateMany({ where: { id }, data: { published: false, publishedAt: null } })
    if (r.count !== 1) throw new ContentError(404, 'Postarea nu a fost găsită.')
    return
  }
  if (kind === 'anunt') {
    try { await updateAnunt(id, { activ: false }) } catch (e) {
      if ((e as { code?: string }).code === 'P2025') throw new ContentError(404, 'Anunțul nu a fost găsit.')
      throw e
    }
    return
  }
  throw new ContentError(400, 'Rugăciunile și acatistele nu au stare de publicare; se pot doar șterge.')
}

/**
 * Ștergere definitivă, ca butonul „Șterge” din admin-ul de pe calculator; la articole se scot și legăturile galeriei.
 * Fișierele rămân în Storage (pot fi folosite și în alte postări).
 */
export async function deletePost(kind: string, id: string) {
  let count: number
  if (kind === 'article') {
    const [, r] = await prisma.$transaction([
      prisma.mediaItem.deleteMany({ where: { entityType: 'article', entityId: id } }),
      prisma.article.deleteMany({ where: { id } }),
    ])
    count = r.count
  } else if (kind === 'book') count = (await prisma.libraryBook.deleteMany({ where: { id } })).count
  else if (kind === 'anunt') count = (await prisma.anunt.deleteMany({ where: { id } })).count
  else throw new ContentError(400, 'Tip de postare necunoscut.')
  if (count !== 1) throw new ContentError(404, 'Postarea nu a fost găsită (poate e deja ștearsă).')
}

const videosOf = (urls: string[]): DraftVideo[] => urls.map((url, i) => ({ id: `v${i}`, url, name: `Video ${i + 1}`, size: null }))

const photo = (id: string, url: string, thumb: string | null, w: number | null, h: number | null, seq: number): DraftPhoto =>
  ({ id, url, thumbnailUrl: thumb, width: w, height: h, takenAt: null, lastModified: null, seq, name: '' })

/** Ciornă pornită dintr-o postare existentă („editare rapidă”). */
export async function draftFromPost(kind: string, id: string, clientId: string): Promise<DraftDoc> {
  if (kind === 'article') {
    const a = await prisma.article.findUnique({ where: { id } })
    if (!a) throw new ContentError(404, 'Postarea nu a fost găsită.')
    const items = await prisma.mediaItem.findMany({ where: { entityType: 'article', entityId: id }, orderBy: { order: 'asc' } })
    const photos = items.map((m, i) => photo(m.id, m.url, m.thumbnailUrl, m.width, m.height, i))
    const coverId = photos.find(p => p.url === a.imageUrl)?.id ?? null
    const body = splitVideos(a.contentRo)
    const simple = isSimpleHtml(body.html)
    const type: DraftType = a.category && /eveniment/i.test(a.category) ? 'stire' : 'articol'
    return {
      clientId, type, title: a.titleRo, rev: 1, targetId: id,
      payload: {
        ...emptyPayload(type), text: simple ? htmlToText(body.html) : '', textLocked: !simple, photos, coverId, videos: videosOf(body.videos),
        date: a.published && a.publishedAt ? utcToChisinauLocalInputValue(a.publishedAt).slice(0, 10) : null,
        category: a.category ?? '', scheduleAt: a.scheduledFor && a.scheduledFor > new Date() ? utcToChisinauLocalInputValue(a.scheduledFor) : null,
      },
    }
  }
  if (kind === 'book') {
    const b = await prisma.libraryBook.findUnique({ where: { id } })
    if (!b) throw new ContentError(404, 'Postarea nu a fost găsită.')
    const urls = [...(b.imageUrl ? [b.imageUrl] : []), ...b.galleryUrls.filter(u => u !== b.imageUrl)]
    const photos = urls.map((u, i) => photo(`b${i}`, u, null, null, null, i))
    const body = splitVideos(b.contentRo)
    const simple = isSimpleHtml(body.html)
    const type = BOOK_TYPES[b.type] ?? 'rugaciune'
    return {
      clientId, type, title: b.titleRo, rev: 1, targetId: id,
      payload: { ...emptyPayload(type), text: simple ? htmlToText(body.html) : '', textLocked: !simple, photos, videos: videosOf(body.videos), coverId: photos[0]?.id ?? null },
    }
  }
  if (kind === 'anunt') {
    const a = await prisma.anunt.findUnique({ where: { id } })
    if (!a) throw new ContentError(404, 'Anunțul nu a fost găsit.')
    return {
      clientId, type: 'anunt', title: a.titlu, rev: 1, targetId: id,
      payload: { ...emptyPayload('anunt'), text: a.mesaj, zileAfisare: a.zileAfisare, scheduleAt: a.dataStart.toISOString().slice(0, 10) },
    }
  }
  throw new ContentError(400, 'Tip de postare necunoscut.')
}

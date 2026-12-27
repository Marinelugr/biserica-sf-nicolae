import { prisma } from '@/lib/prisma'
import { ContentError } from '@/lib/content/errors'
import { createArticle, updateArticle, uniqueArticleSlug } from '@/lib/content/articles.server'
import { createBook, updateBook } from '@/lib/content/books.server'
import { createAnunt, updateAnunt } from '@/lib/content/anunturi.server'
import { appendGallery, isOurStorageUrl, replaceGallery } from '@/lib/content/gallery.server'
import { chisinauLocalToUTC, utcToChisinauLocalInputValue } from '@/lib/chisinauTime'
import { coverOf, GALLERIES, sanitizeDraft, type DraftDoc } from './draft'
import { splitVideos, textToHtml, videosHtml } from './text'
import { findAsset, forCollection } from '@/lib/sign/assets.server'
import type { SignCollection } from '@/lib/sign/collections'
import { deleteDraft } from './drafts.server'

export type PublishAction = 'publish' | 'schedule' | 'draft'

export interface PublishResult { kind: 'article' | 'book' | 'anunt' | 'gallery'; id: string; url: string | null; status: 'publicat' | 'programat' | 'ciorna' }

const BOOK_TYPE = { rugaciune: 'RUGACIUNE', acatist: 'ACATIST' } as const

function checkCommon(d: DraftDoc, action: PublishAction, keepUrls: ReadonlySet<string>) {
  if (d.type === 'galerie') {
    if (!d.payload.gallery) throw new ContentError(400, 'Alege galeria.')
    if (!d.payload.photos.length) throw new ContentError(400, 'Alege cel puțin o poză.')
  } else if (!d.title.trim()) throw new ContentError(400, 'Scrie un titlu.')
  if (!d.payload.textLocked && !d.payload.text.trim() && d.type !== 'stire' && d.type !== 'galerie') throw new ContentError(400, 'Scrie textul.')
  if (action === 'schedule') {
    if (!d.payload.scheduleAt) throw new ContentError(400, 'Alege data și ora programării.')
    const when = d.type === 'anunt' ? Date.parse(`${d.payload.scheduleAt.slice(0, 10)}T23:59:59Z`) : chisinauLocalToUTC(d.payload.scheduleAt).getTime()
    if (!(when > Date.now())) throw new ContentError(400, 'Data programării trebuie să fie în viitor.')
  }
  const ok = (u: string) => isOurStorageUrl(u) || keepUrls.has(u)
  if (!d.payload.photos.every(p => ok(p.url) && (!p.thumbnailUrl || ok(p.thumbnailUrl)))) throw new ContentError(400, 'O poză nu vine din biblioteca site-ului. Încarc-o din nou.')
  if (!d.payload.videos.every(v => keepUrls.has(v.url) || (isOurStorageUrl(v.url) && v.url.includes('/video/')))) throw new ContentError(400, 'Un videoclip nu vine din biblioteca site-ului. Încarcă-l din nou.')
}

const localDay = (d: Date) => utcToChisinauLocalInputValue(d).slice(0, 10)

/**
 * Data afișată a unui articol publicat acum: la editare rămâne cea veche (cu ora ei) dacă nu a fost schimbată;
 * ziua de azi = momentul publicării; altă zi din trecut = ora 12:00.
 */
export function publishedAtFor(date: string | null, existing: Date | null, now = new Date()): Date {
  if (!date) return existing ?? now
  if (existing && localDay(existing) === date) return existing
  const today = localDay(now)
  if (date > today) throw new ContentError(400, 'Data e în viitor. Folosește „Programează”.')
  return date === today ? now : chisinauLocalToUTC(`${date}T12:00`)
}

/** Textul salvat pe site: cel scris (sau cel de pe calculator, neatins) + videoclipurile la sfârșit. */
function contentOf(d: DraftDoc, existing: string | undefined): string {
  const p = d.payload
  return (p.textLocked && existing !== undefined ? splitVideos(existing).html : textToHtml(p.text)) + videosHtml(p.videos.map(v => v.url))
}

/**
 * Id fix pentru postările noi, din id-ul ciornei: dacă răspunsul s-a pierdut pe o rețea slabă și telefonul trimite
 * din nou, se actualizează aceeași postare, nu se creează a doua.
 */
const postId = (clientId: string) => `tel-${clientId}`.slice(0, 64)

async function createOnce<T>(find: () => Promise<T | null>, create: () => Promise<T>, update: () => Promise<T>): Promise<T> {
  if (await find()) return update()
  try { return await create() } catch (e) {
    if (await find()) return update() // altă cerere cu aceeași ciornă a creat-o între timp
    throw e
  }
}

/** Adresele deja folosite de postarea editată (galerii vechi pot avea alte adrese): rămân permise. */
async function existingUrls(d: DraftDoc): Promise<Set<string>> {
  if (!d.targetId) return new Set()
  if (d.type === 'stire' || d.type === 'articol') {
    const [a, items] = await Promise.all([
      prisma.article.findUnique({ where: { id: d.targetId }, select: { imageUrl: true, contentRo: true } }),
      prisma.mediaItem.findMany({ where: { entityType: 'article', entityId: d.targetId }, select: { url: true, thumbnailUrl: true } }),
    ])
    return new Set([a?.imageUrl, ...items.flatMap(m => [m.url, m.thumbnailUrl]), ...splitVideos(a?.contentRo ?? '').videos].filter((u): u is string => !!u))
  }
  if (d.type === 'rugaciune' || d.type === 'acatist') {
    const b = await prisma.libraryBook.findUnique({ where: { id: d.targetId }, select: { imageUrl: true, galleryUrls: true, contentRo: true } })
    return new Set([b?.imageUrl, ...(b?.galleryUrls ?? []), ...splitVideos(b?.contentRo ?? '').videos].filter((u): u is string => !!u))
  }
  return new Set()
}

/** Adresa pozei potrivite pentru locul ei (coperta de carte are altă regulă de semn decât galeria). */
async function urlFor(url: string, collection: SignCollection): Promise<string> {
  const asset = await findAsset(url)
  return asset ? (await forCollection(asset, collection)).publicUrl : url
}

/**
 * Publică / programează / salvează pe site o ciornă de pe telefon, prin aceleași servicii ca admin-ul de pe calculator
 * (aceeași validare, același slug, aceeași galerie). La succes, ciorna de pe telefon se șterge.
 */
export async function publishDraft(userId: string, clientId: string, input: unknown, action: PublishAction): Promise<PublishResult> {
  let d: DraftDoc
  try { d = sanitizeDraft(input, clientId) } catch (e) { throw new ContentError(400, (e as Error).message) }
  if (!['publish', 'schedule', 'draft'].includes(action)) throw new ContentError(400, 'Acțiune necunoscută.')
  checkCommon(d, action, await existingUrls(d))
  const p = d.payload
  const cover = coverOf(p)
  const id = postId(clientId)
  let result: PublishResult

  if (d.type === 'galerie') {
    if (action !== 'publish') throw new ContentError(400, 'Pozele din galerie se publică direct.')
    const g = GALLERIES[p.gallery!]
    const entityId = g.entityId ?? (await prisma.priest.findFirst({ select: { id: true } }))?.id
    if (!entityId) throw new ContentError(400, 'Completează întâi pagina parohului, din admin-ul complet.')
    await appendGallery(p.photos, g.entityType, entityId, { max: g.max, ids: p.photos.map(ph => `${clientId}-${ph.id}`) })
    result = { kind: 'gallery', id: p.gallery!, url: g.url, status: 'publicat' }
  } else if (d.type === 'stire' || d.type === 'articol') {
    const existing = await prisma.article.findUnique({ where: { id: d.targetId ?? id } })
    if (d.targetId && !existing) throw new ContentError(404, 'Postarea editată nu mai există.')
    const input = {
      titleRo: d.title.trim(),
      slug: existing?.slug ?? await uniqueArticleSlug(d.title),
      category: p.category || (d.type === 'stire' ? 'Evenimente' : ''),
      imageUrl: cover?.url ?? '',
      published: action !== 'draft',
      scheduledFor: action === 'schedule' ? p.scheduleAt : '',
      contentRo: contentOf(d, existing?.contentRo),
      seoKeywords: existing?.seoKeywords ?? '',
    }
    const publishedAt = action === 'publish' ? publishedAtFor(p.date, existing?.publishedAt ?? null) : undefined
    const a = existing ? await updateArticle(existing.id, input, { publishedAt }) : await createOnce(
      () => prisma.article.findUnique({ where: { id } }),
      () => createArticle(input, { id, publishedAt }),
      () => updateArticle(id, input, { publishedAt }),
    )
    await replaceGallery(p.photos.map(ph => ({ url: ph.url, thumbnailUrl: ph.thumbnailUrl, width: ph.width, height: ph.height })), 'article', a.id)
    const status = action === 'draft' ? 'ciorna' : action === 'schedule' ? 'programat' : 'publicat'
    result = { kind: 'article', id: a.id, url: status === 'publicat' ? `/stiri/${a.slug}` : null, status }
  } else if (d.type === 'rugaciune' || d.type === 'acatist') {
    if (action !== 'publish') throw new ContentError(400, 'Rugăciunile și acatistele se publică direct (Biblioteca nu are ciorne sau programare). Ciorna rămâne pe telefon.')
    const existing = await prisma.libraryBook.findUnique({ where: { id: d.targetId ?? id } })
    if (d.targetId && !existing) throw new ContentError(404, 'Postarea editată nu mai există.')
    const galleryUrls: string[] = []
    for (const ph of p.photos) if (ph.id !== cover?.id) galleryUrls.push(await urlFor(ph.url, 'content'))
    const input = {
      titleRo: d.title.trim(),
      type: existing?.type ?? BOOK_TYPE[d.type],
      categoryId: existing?.categoryId ?? '',
      contentRo: contentOf(d, existing?.contentRo),
      author: existing?.author ?? '', source: existing?.source ?? '',
      imageUrl: cover ? await urlFor(cover.url, 'book-cover') : '',
      galleryUrls,
      videoUrl: existing?.videoUrl ?? '', videoTitle: existing?.videoTitle ?? '', seoKeywords: existing?.seoKeywords ?? '',
    }
    const b = existing ? await updateBook(existing.id, input) : await createOnce(
      () => prisma.libraryBook.findUnique({ where: { id }, include: { category: { select: { id: true, name: true, emoji: true, color: true } } } }),
      () => createBook(input, { id }),
      () => updateBook(id, input),
    )
    result = { kind: 'book', id: b.id, url: `/carti/${b.slug}`, status: 'publicat' }
  } else {
    const today = new Date().toISOString().slice(0, 10)
    const body = {
      titlu: d.title, mesaj: p.text, zileAfisare: p.zileAfisare,
      dataStart: action === 'schedule' ? p.scheduleAt!.slice(0, 10) : today,
      activ: action !== 'draft',
    }
    const exists = await prisma.anunt.findUnique({ where: { id: d.targetId ?? id }, select: { id: true } })
    if (d.targetId && !exists) throw new ContentError(404, 'Anunțul editat nu mai există.')
    const a = exists ? await updateAnunt(exists.id, body) : await createOnce(
      () => prisma.anunt.findUnique({ where: { id } }),
      () => createAnunt(body, { id }),
      () => updateAnunt(id, body),
    )
    result = { kind: 'anunt', id: a.id, url: action === 'publish' ? '/' : null, status: action === 'draft' ? 'ciorna' : action === 'schedule' ? 'programat' : 'publicat' }
  }

  await deleteDraft(userId, clientId)
  return result
}

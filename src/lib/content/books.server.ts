import { prisma } from '@/lib/prisma'
import { normalizeSeoKeywords } from '@/lib/seo'
import { ContentError } from './errors'
import { slugifyTitle } from './slug'

// Cărțile din Bibliotecă (inclusiv rugăciuni și acatiste), comune pentru /api/admin/carti și aplicația de pe telefon.

export interface BookInput {
  titleRo?: unknown; type?: unknown; categoryId?: unknown; contentRo?: unknown; author?: unknown; source?: unknown
  imageUrl?: unknown; galleryUrls?: unknown; videoUrl?: unknown; videoTitle?: unknown; seoKeywords?: unknown
}

const str = (v: unknown) => (typeof v === 'string' ? v : '')
const BOOK_INCLUDE = { category: { select: { id: true, name: true, emoji: true, color: true } } } as const

function bookData(input: BookInput) {
  return {
    titleRo: str(input.titleRo),
    type: str(input.type),
    categoryId: str(input.categoryId) || null,
    contentRo: str(input.contentRo),
    author: str(input.author) || null,
    source: str(input.source) || null,
    imageUrl: str(input.imageUrl) || null,
    galleryUrls: Array.isArray(input.galleryUrls) ? input.galleryUrls.filter((u): u is string => typeof u === 'string') : [],
    videoUrl: str(input.videoUrl) || null,
    videoTitle: str(input.videoTitle) || null,
    seoKeywords: normalizeSeoKeywords(input.seoKeywords as string | undefined),
  }
}

export async function createBook(input: BookInput, opts: { id?: string } = {}) {
  if (!input.titleRo || !input.type) throw new ContentError(400, 'Titlul și tipul sunt obligatorii')
  let slug = slugifyTitle(str(input.titleRo))
  const exists = await prisma.libraryBook.findUnique({ where: { slug } })
  if (exists) slug = `${slug}-${Date.now()}`
  return prisma.libraryBook.create({ data: { ...bookData(input), slug, ...(opts.id ? { id: opts.id } : {}) }, include: BOOK_INCLUDE })
}

export async function updateBook(id: string, input: BookInput) {
  return prisma.libraryBook.update({ where: { id }, data: bookData(input), include: BOOK_INCLUDE })
}

import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { chisinauLocalToUTC } from '@/lib/chisinauTime'
import { normalizeSeoKeywords } from '@/lib/seo'
import { ContentError } from './errors'
import { slugifyTitle } from './slug'

// Logica articolelor (știri), comună pentru /api/admin/stiri (calculator) și /api/admin/mobil (telefon).

export interface ArticleInput {
  titleRo?: unknown
  slug?: unknown
  category?: unknown
  imageUrl?: unknown
  published?: unknown
  /** Ora locală Chișinău, „YYYY-MM-DDTHH:mm” (ca input-ul datetime-local) */
  scheduledFor?: unknown
  contentRo?: unknown
  seoKeywords?: unknown
}

const str = (v: unknown) => (typeof v === 'string' ? v : '')

/** Exact transformările de până acum din rutele /api/admin/stiri. */
export function articleData(input: ArticleInput) {
  const published = !!input.published
  return {
    titleRo: str(input.titleRo),
    slug: str(input.slug),
    category: str(input.category) || null,
    imageUrl: str(input.imageUrl) || null,
    published,
    publishedAt: published ? new Date() : null,
    scheduledFor: input.scheduledFor ? chisinauLocalToUTC(str(input.scheduledFor)) : null,
    contentRo: str(input.contentRo),
    seoKeywords: normalizeSeoKeywords(input.seoKeywords as string | undefined),
  } satisfies Prisma.ArticleUncheckedCreateInput
}

export async function createArticle(input: ArticleInput) {
  if (!input.titleRo || !input.slug) throw new ContentError(400, 'Titlul și slug-ul sunt obligatorii')
  try {
    return await prisma.article.create({ data: articleData(input) })
  } catch (err) {
    if ((err as { code?: string }).code === 'P2002') throw new ContentError(409, 'Slug-ul există deja')
    throw err
  }
}

export async function updateArticle(id: string, input: ArticleInput) {
  return prisma.article.update({ where: { id }, data: articleData(input) })
}

/** Slug liber pentru un titlu: „titlu”, apoi „titlu-2”, „titlu-3”… (fără să schimbe slug-ul articolului editat). */
export async function uniqueArticleSlug(title: string, exceptId?: string): Promise<string> {
  const base = slugifyTitle(title).slice(0, 120).replace(/-+$/, '') || 'stire'
  for (let n = 1; n < 50; n++) {
    const slug = n === 1 ? base : `${base}-${n}`
    const hit = await prisma.article.findUnique({ where: { slug }, select: { id: true } })
    if (!hit || hit.id === exceptId) return slug
  }
  return `${base}-${Date.now()}`
}

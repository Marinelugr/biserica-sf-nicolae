// Citirile publice pentru „Programe de rugăciune”, păstrate în cache-ul Next și invalidate din admin.
import { revalidateTag, unstable_cache } from 'next/cache'
import { prisma } from '@/lib/prisma'
import { normalizeDiacritics } from './labels'
import type { ItemKind, ProgramGroup } from './meta'

export const PRAYER_TAG = 'prayer-programs'
/** Plasă de siguranță: în cel mult atât (s) o modificare ajunge și în celelalte procese Passenger. */
const REVALIDATE_SECONDS = 300

export interface PublicItem {
  id: string
  kind: ItemKind
  label: string
  frequency: string | null
  rotates: boolean
  /** /carti/<slug> dacă e legat la bibliotecă */
  href: string | null
}

export interface PublicProgram {
  id: string
  slug: string
  title: string
  group: ProgramGroup
  intro: string | null
  durationDays: number
  acatistRotation: boolean
  updatedAt: string
  items: PublicItem[]
}

export type ProgramSummary = Omit<PublicProgram, 'items'> & { itemCount: number; labels: string[] }

const itemSelect = {
  id: true, kind: true, label: true, frequency: true, rotates: true,
  linkedContent: { select: { slug: true } },
} as const

function toPublic(p: {
  id: string; slug: string; title: string; group: ProgramGroup; intro: string | null; durationDays: number; acatistRotation: boolean; updatedAt: Date
  items: { id: string; kind: ItemKind; label: string; frequency: string | null; rotates: boolean; linkedContent: { slug: string } | null }[]
}): PublicProgram {
  return {
    id: p.id, slug: p.slug, title: normalizeDiacritics(p.title), group: p.group, intro: p.intro ? normalizeDiacritics(p.intro) : null,
    durationDays: p.durationDays, acatistRotation: p.acatistRotation, updatedAt: p.updatedAt.toISOString(),
    items: p.items.map(i => ({
      id: i.id, kind: i.kind, label: normalizeDiacritics(i.label), frequency: i.frequency ? normalizeDiacritics(i.frequency) : null,
      rotates: i.rotates, href: i.linkedContent ? `/carti/${i.linkedContent.slug}` : null,
    })),
  }
}

/** Toate programele publicate (grupă, ordine). Null = baza nu răspunde. */
export const listPublishedPrograms = unstable_cache(async (): Promise<ProgramSummary[] | null> => {
  try {
    const rows = await prisma.prayerProgram.findMany({
      where: { published: true },
      orderBy: [{ order: 'asc' }, { title: 'asc' }],
      select: {
        id: true, slug: true, title: true, group: true, intro: true, durationDays: true, acatistRotation: true, updatedAt: true,
        items: { select: itemSelect, orderBy: { order: 'asc' } },
      },
    })
    return rows.map(r => {
      const { items, ...rest } = toPublic(r)
      return { ...rest, itemCount: items.length, labels: items.map(i => i.label) }
    })
  } catch {
    return null
  }
}, ['prayer-programs-list-v1'], { tags: [PRAYER_TAG], revalidate: REVALIDATE_SECONDS })

const getProgramCached = unstable_cache(async (slug: string): Promise<PublicProgram | null> => {
  const p = await prisma.prayerProgram.findFirst({
    where: { slug, published: true },
    select: {
      id: true, slug: true, title: true, group: true, intro: true, durationDays: true, acatistRotation: true, updatedAt: true,
      items: { select: itemSelect, orderBy: { order: 'asc' } },
    },
  })
  return p ? toPublic(p) : null
}, ['prayer-program-v1'], { tags: [PRAYER_TAG], revalidate: REVALIDATE_SECONDS })

const SLUG_RE = /^[a-z0-9-]{1,120}$/

export async function getPublishedProgram(slug: string): Promise<PublicProgram | null> {
  if (!SLUG_RE.test(slug)) return null
  return getProgramCached(slug)
}

/** Apelat după orice modificare din admin. */
export function revalidatePrayerPrograms() {
  revalidateTag(PRAYER_TAG, { expire: 0 })
}

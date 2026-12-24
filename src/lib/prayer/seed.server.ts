// Seed idempotent pentru „Programe de rugăciune”. Rulat de mai multe ori: nu dublează nimic și nu
// suprascrie ce s-a schimbat în admin (un program existent își păstrează câmpurile și elementele).
import type { PrismaClient } from '@prisma/client'
import { matchBook, type BookRef } from './match'
import { LINKABLE_KINDS } from './meta'
import { SEED_PROGRAMS, type SeedItem } from './seedData'

export interface SeedLinkRow { program: string; label: string; status: 'linked' | 'none' | 'ambiguous'; book?: string; candidates?: string[] }

export interface SeedReport {
  programsCreated: number
  programsExisting: number
  itemsCreated: number
  linksAdded: number
  /** Toate elementele care se pot lega (acatiste, paraclis, canon), cu rezultatul potrivirii */
  links: SeedLinkRow[]
}

function linkFor(item: Pick<SeedItem, 'kind' | 'label'>, books: BookRef[]) {
  return matchBook(item.kind, item.label, books)
}

/** Doar potrivirea, fără scriere (merge și pe o bază fără tabelele noi). */
export function previewLinks(books: BookRef[]): SeedLinkRow[] {
  const rows: SeedLinkRow[] = []
  for (const p of SEED_PROGRAMS) {
    for (const it of p.items) {
      if (!LINKABLE_KINDS.includes(it.kind)) continue
      const m = linkFor(it, books)
      rows.push({
        program: p.title, label: it.label, status: m.status,
        ...(m.status === 'linked' ? { book: m.book.slug } : {}),
        ...(m.status === 'ambiguous' ? { candidates: m.candidates.map(c => c.slug) } : {}),
      })
    }
  }
  return rows
}

export async function seedPrayerPrograms(prisma: PrismaClient): Promise<SeedReport> {
  const books: BookRef[] = await prisma.libraryBook.findMany({ select: { id: true, slug: true, titleRo: true } })
  const report: SeedReport = { programsCreated: 0, programsExisting: 0, itemsCreated: 0, linksAdded: 0, links: [] }

  for (const [index, p] of SEED_PROGRAMS.entries()) {
    await prisma.$transaction(async tx => {
      let program = await tx.prayerProgram.findUnique({ where: { slug: p.slug }, select: { id: true, _count: { select: { items: true } } } })
      if (!program) {
        const created = await tx.prayerProgram.create({
          data: { slug: p.slug, title: p.title, group: p.group, durationDays: 40, acatistRotation: true, order: (index + 1) * 10, published: true },
          select: { id: true },
        })
        program = { id: created.id, _count: { items: 0 } }
        report.programsCreated++
      } else {
        report.programsExisting++
      }

      if (program._count.items === 0) {
        for (const [order, it] of p.items.entries()) {
          const m = LINKABLE_KINDS.includes(it.kind) ? linkFor(it, books) : null
          await tx.prayerProgramItem.create({
            data: {
              programId: program.id, order, kind: it.kind, label: it.label, frequency: it.frequency ?? null,
              rotates: it.rotates, note: it.note ?? null, linkedContentId: m?.status === 'linked' ? m.book.id : null,
            },
          })
          report.itemsCreated++
          if (m?.status === 'linked') report.linksAdded++
        }
      } else {
        // Program existent: se încearcă doar legarea elementelor rămase fără legătură.
        const open = await tx.prayerProgramItem.findMany({
          where: { programId: program.id, linkedContentId: null, kind: { in: [...LINKABLE_KINDS] } },
          select: { id: true, kind: true, label: true },
        })
        for (const it of open) {
          const m = linkFor(it, books)
          if (m.status === 'linked') {
            await tx.prayerProgramItem.update({ where: { id: it.id }, data: { linkedContentId: m.book.id } })
            report.linksAdded++
          }
        }
      }
    })
  }

  // Raportul de legături, din starea finală a bazei
  const items = await prisma.prayerProgramItem.findMany({
    where: { kind: { in: [...LINKABLE_KINDS] }, program: { slug: { in: SEED_PROGRAMS.map(p => p.slug) } } },
    select: { label: true, kind: true, linkedContent: { select: { slug: true } }, program: { select: { title: true, order: true } }, order: true },
    orderBy: [{ program: { order: 'asc' } }, { order: 'asc' }],
  })
  report.links = items.map(it => {
    if (it.linkedContent) return { program: it.program.title, label: it.label, status: 'linked' as const, book: it.linkedContent.slug }
    const m = linkFor(it, books)
    return { program: it.program.title, label: it.label, status: m.status === 'ambiguous' ? 'ambiguous' as const : 'none' as const,
      ...(m.status === 'ambiguous' ? { candidates: m.candidates.map(c => c.slug) } : {}) }
  })
  return report
}

/**
 * Seed „Programe de rugăciune” (20 de programe din foile parohiei). Idempotent: se poate rula de mai multe ori.
 *
 *   npm run db:seed:programe              → scrie în baza din DATABASE_URL (tabelele trebuie să existe)
 *   npm run db:seed:programe -- --dry-run → doar arată ce s-ar lega din bibliotecă; nu scrie nimic
 *
 * Vezi docs/programe-rugaciune.md.
 */
import 'dotenv/config'
import { Pool } from 'pg'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { previewLinks, seedPrayerPrograms, type SeedLinkRow } from '../src/lib/prayer/seed.server'

function printLinks(rows: SeedLinkRow[]) {
  const linked = rows.filter(r => r.status === 'linked')
  const open = rows.filter(r => r.status !== 'linked')
  console.log(`\nLegate automat: ${linked.length} din ${rows.length} elemente care au text în bibliotecă`)
  for (const r of linked) console.log(`  ✓ ${r.program}: ${r.label} → /carti/${r.book}`)
  console.log(`\nDe legat: ${open.length}`)
  for (const r of open) console.log(`  · ${r.program}: ${r.label}${r.candidates ? ` (mai multe potriviri: ${r.candidates.join(', ')})` : ''}`)
}

async function main() {
  const dryRun = process.argv.includes('--dry-run')
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 })
  const prisma = new PrismaClient({ adapter: new PrismaPg(pool) })
  try {
    if (dryRun) {
      const books = await prisma.libraryBook.findMany({ select: { id: true, slug: true, titleRo: true } })
      console.log(`Simulare (nu se scrie nimic). Texte în bibliotecă: ${books.length}`)
      printLinks(previewLinks(books))
      return
    }
    const r = await seedPrayerPrograms(prisma)
    console.log(`Programe create: ${r.programsCreated}, existente: ${r.programsExisting}; elemente create: ${r.itemsCreated}; legături noi: ${r.linksAdded}`)
    printLinks(r.links)
  } finally {
    await prisma.$disconnect()
    await pool.end()
  }
}

main().catch(e => { console.error(e instanceof Error ? e.message : e); process.exit(1) })

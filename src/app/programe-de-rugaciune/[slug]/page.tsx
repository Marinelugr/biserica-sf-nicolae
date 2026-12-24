import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import PageShell from '@/components/shell/PageShell'
import PageHead from '@/components/shell/PageHead'
import ProgramTracker from '@/components/programe/ProgramTracker'
import ProgramActions, { PrintPortal } from '@/components/programe/ProgramActions'
import { getPublishedProgram, type PublicProgram } from '@/lib/prayer/queries.server'
import { countLabel, describeProgram, GROUP_META, jsonLd, KIND_LABEL, programOgPath, programPath, PROGRAMS_PATH, rotationNotice } from '@/lib/prayer/meta'
import { SITE_HOST, SITE_URL } from '@/lib/site'
import { pageUrl } from '@/lib/i18n/server'
import '../programe.css'

export const dynamic = 'force-dynamic'

type Props = { params: Promise<{ slug: string }> }

function metaDescription(p: PublicProgram): string {
  const base = `Program de rugăciune „${p.title}”: ${describeProgram(null, p.items.map(i => i.label))}.`
  return p.acatistRotation ? `${base} ${rotationNotice(p.durationDays)}.` : base
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = await getPublishedProgram((await params).slug)
  if (!p) return { title: 'Program negăsit', robots: { index: false } }
  const url = `${SITE_URL}${programPath(p.slug)}`
  const title = `${p.title} — program de rugăciune`
  const description = metaDescription(p)
  const image = `${SITE_URL}${programOgPath(p.slug, p.updatedAt)}`
  return {
    title, description,
    alternates: { canonical: url },
    openGraph: { title, description, url: await pageUrl(programPath(p.slug)), type: 'article', locale: 'ro_RO', siteName: 'Biserica Sfântul Ierarh Nicolae', images: [{ url: image, width: 1200, height: 630, alt: `${p.title} — program de rugăciune` }] },
    twitter: { card: 'summary_large_image', title, description, images: [image] },
  }
}

function ItemLine({ it }: { it: PublicProgram['items'][number] }) {
  return (
    <li className="pp-item" data-kind={it.kind}>
      <span className="pp-bullet" aria-hidden="true" />
      <span className="pp-item-body">
        {it.href ? (
          <Link href={it.href} className="pp-item-label pp-link">{it.label}</Link>
        ) : (
          <span className="pp-item-label">{it.label}</span>
        )}
        <span className="pp-item-meta">
          <span className="pp-kind">{KIND_LABEL[it.kind]}</span>
          {it.frequency && <span className="pp-freq">{it.frequency}</span>}
          {it.rotates && <span className="pp-rot">în rotație</span>}
        </span>
      </span>
    </li>
  )
}

export default async function ProgramPage({ params }: Props) {
  const p = await getPublishedProgram((await params).slug)
  if (!p) notFound()
  const url = `${SITE_URL}${programPath(p.slug)}`
  const ld = {
    '@context': 'https://schema.org', '@type': 'WebPage', name: `${p.title} — program de rugăciune`, description: metaDescription(p), url, inLanguage: 'ro',
    dateModified: p.updatedAt,
    breadcrumb: { '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Acasă', item: SITE_URL },
      { '@type': 'ListItem', position: 2, name: 'Programe de rugăciune', item: `${SITE_URL}${PROGRAMS_PATH}` },
      { '@type': 'ListItem', position: 3, name: p.title, item: url },
    ] },
    mainEntity: { '@type': 'ItemList', name: p.title, numberOfItems: p.items.length, itemListOrder: 'https://schema.org/ItemListOrderAscending',
      itemListElement: p.items.map((it, i) => ({ '@type': 'ListItem', position: i + 1, name: it.frequency ? `${it.label} (${it.frequency})` : it.label, ...(it.href ? { url: `${SITE_URL}${it.href}` } : {}) })) },
  }

  return (
    <PageShell aside="compact">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(ld) }} />
      <article className="flex flex-col gap-5 pp-page">
        <PageHead
          sec="rugaciune" size="m"
          eyebrow={GROUP_META[p.group].label}
          title={p.title}
          crumbs={[{ href: '/', label: 'Acasă' }, { href: PROGRAMS_PATH, label: 'Programe de rugăciune' }, { label: p.title }]}
          lead={p.intro ? <span className="pp-intro">{p.intro}</span> : undefined}
        />

        <section className="card" aria-labelledby="pp-list-title">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2 id="pp-list-title" className="h-s">Ce se citește</h2>
            <span className="mute text-[16px]">{countLabel(p.items.length)}</span>
          </div>
          {p.acatistRotation && <p className="pp-notice mt-3" data-testid="pp-notice">{rotationNotice(p.durationDays)}</p>}
          <ul className="pp-list mt-4" data-testid="pp-list">
            {p.items.map(it => <ItemLine key={it.id} it={it} />)}
          </ul>
        </section>

        <ProgramTracker slug={p.slug} durationDays={p.durationDays} acatistRotation={p.acatistRotation} items={p.items} />

        <ProgramActions url={url} title={p.title} />

        <p className="mute text-[16px]">
          <Link href={PROGRAMS_PATH} className="hover:text-gold">← Toate programele de rugăciune</Link>
        </p>
      </article>

      <PrintPortal>
        <div className="pp-print" data-testid="pp-print-sheet" aria-hidden="true">
          <p className="pp-print-site">{SITE_HOST}</p>
          <p className="pp-print-title">{p.title}</p>
          {p.intro && <p className="pp-print-intro">{p.intro}</p>}
          <ul>
            {p.items.map(it => <li key={it.id}>{it.label}{it.frequency ? ` — ${it.frequency}` : ''}</li>)}
          </ul>
          {p.acatistRotation && <p className="pp-print-notice">{rotationNotice(p.durationDays)}</p>}
          <p className="pp-print-url">{url}</p>
        </div>
      </PrintPortal>
    </PageShell>
  )
}

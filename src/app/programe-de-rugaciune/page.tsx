import type { Metadata } from 'next'
import PageShell from '@/components/shell/PageShell'
import PageHead from '@/components/shell/PageHead'
import ProgramBrowser, { type BrowserProgram } from '@/components/programe/ProgramBrowser'
import { listPublishedPrograms } from '@/lib/prayer/queries.server'
import { describeProgram, GROUP_META, jsonLd, programPath, PROGRAMS_PATH } from '@/lib/prayer/meta'
import { normalizeText } from '@/lib/prayer/labels'
import { SITE_URL } from '@/lib/site'
import { pageUrl } from '@/lib/i18n/server'
import './programe.css'

// Layout-ul site-ului citește antetele cererii (limbă, mod „bare”), deci paginile se randează la cerere;
// datele vin din cache (invalidat din admin), nu din bază la fiecare vizită.
export const dynamic = 'force-dynamic'

const TITLE = 'Programe de rugăciune'
const DESCRIPTION = 'Programe de rugăciune pentru fiecare nevoie: sănătate, familie, copii, serviciu, liniște. Câte un acatist pe zi, 40 de zile, cu foaie de tipărit și urmărirea zilelor.'

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: `${TITLE} — câte un acatist pe zi, 40 de zile`,
    description: DESCRIPTION,
    // Conținutul e doar în română: canonicul e mereu adresa românească.
    alternates: { canonical: `${SITE_URL}${PROGRAMS_PATH}` },
    openGraph: { title: TITLE, description: DESCRIPTION, url: await pageUrl(PROGRAMS_PATH), type: 'website', locale: 'ro_RO', siteName: 'Biserica Sfântul Ierarh Nicolae' },
  }
}

export default async function ProgramePage() {
  const programs = await listPublishedPrograms()
  const data: BrowserProgram[] = (programs ?? []).map(p => ({
    slug: p.slug, title: p.title, group: p.group, itemCount: p.itemCount, durationDays: p.durationDays, acatistRotation: p.acatistRotation,
    description: describeProgram(p.intro, p.labels),
    haystack: normalizeText([p.title, GROUP_META[p.group].label, ...p.labels].join(' ')),
  }))
  const ld = {
    '@context': 'https://schema.org', '@type': 'CollectionPage', name: TITLE, description: DESCRIPTION, url: `${SITE_URL}${PROGRAMS_PATH}`, inLanguage: 'ro',
    mainEntity: { '@type': 'ItemList', numberOfItems: data.length, itemListElement: data.map((p, i) => ({ '@type': 'ListItem', position: i + 1, name: p.title, url: `${SITE_URL}${programPath(p.slug)}` })) },
  }

  return (
    <PageShell aside="compact">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(ld) }} />
      <PageHead
        sec="rugaciune" eyebrow="Pentru fiecare nevoie" title={TITLE}
        lead="Alege cererea ta și vezi ce rugăciuni se citesc. De obicei se citește câte un acatist pe zi, timp de 40 de zile. Poți tipări foaia sau poți urmări zilele pe telefon."
      />
      {programs === null ? (
        <div className="card text-center"><p className="mute">Programele nu se pot încărca acum. Încearcă din nou peste câteva minute.</p></div>
      ) : data.length === 0 ? (
        <div className="card text-center"><p className="mute">Programele de rugăciune vor apărea aici în curând.</p></div>
      ) : (
        <ProgramBrowser programs={data} />
      )}
    </PageShell>
  )
}

import type { Metadata } from 'next'
import AppShell from '@/components/admin/mobil/AppShell'
import { appleWebApp, mobileViewport } from '@/lib/mobile/pwaMeta'
import '@/app/admin/mobil/mobil.css'

// Scheletul public al aplicației de pe telefon: același HTML pentru oricine, fără sesiune și fără date. Service worker-ul
// îl păstrează și îl arată la /admin/mobil* când nu e internet (paginile de sub login nu intră niciodată în cache).
export const metadata: Metadata = {
  title: { absolute: 'Părintele Marin – Admin' },
  manifest: '/admin/manifest.webmanifest',
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  appleWebApp,
}
export const viewport = mobileViewport

export default function AplicatiePage() {
  return (
    <div className="m-shell">
      <div className="m-app"><AppShell /></div>
    </div>
  )
}

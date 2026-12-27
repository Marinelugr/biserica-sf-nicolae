import type { Metadata } from 'next'
import KeyboardAware from '@/components/admin/mobil/KeyboardAware'
import SwRegister from '@/components/admin/mobil/SwRegister'
import { buildVersion } from '@/lib/mobile/buildVersion.server'
import { appleWebApp, mobileViewport } from '@/lib/mobile/pwaMeta'
import './mobil.css'

export const metadata: Metadata = {
  title: 'Părintele Marin – Admin',
  manifest: '/admin/manifest.webmanifest',
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  appleWebApp,
  icons: { apple: [{ url: '/admin/icons/apple-touch-icon.png', sizes: '180x180' }] },
  formatDetection: { telephone: false },
}

export const viewport = mobileViewport

export default function MobilLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="m-app">
      {children}
      <KeyboardAware />
      <SwRegister version={buildVersion()} />
    </div>
  )
}

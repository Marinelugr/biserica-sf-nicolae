import type { Metadata, Viewport } from 'next'
import SwRegister from '@/components/admin/mobil/SwRegister'
import './mobil.css'

export const metadata: Metadata = {
  title: 'Părintele Marin – Admin',
  manifest: '/admin/manifest.webmanifest',
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  appleWebApp: { capable: true, title: 'PM Admin', statusBarStyle: 'black-translucent' },
  icons: { apple: [{ url: '/admin/icons/apple-touch-icon.png', sizes: '180x180' }] },
  formatDetection: { telephone: false },
}

export const viewport: Viewport = {
  themeColor: '#0D0905',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  colorScheme: 'dark',
}

export default function MobilLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="m-app">
      {children}
      <SwRegister />
    </div>
  )
}

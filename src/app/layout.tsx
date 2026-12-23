import type { Metadata } from 'next'
import { Cormorant_Garamond, EB_Garamond } from 'next/font/google'
import './globals.css'
import Header from '@/components/layout/Header'
import Footer from '@/components/layout/Footer'
import { I18nProvider } from '@/lib/i18n/context'
import { getServerLocale, getServerT } from '@/lib/i18n/server'
import PageTransition from '@/components/PageTransition'
import ScrollToTop from '@/components/ScrollToTop'
import CookieNotice from '@/components/CookieNotice'
import { SITE_URL } from '@/lib/site'
import { siteOpenGraph } from '@/lib/openGraph'
import { headers } from 'next/headers'

// Paginile marcate de proxy (/m/*, încărcarea de pe telefon): fără header, footer, JSON-LD sau OpenGraph.
async function isBare() {
  return (await headers()).get('x-pm-bare') === '1'
}

const cormorant = Cormorant_Garamond({
  subsets: ['latin', 'latin-ext'],
  // Cormorant: 500/600/700 + italic 500/600 (next/font generează produsul
  // greutăți × stiluri; fața italic 700 e declarată, dar nu se descarcă — nu e folosită)
  weight: ['500', '600', '700'],
  style: ['normal', 'italic'],
  variable: '--font-cormorant',
  display: 'swap',
})

const ebGaramond = EB_Garamond({
  subsets: ['latin', 'latin-ext', 'cyrillic'],
  weight: ['400', '500', '600'],
  variable: '--font-eb-garamond',
  display: 'swap',
})

export async function generateMetadata(): Promise<Metadata> {
  if (await isBare()) return { robots: { index: false, follow: false }, referrer: 'no-referrer' }
  const [locale, t] = await Promise.all([getServerLocale(), getServerT()])
  const m = t.meta.site

  return {
    metadataBase: new URL(SITE_URL),
    title: {
      default: m.title,
      template: `%s | ${m.twitterTitle}`,
    },
    description: m.description,
    keywords: ['biserică ortodoxă', 'Moldova', 'Criuleni', 'Hîrtopul Mic', 'Sfântul Nicolae', 'parohie', 'biblie online'],
    manifest: '/manifest.json',
    appleWebApp: { capable: true, title: 'Sf. Nicolae', statusBarStyle: 'black-translucent' },
    openGraph: siteOpenGraph(t, locale),
    twitter: {
      card: 'summary_large_image',
      title: m.twitterTitle,
      description: m.twitterDescription,
    },
    robots: { index: true, follow: true },
    themeColor: '#0D0905',
    alternates: {
      canonical: SITE_URL,
      languages: {
        'ro': SITE_URL,
        'ro-MD': SITE_URL,
        'ru': `${SITE_URL}/ru`,
        'ru-MD': `${SITE_URL}/ru`,
        'en': `${SITE_URL}/en`,
        'x-default': SITE_URL,
      },
    },
  }
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const initialLocale = await getServerLocale()
  if (await isBare()) {
    return (
      <html lang="ro" className={`${cormorant.variable} ${ebGaramond.variable} h-full`}>
        <body className="min-h-full antialiased">{children}</body>
      </html>
    )
  }
  return (
    <html
      lang={initialLocale}
      className={`${cormorant.variable} ${ebGaramond.variable} h-full`}
      data-scroll-behavior="smooth"
    >
      <head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              '@context': 'https://schema.org',
              '@type': 'Church',
              name: 'Parohia Sfântul Ierarh Nicolae',
              alternateName: 'Biserica Sfântul Nicolae, Hîrtopul Mic',
              url: SITE_URL,
              telephone: '+373-67-306-191',
              address: {
                '@type': 'PostalAddress',
                streetAddress: 'Hîrtopul Mic',
                addressLocality: 'Raionul Criuleni',
                addressRegion: 'Criuleni',
                addressCountry: 'MD',
              },
              geo: {
                '@type': 'GeoCoordinates',
                latitude: 47.2469,
                longitude: 28.9283,
              },
              denomination: 'Eastern Orthodox',
            }),
          }}
        />
        {/* Fără JavaScript conținutul animat apare direct */}
        <noscript>
          <style>{'[data-reveal],[data-intro-text]{opacity:1!important;transform:none!important;animation:none!important}'}</style>
        </noscript>
      </head>
      <body className="min-h-full flex flex-col antialiased">
        <I18nProvider initialLocale={initialLocale}>
          <Header />
          <main className="flex-1">
            <PageTransition>{children}</PageTransition>
          </main>
          <Footer />
          <ScrollToTop />
          <CookieNotice />
        </I18nProvider>
      </body>
    </html>
  )
}

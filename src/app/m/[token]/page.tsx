import type { Metadata } from 'next'
import PhoneUploader from '@/components/media/PhoneUploader'
import { headers } from 'next/headers'
import { clientIp } from '@/lib/media/rateLimit'
import { tokenState } from '@/lib/media/inbox.server'
import { IMAGE_MAX_BYTES, videoMaxBytes } from '@/lib/media/limits'

// Pagina deschisă pe telefon din codul QR. Fără header/footer (vezi proxy + layout), fără linkuri, noindex.
// Nu afișează nimic despre cine a creat codul sau despre restul site-ului.
export const dynamic = 'force-dynamic'

export const metadata: Metadata = {
  title: { absolute: 'Trimite pe calculator' },
  robots: { index: false, follow: false, nocache: true, googleBot: { index: false, follow: false } },
  referrer: 'no-referrer',
}

const wrap: React.CSSProperties = { maxWidth: 520, margin: '0 auto', padding: '1.5rem 1.1rem 3rem', fontFamily: 'Georgia, serif', color: '#F2EBD9', minHeight: '100dvh', boxSizing: 'border-box' }

export default async function PhonePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const state = await tokenState(token, clientIp(await headers())).catch(() => 'error' as const)

  if (state !== 'active') {
    const msg = state === 'expired' ? 'Codul a expirat.'
      : state === 'revoked' ? 'Codul a fost anulat.'
        : state === 'error' ? 'Serverul nu răspunde acum.'
        : state === 'busy' ? 'Prea multe încercări.'
          : 'Codul nu este valid.'
    return (
      <div style={wrap}>
        <h1 style={{ fontSize: '1.7rem', color: '#C9A84C', margin: '0 0 1rem' }}>{msg}</h1>
        <p style={{ fontSize: '1.15rem', lineHeight: 1.6, color: '#D4C8A0' }}>
          {state === 'error' || state === 'busy'
            ? 'Încearcă din nou peste un minut.'
            : 'Pe calculator, apasă din nou „📱 De pe telefon” (sau „Generează nou”) și scanează codul QR nou.'}
        </p>
      </div>
    )
  }

  return (
    <div style={wrap}>
      <h1 style={{ fontSize: '1.7rem', color: '#C9A84C', margin: '0 0 0.4rem' }}>Trimite pe calculator</h1>
      <p style={{ fontSize: '1.1rem', lineHeight: 1.5, color: '#D4C8A0', margin: '0 0 1.25rem' }}>
        Fă o poză sau alege din galerie. Fișierele apar imediat pe calculator.
      </p>
      <PhoneUploader
        imageEndpoint={`/api/media/pairing/${token}/upload`}
        videoEndpoint={`/api/media/pairing/${token}/video`}
        imageMaxBytes={IMAGE_MAX_BYTES}
        videoMaxBytes={videoMaxBytes()}
        doneText="Gata — vezi pe calculator ✓"
        expiredText="Pe calculator, apasă „Generează nou” și scanează codul nou. Fișierele trimise deja rămân acolo."
      />
    </div>
  )
}

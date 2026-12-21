import AdminSidebar from '@/components/admin/AdminSidebar'
import PhoneUploader from '@/components/media/PhoneUploader'
import { IMAGE_MAX_BYTES, videoMaxBytes } from '@/lib/media/limits'

// Fallback permanent: adminul e logat chiar pe telefon. Fișierele ajung în „Încărcate de pe telefon”,
// vizibile în orice formular, la „🗂 Din bibliotecă”. Protejat de proxy (/admin/*) și de rutele /api/admin/*.
export const dynamic = 'force-dynamic'
export const metadata = { title: 'De pe telefon', robots: { index: false, follow: false } }

export default function AdminTelefonPage() {
  return (
    <div style={{ display: 'flex', flex: 1 }}>
      <AdminSidebar />
      <main style={{ flex: 1, padding: '1.25rem 1rem 3rem', fontFamily: 'Georgia, serif' }}>
        <div style={{ maxWidth: 520, margin: '0 auto' }}>
          <h1 style={{ color: '#C9A84C', fontSize: '1.5rem', margin: '0 0 0.4rem' }}>📱 Încarcă de pe telefon</h1>
          <p style={{ color: '#D4C8A0', fontSize: '1.05rem', lineHeight: 1.5, margin: '0 0 1.25rem' }}>
            Pozele și video-urile trimise de aici apar în orice formular din admin, la <strong>„🗂 Din bibliotecă” → Încărcate de pe telefon</strong>.
            Se păstrează 30 de zile dacă nu sunt folosite.
          </p>
          <PhoneUploader
            imageEndpoint="/api/admin/media/phone/upload"
            videoEndpoint="/api/admin/media/phone/video"
            imageMaxBytes={IMAGE_MAX_BYTES}
            videoMaxBytes={videoMaxBytes()}
            doneText="Gata ✓ — le găsești în „Din bibliotecă” din orice formular"
          />
        </div>
      </main>
    </div>
  )
}

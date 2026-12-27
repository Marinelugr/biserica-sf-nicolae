import AdminSidebar from '@/components/admin/AdminSidebar'
import LoginSecurity from '@/components/admin/LoginSecurity'
import TrustedDevices from '@/components/admin/passkey/TrustedDevices'

// Protejat de proxy (/admin/*); rutele /api/admin/passkey/* verifică din nou sesiunea.
export const dynamic = 'force-dynamic'
export const metadata = { title: 'Setări', robots: { index: false, follow: false } }

export default function AdminSetariPage() {
  return (
    <div style={{ display: 'flex', flex: 1 }}>
      <AdminSidebar />
      <main style={{ flex: 1, padding: '1.25rem 1rem 3rem', fontFamily: 'Georgia, serif' }}>
        <div style={{ maxWidth: 640, margin: '0 auto' }}>
          <h1 style={{ color: '#C9A84C', fontSize: '1.5rem', margin: '0 0 1.25rem' }}>⚙️ Setări</h1>
          <TrustedDevices />
          <LoginSecurity />
        </div>
      </main>
    </div>
  )
}

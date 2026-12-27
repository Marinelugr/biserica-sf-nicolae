import AdminSidebar from '@/components/admin/AdminSidebar'
import SignSettingsForm from '@/components/admin/media/SignSettingsForm'

export const dynamic = 'force-dynamic'
export const metadata = { title: 'Semn pe poze', robots: { index: false, follow: false } }

export default function AdminSemnPozePage() {
  return (
    <div style={{ display: 'flex', flex: 1 }}>
      <AdminSidebar />
      <main style={{ flex: 1, padding: '1.25rem 1rem 3rem', fontFamily: 'Georgia, serif' }}>
        <div style={{ maxWidth: 640, margin: '0 auto' }}>
          <h1 style={{ color: '#C9A84C', fontSize: '1.5rem', margin: '0 0 1.25rem' }}>🖋 Semn pe poze</h1>
          <SignSettingsForm />
        </div>
      </main>
    </div>
  )
}

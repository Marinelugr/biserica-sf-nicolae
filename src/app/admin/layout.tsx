import type { Metadata } from 'next'
import AdminMobileNav from '@/components/admin/AdminMobileNav'
import PasskeyOffer from '@/components/admin/passkey/PasskeyOffer'

export const metadata: Metadata = { robots: { index: false, follow: false } }

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: '#0D0905',
        zIndex: 100,
        overflowY: 'auto',
        overflowX: 'hidden',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <AdminMobileNav />
      {children}
      <PasskeyOffer />
    </div>
  )
}

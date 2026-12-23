import MobileHome from '@/components/admin/mobil/MobileHome'

// Scheletul paginii nu conține date (vin din API), ca service worker-ul să-l poată ține pentru offline.
export default function MobilPage() {
  return <MobileHome />
}

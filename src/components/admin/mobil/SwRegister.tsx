'use client'
import { useEffect } from 'react'

/**
 * Înregistrează service worker-ul aplicației (doar pentru /admin/; vezi public/admin/sw-mobil.js). Versiunea din adresă
 * se schimbă la fiecare deploy, deci worker-ul și cache-ul vechi sunt înlocuite sigur.
 */
export default function SwRegister({ version }: { version: string }) {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    navigator.serviceWorker.register(`/admin/sw-mobil.js?v=${encodeURIComponent(version)}`, { scope: '/admin/', updateViaCache: 'none' })
      .catch(() => { /* aplicația merge și fără */ })
  }, [version])
  return null
}

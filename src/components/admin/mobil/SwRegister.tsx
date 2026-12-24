'use client'
import { useEffect } from 'react'

/** Înregistrează service worker-ul aplicației (doar pentru /admin/; vezi public/admin/sw-mobil.js). */
export default function SwRegister() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    navigator.serviceWorker.register('/admin/sw-mobil.js', { scope: '/admin/' })
      .then(() => navigator.serviceWorker.ready)
      .then(reg => { if (navigator.onLine) reg.active?.postMessage('warm-shell') })
      .catch(() => { /* aplicația merge și fără */ })
  }, [])
  return null
}

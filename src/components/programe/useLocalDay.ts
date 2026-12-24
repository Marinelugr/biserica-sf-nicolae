'use client'
// Starea din localStorage și data locală de azi, ca „external stores” (fără nepotriviri la hidratare:
// pe server și la prima randare valoarea e `undefined`).
import { useSyncExternalStore } from 'react'
import { localYmd } from '@/lib/prayer/schedule'

const EVENT = 'pm-program-storage'

function readStorage(key: string): string | null {
  try { return window.localStorage.getItem(key) } catch { return null }
}

/** Scrie (sau șterge, cu null) și anunță componentele abonate. Întoarce false dacă browserul refuză. */
export function writeStorage(key: string, value: string | null): boolean {
  try {
    if (value === null) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, value)
    window.dispatchEvent(new Event(EVENT))
    return true
  } catch {
    return false
  }
}

function subscribeStorage(cb: () => void) {
  window.addEventListener('storage', cb)
  window.addEventListener(EVENT, cb)
  return () => { window.removeEventListener('storage', cb); window.removeEventListener(EVENT, cb) }
}

export function useStoredValue(key: string): string | null | undefined {
  return useSyncExternalStore(subscribeStorage, () => readStorage(key), () => undefined)
}

// Ziua se schimbă la miezul nopții locale sau când telefonul revine din fundal / își schimbă fusul orar.
function subscribeDay(cb: () => void) {
  const id = window.setInterval(cb, 30_000)
  const onVis = () => { if (document.visibilityState === 'visible') cb() }
  document.addEventListener('visibilitychange', onVis)
  window.addEventListener('focus', cb)
  return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('focus', cb) }
}

export function useToday(): string | undefined {
  return useSyncExternalStore(subscribeDay, () => localYmd(), () => undefined)
}

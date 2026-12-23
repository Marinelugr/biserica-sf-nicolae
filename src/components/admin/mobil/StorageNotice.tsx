'use client'
import { useEffect, useState } from 'react'

interface Usage { usedBytes: number; limitBytes: number; ratio: number; warn: boolean }
const mb = (b: number) => `${Math.round(b / 1024 / 1024)} MB`

/** Spațiul ocupat în Storage; avertisment de la 80%. Nu afișează nimic dacă nu se poate citi. */
export default function StorageNotice({ mode }: { mode: 'warn' | 'info' }) {
  const [usage, setUsage] = useState<Usage | null>(null)
  useEffect(() => {
    let alive = true
    fetch('/api/admin/mobil/storage', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(j => { if (alive && j?.usage) setUsage(j.usage) }).catch(() => {})
    return () => { alive = false }
  }, [])
  if (!usage || usage.warn !== (mode === 'warn')) return null
  const pct = Math.min(100, Math.round(usage.ratio * 100))
  return (
    <div className={`m-msg ${usage.warn ? 'warn' : 'ok'}`} data-testid="storage-usage">
      <div style={{ marginBottom: 6 }}>
        {usage.warn ? '⚠️ Spațiul pentru poze e aproape plin: ' : 'Spațiu pentru poze: '}
        {mb(usage.usedBytes)} din {mb(usage.limitBytes)} ({pct}%)
      </div>
      <div className="m-progress"><i style={{ width: `${pct}%` }} /></div>
      {usage.warn && <div className="m-hint" style={{ marginTop: 6 }}>Șterge din biblioteca media pozele nefolosite sau mărește planul Supabase.</div>}
    </div>
  )
}

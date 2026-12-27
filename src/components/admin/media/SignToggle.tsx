'use client'

// „Fără semn” / „Cu semn” pentru o poză încărcată. Apare doar la pozele din registru (cele vechi nu au original păstrat).
// Stările se cer grupat: o galerie cu 50 de poze face o singură cerere.

import { useEffect, useState } from 'react'
import { C, Spinner } from './types'

export interface SignedVersion { url: string; thumbnailUrl: string | null; signed: boolean }

let waiting = new Map<string, ((signed: boolean | null) => void)[]>()
let timer: ReturnType<typeof setTimeout> | null = null

function askState(url: string): Promise<boolean | null> {
  return new Promise(resolve => {
    waiting.set(url, [...(waiting.get(url) ?? []), resolve])
    timer ??= setTimeout(() => {
      const batch = waiting
      waiting = new Map()
      timer = null
      void fetchStates([...batch.keys()]).then(states => batch.forEach((fns, u) => fns.forEach(fn => fn(states[u]?.signed ?? null))))
    }, 40)
  })
}

async function fetchStates(urls: string[]): Promise<Record<string, { signed: boolean }>> {
  try {
    const res = await fetch('/api/admin/media/sign', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ states: urls }) })
    return res.ok ? ((await res.json()) as { states: Record<string, { signed: boolean }> }).states : {}
  } catch { return {} }
}

export default function SignToggle({ url, mediaItemId, onChange }: { url: string; mediaItemId?: string; onChange: (v: SignedVersion) => void }) {
  const [known, setKnown] = useState<{ url: string; signed: boolean | null } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!url) return
    let alive = true
    void askState(url).then(signed => { if (alive) setKnown({ url, signed }) })
    return () => { alive = false }
  }, [url])

  const signed = known?.url === url ? known.signed : null
  if (signed === null && !error) return null

  async function toggle() {
    setBusy(true)
    setError('')
    try {
      const res = await fetch('/api/admin/media/sign', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url, sign: !signed, mediaItemId }) })
      const body = (await res.json().catch(() => null)) as (SignedVersion & { error?: string }) | null
      if (!res.ok || !body?.url) throw new Error(body?.error ?? `Serverul nu a răspuns (cod ${res.status}).`)
      onChange(body)
    } catch (e) {
      setError(e instanceof TypeError ? 'Conexiunea s-a întrerupt.' : (e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <span style={{ display: 'inline-flex', flexDirection: 'column', gap: '0.2rem' }}>
      <button type="button" onClick={() => void toggle()} disabled={busy} data-testid="sign-toggle" data-signed={signed ? '1' : '0'}
        title={signed ? 'Poza are semnul PARINTELEMARIN.COM. Apasă ca să-l scoți.' : 'Poza nu are semn. Apasă ca să-l pui.'}
        style={{ backgroundColor: 'transparent', color: C.muted, border: `1px solid ${C.line}`, borderRadius: '3px', padding: '0.15rem 0.4rem', fontFamily: 'Georgia, serif', fontSize: '0.7rem', cursor: busy ? 'wait' : 'pointer', whiteSpace: 'nowrap' }}>
        {busy ? <Spinner /> : signed ? 'Fără semn' : 'Cu semn'}
      </button>
      {error && <span role="alert" style={{ color: C.err, fontSize: '0.7rem' }}>✗ {error}</span>}
    </span>
  )
}

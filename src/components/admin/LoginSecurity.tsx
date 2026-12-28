'use client'

import { useCallback, useEffect, useState } from 'react'
import { minutesLeft, minutesText } from '@/lib/login/policy'

interface Failure { id: string; kind: string; ipMasked: string; knownAccount: boolean; blocked: boolean; createdAt: string }
interface Block { id: string; label: string; lockedUntil: string }
interface Overview { failures: Failure[]; blocks: Block[] }

const muted: React.CSSProperties = { color: '#9B8050', fontSize: '0.95rem', lineHeight: 1.5, margin: '0 0 1rem' }
const row: React.CSSProperties = { border: '1px solid #2A1A0A', borderRadius: 6, padding: '0.6rem 0.8rem', display: 'flex', flexWrap: 'wrap', gap: '0.3rem 0.8rem', alignItems: 'center', overflowWrap: 'anywhere' }
const list: React.CSSProperties = { listStyle: 'none', padding: 0, margin: '0 0 1rem', display: 'grid', gap: '0.5rem' }
const btn: React.CSSProperties = { background: 'transparent', border: '1px solid #3A2A12', color: '#D4C8A0', borderRadius: 6, minHeight: 44, padding: '0.5rem 0.9rem', fontSize: '1rem', fontFamily: 'Georgia, serif', cursor: 'pointer' }
const fmt = (iso: string) => new Date(iso).toLocaleString('ro-RO', { dateStyle: 'medium', timeStyle: 'short' })

async function request<T>(init?: RequestInit): Promise<T> {
  const r = await fetch('/api/admin/login-security', { cache: 'no-store', ...init }).catch(() => { throw new Error('Fără conexiune la server.') })
  const body = await r.json().catch(() => null)
  if (!r.ok) throw new Error(body?.error ?? 'Eroare la server. Încearcă din nou.')
  return body as T
}

/** Încercările cu parolă greșită și blocările active (docs/login-protectie.md). */
export default function LoginSecurity() {
  const [data, setData] = useState<Overview | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  const load = useCallback(() => request<Overview>().then(setData, e => setMessage({ ok: false, text: (e as Error).message })), [])
  useEffect(() => { void load() }, [load])

  async function unlock(b: Block) {
    setBusy(b.id); setMessage(null)
    try {
      await request({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: b.id }) })
      setMessage({ ok: true, text: `${b.label}: deblocat. Se poate încerca din nou parola.` })
    } catch (e) { setMessage({ ok: false, text: (e as Error).message }) }
    await load()
    setBusy(null)
  }

  return (
    <section style={{ background: '#110C07', border: '1px solid #2A1A0A', borderRadius: 8, padding: '1.1rem 1.1rem 1.25rem', marginTop: '1.25rem' }} data-testid="login-security">
      <h2 style={{ color: '#C9A84C', fontSize: '1.25rem', margin: '0 0 0.35rem' }}>🛡️ Încercări de intrare</h2>
      <p style={muted}>
        După 5 parole greșite, intrarea cu parola se oprește 15 minute, apoi tot mai mult dacă se repetă. Se deblochează singură.
        Face ID / amprenta merge și în timpul blocării.
      </p>

      {data && data.blocks.length > 0 && (
        <ul style={list}>
          {data.blocks.map(b => (
            <li key={b.id} style={{ ...row, borderColor: '#4A1A12' }} data-testid="login-block">
              <div style={{ flex: '1 1 12rem' }}>
                <div style={{ color: '#F2EBD9', fontSize: '1.02rem' }}>🔒 {b.label}</div>
                <div style={{ color: '#9B8050', fontSize: '0.88rem' }}>încă {minutesText(minutesLeft(new Date(b.lockedUntil)))}</div>
              </div>
              <button type="button" style={btn} disabled={busy !== null} onClick={() => unlock(b)} data-testid="unlock">{busy === b.id ? 'Se deblochează…' : 'Deblochează'}</button>
            </li>
          ))}
        </ul>
      )}

      {data === null ? (message ? null : <p style={muted}>Se încarcă…</p>) : data.failures.length === 0 ? (
        <p style={{ ...muted, margin: 0 }}>Nicio parolă greșită în ultimele 30 de zile.</p>
      ) : (
        <>
          <h3 style={{ color: '#D4C8A0', fontSize: '1rem', margin: '0 0 0.5rem' }}>Ultimele parole greșite</h3>
          <ul style={{ ...list, margin: 0 }}>
            {data.failures.map(f => (
              <li key={f.id} style={row} data-testid="login-failure">
                <span style={{ color: '#F2EBD9' }}>{fmt(f.createdAt)}</span>
                <span style={{ color: '#D4C8A0' }}>{f.ipMasked}</span>
                <span style={{ color: '#9B8050', fontSize: '0.88rem' }}>
                  {f.kind === 'confirm' ? 'confirmarea parolei, din admin' : f.knownAccount ? 'email corect' : 'email necunoscut'}{f.blocked ? ' · a pornit blocarea' : ''}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}

      {message && <div role="status" style={{ marginTop: '0.9rem', color: message.ok ? '#9BC090' : '#E08070', fontSize: '0.95rem' }}>{message.text}</div>}
    </section>
  )
}

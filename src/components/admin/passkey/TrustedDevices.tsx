'use client'

import { useCallback, useEffect, useState } from 'react'
import { PasskeyClientError, api, registerPasskey, toMessage, usePasskeysSupported, type Device } from './client'

const box: React.CSSProperties = { background: '#110C07', border: '1px solid #2A1A0A', borderRadius: 8, padding: '1.1rem 1.1rem 1.25rem' }
const btn: React.CSSProperties = { background: 'transparent', border: '1px solid #3A2A12', color: '#D4C8A0', borderRadius: 6, padding: '0.5rem 0.85rem', fontSize: '0.95rem', fontFamily: 'Georgia, serif', cursor: 'pointer' }
const primary: React.CSSProperties = { ...btn, background: '#8B1A1A', borderColor: '#8B1A1A', color: '#F2EBD9', padding: '0.7rem 1.1rem', fontSize: '1rem' }
const inp: React.CSSProperties = { background: '#1A1008', border: '1px solid #2A1A0A', borderRadius: 4, padding: '0.5rem 0.7rem', color: '#F2EBD9', fontSize: '1rem', fontFamily: 'Georgia, serif', minWidth: 0, flex: 1 }

const fmt = (iso: string | null) => iso ? new Date(iso).toLocaleString('ro-RO', { dateStyle: 'medium', timeStyle: 'short' }) : 'niciodată'

/** „Dispozitive de încredere”: passkey-urile contului — listă, adăugare, redenumire, revocare. */
export default function TrustedDevices() {
  const [devices, setDevices] = useState<Device[] | null>(null)
  const [hasPassword, setHasPassword] = useState(true)
  const supported = usePasskeysSupported()
  const [label, setLabel] = useState('')
  const [needPassword, setNeedPassword] = useState(false)
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)
  const [editing, setEditing] = useState<{ id: string; label: string } | null>(null)

  const load = useCallback(async () => {
    try {
      const data = await api.list()
      setDevices(data.passkeys)
      setHasPassword(data.hasPassword)
    } catch (e) { setMessage({ ok: false, text: toMessage(e) }) }
  }, [])

  useEffect(() => {
    let alive = true
    api.list()
      .then(data => { if (alive) { setDevices(data.passkeys); setHasPassword(data.hasPassword) } })
      .catch(e => { if (alive) setMessage({ ok: false, text: toMessage(e) }) })
    return () => { alive = false }
  }, [])

  async function add() {
    setBusy(true); setMessage(null)
    try {
      const p = await registerPasskey(label.trim() || undefined, needPassword ? password : undefined)
      setLabel('')
      setPassword('')
      setNeedPassword(false)
      setMessage({ ok: true, text: `„${p.deviceLabel}” a fost adăugat. De acum poți intra cu Face ID / amprentă de pe el.` })
      await load()
    } catch (e) {
      if (e instanceof PasskeyClientError && e.code === 'reauth') { setNeedPassword(true); setPassword('') }
      setMessage({ ok: false, text: toMessage(e) })
    }
    setBusy(false)
  }

  async function saveName() {
    if (!editing) return
    setBusy(true); setMessage(null)
    try { await api.rename(editing.id, editing.label); setEditing(null); await load() } catch (e) { setMessage({ ok: false, text: toMessage(e) }) }
    setBusy(false)
  }

  async function revoke(d: Device) {
    setBusy(true); setMessage(null)
    try {
      await api.revoke(d.id)
      setMessage({ ok: true, text: `„${d.deviceLabel}” a fost revocat. Nu mai poate fi folosit pentru autentificare.` })
      await load()
    } catch (e) { setMessage({ ok: false, text: toMessage(e) }) }
    setBusy(false)
  }

  const last = !hasPassword && (devices?.length ?? 0) <= 1

  return (
    <section style={box} data-testid="trusted-devices">
      <h2 style={{ color: '#C9A84C', fontSize: '1.25rem', margin: '0 0 0.35rem' }}>🔐 Dispozitive de încredere</h2>
      <p style={{ color: '#9B8050', fontSize: '0.95rem', lineHeight: 1.5, margin: '0 0 1rem' }}>
        Pe aceste dispozitive poți intra în admin cu Face ID sau amprenta, fără parolă. Parola rămâne valabilă oricând.
        Dacă pierzi un telefon, intră cu parola și revocă-l de aici.
      </p>

      {devices === null ? (
        <p style={{ color: '#9B8050' }}>Se încarcă…</p>
      ) : devices.length === 0 ? (
        <p style={{ color: '#9B8050', margin: '0 0 1rem' }}>Niciun dispozitiv încă.</p>
      ) : (
        <ul style={{ listStyle: 'none', padding: 0, margin: '0 0 1rem', display: 'grid', gap: '0.6rem' }}>
          {devices.map(d => (
            <li key={d.id} data-testid="device" style={{ border: '1px solid #2A1A0A', borderRadius: 6, padding: '0.7rem 0.8rem', display: 'flex', flexWrap: 'wrap', gap: '0.5rem', alignItems: 'center' }}>
              {editing?.id === d.id ? (
                <>
                  <input aria-label="Numele dispozitivului" style={inp} value={editing.label} maxLength={60} onChange={e => setEditing({ id: d.id, label: e.target.value })} onKeyDown={e => { if (e.key === 'Enter') saveName() }} autoFocus />
                  <button type="button" style={btn} disabled={busy} onClick={saveName}>Salvează</button>
                  <button type="button" style={btn} disabled={busy} onClick={() => setEditing(null)}>Renunță</button>
                </>
              ) : (
                <>
                  <div style={{ flex: '1 1 14rem' }}>
                    <div style={{ color: '#F2EBD9', fontSize: '1.05rem' }} data-testid="device-label">{d.deviceLabel}</div>
                    <div style={{ color: '#7A6440', fontSize: '0.82rem', marginTop: 2 }}>
                      Adăugat {fmt(d.createdAt)} · folosit ultima dată: {fmt(d.lastUsedAt)}{d.backedUp ? ' · sincronizat (iCloud / Google)' : ''}
                    </div>
                  </div>
                  <button type="button" style={btn} disabled={busy} onClick={() => setEditing({ id: d.id, label: d.deviceLabel })}>Redenumește</button>
                  <button type="button" style={{ ...btn, color: '#E08070', borderColor: '#4A1A12' }} disabled={busy || last}
                    title={last ? 'Este ultima metodă de autentificare a contului' : undefined}
                    onClick={() => revoke(d)}>Revocă</button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      {supported ? (
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem', alignItems: 'center' }}>
          {needPassword && (
            <input type="password" autoComplete="current-password" aria-label="Confirmă parola" placeholder="Confirmă parola contului"
              data-testid="passkey-password" style={{ ...inp, flex: '1 1 100%' }} value={password} onChange={e => setPassword(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && password) add() }} />
          )}
          <input aria-label="Nume pentru acest dispozitiv (opțional)" placeholder="Nume (opțional), ex. iPhone-ul meu" style={{ ...inp, flex: '1 1 14rem' }} value={label} maxLength={60} onChange={e => setLabel(e.target.value)} />
          <button type="button" style={primary} disabled={busy || (needPassword && !password)} onClick={add} data-testid="passkey-add">
            {busy ? 'Se așteaptă…' : '+ Adaugă acest dispozitiv'}
          </button>
        </div>
      ) : (
        <p style={{ color: '#9B8050', fontSize: '0.9rem' }}>Acest browser nu acceptă Face ID / amprentă pentru site-uri. Deschide pagina de pe telefon.</p>
      )}

      {message && (
        <div role="status" style={{ marginTop: '0.9rem', color: message.ok ? '#9BC090' : '#E08070', fontSize: '0.95rem' }}>{message.text}</div>
      )}
    </section>
  )
}

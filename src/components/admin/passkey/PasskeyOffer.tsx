'use client'

import { useState } from 'react'
import { usePathname } from 'next/navigation'
import { OFFER_DISMISSED, OFFER_FLAG, registerPasskey, toMessage, useClientValue } from './client'

const readOffer = () => { try { return sessionStorage.getItem(OFFER_FLAG) === '1' } catch { return false } }

/** Propunere discretă după login cu parola pe telefon: „Activează Face ID pe acest dispozitiv”. */
export default function PasskeyOffer() {
  const pathname = usePathname()
  const offered = useClientValue(readOffer, false)
  const [hidden, setHidden] = useState(false)
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)
  const [text, setText] = useState('')

  if (!(offered || done) || hidden || pathname === '/admin/login') return null

  const close = (forever: boolean) => {
    try {
      sessionStorage.removeItem(OFFER_FLAG)
      if (forever) localStorage.setItem(OFFER_DISMISSED, '1')
    } catch { /* ignorat */ }
    setHidden(true)
  }

  async function activate() {
    setBusy(true); setText('')
    try {
      await registerPasskey()
      setDone(true) // rămâne vizibil cu mesajul, deși marcajul se șterge acum
      try { sessionStorage.removeItem(OFFER_FLAG) } catch { /* ignorat */ }
      setText('Gata ✓ Data viitoare intri cu Face ID.')
      setTimeout(() => setHidden(true), 2500)
    } catch (e) {
      setText((e as { code?: string })?.code === 'reauth'
        ? 'Pentru siguranță, adaugă dispozitivul din ⚙️ Setări → Dispozitive de încredere (cu parola).'
        : toMessage(e))
    }
    setBusy(false)
  }

  return (
    <div data-testid="passkey-offer" role="region" aria-label="Activează Face ID" style={{
      position: 'fixed', left: '0.75rem', right: '0.75rem', bottom: '0.75rem', zIndex: 300, maxWidth: 480, margin: '0 auto',
      background: '#1A1008', border: '1px solid #3A2A12', borderRadius: 10, padding: '0.85rem 0.95rem',
      boxShadow: '0 6px 24px rgba(0,0,0,0.5)', fontFamily: 'Georgia, serif', color: '#D4C8A0',
    }}>
      <div style={{ fontSize: '1rem', marginBottom: '0.6rem' }}>🔐 Activează Face ID pe acest dispozitiv? Data viitoare intri fără parolă.</div>
      {text && <div role="status" style={{ fontSize: '0.9rem', marginBottom: '0.6rem', color: text.startsWith('Gata') ? '#9BC090' : '#E08070' }}>{text}</div>}
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        <button type="button" onClick={activate} disabled={busy} style={{ background: '#8B1A1A', color: '#F2EBD9', border: 'none', borderRadius: 6, padding: '0.6rem 1rem', fontSize: '1rem', fontFamily: 'inherit', cursor: 'pointer' }}>
          {busy ? 'Se așteaptă…' : 'Activează'}
        </button>
        <button type="button" onClick={() => close(false)} style={{ background: 'transparent', color: '#9B8050', border: '1px solid #3A2A12', borderRadius: 6, padding: '0.6rem 0.9rem', fontSize: '0.95rem', fontFamily: 'inherit', cursor: 'pointer' }}>Nu acum</button>
        <button type="button" onClick={() => close(true)} style={{ background: 'transparent', color: '#7A6440', border: 'none', padding: '0.6rem 0.4rem', fontSize: '0.85rem', fontFamily: 'inherit', cursor: 'pointer', textDecoration: 'underline' }}>Nu mai întreba</button>
      </div>
    </div>
  )
}

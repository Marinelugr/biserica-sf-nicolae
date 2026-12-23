'use client'

import { useEffect, useRef, useState } from 'react'
import { browserSupportsWebAuthnAutofill } from '@simplewebauthn/browser'
import { loginWithPasskey, toMessage, usePasskeysSupported } from './client'

/** Butonul „Intră cu Face ID” de pe pagina de login + autofill condițional (în câmpul de email). */
export default function PasskeyLoginButton({ onSuccess }: { onSuccess: () => void }) {
  const supported = usePasskeysSupported()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const done = useRef(false)

  useEffect(() => {
    if (!supported) return
    let cancelled = false
    // Autofill condițional: dacă browserul îl are, propunerea apare la atingerea câmpului de email.
    browserSupportsWebAuthnAutofill().then(ok => {
      if (!ok || cancelled) return
      loginWithPasskey({ autofill: true })
        .then(() => { if (!done.current) { done.current = true; onSuccess() } })
        .catch(() => { /* anulat de buton sau de utilizator: fără mesaj */ })
    }).catch(() => {})
    return () => { cancelled = true }
  }, [supported, onSuccess])

  if (!supported) return null

  async function click() {
    setBusy(true)
    setError('')
    try {
      await loginWithPasskey()
      done.current = true
      onSuccess()
    } catch (e) {
      setError(toMessage(e))
      setBusy(false)
    }
  }

  return (
    <div style={{ marginBottom: '1.5rem' }}>
      <button
        type="button"
        onClick={click}
        disabled={busy}
        data-testid="passkey-login"
        style={{
          width: '100%',
          backgroundColor: 'transparent',
          color: '#F2EBD9',
          border: '1px solid #C9A84C',
          borderRadius: '6px',
          padding: '0.95rem',
          fontSize: '1.1rem',
          fontFamily: 'Georgia, serif',
          cursor: busy ? 'wait' : 'pointer',
        }}
      >
        {busy ? 'Se verifică…' : '🔐 Intră cu Face ID / amprentă'}
      </button>
      {error && (
        <div role="alert" data-testid="passkey-error" style={{ color: '#C06050', fontSize: '0.875rem', marginTop: '0.6rem', fontFamily: 'Georgia, serif' }}>{error}</div>
      )}
      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', margin: '1.25rem 0 0', color: '#5A4020', fontSize: '0.8rem', fontFamily: 'Georgia, serif' }}>
        <span style={{ flex: 1, height: 1, background: '#2A1A0A' }} />sau cu parola<span style={{ flex: 1, height: 1, background: '#2A1A0A' }} />
      </div>
    </div>
  )
}

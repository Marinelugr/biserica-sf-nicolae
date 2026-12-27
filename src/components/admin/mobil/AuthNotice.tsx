'use client'
import { useEngine } from './engine'
import { relogin } from './session'

/** Apare când serverul răspunde „sesiune expirată”: textul și pozele rămân în telefon până la login. */
export default function AuthNotice() {
  const e = useEngine()
  if (!e || e.authOk) return null
  return (
    <div className="m-msg warn" role="alert" data-testid="auth-expired">
      Trebuie să intri din nou. Textul și pozele sunt păstrate în telefon și se trimit după aceea.
      <button type="button" className="m-btn primary block" style={{ marginTop: 10 }} onClick={() => void relogin()}>🔐 Intră din nou</button>
    </div>
  )
}

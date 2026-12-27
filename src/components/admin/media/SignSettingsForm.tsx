'use client'

import { useEffect, useState } from 'react'
import type { SignSettings } from '@/lib/sign/collections'
import { C } from './types'

interface Info {
  settings: SignSettings
  originals: { files: number; bytes: number; limitBytes: number }
  storage: { usedBytes: number; limitBytes: number } | null
}

const ROWS: { key: keyof SignSettings; label: string; hint: string }[] = [
  { key: 'enabled', label: 'Semn pe poze', hint: 'Comutatorul general. Oprit: nicio poză nouă nu mai primește semn.' },
  { key: 'product', label: 'Produsele din Magazin', hint: 'Implicit cu semn.' },
  { key: 'saintIcon', label: 'Icoanele sfinților', hint: 'Icoana din Sfinți și din Sfântul Nicolae. Implicit fără semn.' },
  { key: 'bookCover', label: 'Copertele cărților', hint: 'Coperta din Bibliotecă (și din acatiste, rugăciuni). Implicit fără semn.' },
]
const mb = (n: number) => `${Math.round(n / 1048576).toLocaleString('ro-RO')} MB`

export default function SignSettingsForm() {
  const [info, setInfo] = useState<Info | null>(null)
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    fetch('/api/admin/sign-settings', { cache: 'no-store' })
      .then(async r => { if (!r.ok) throw new Error(); setInfo(await r.json()) })
      .catch(() => setMessage({ text: 'Setările nu s-au putut citi. Reîncarcă pagina.', ok: false }))
  }, [])

  async function change(key: keyof SignSettings, value: boolean) {
    if (!info) return
    const before = info
    setInfo({ ...info, settings: { ...info.settings, [key]: value } })
    setSaving(true)
    setMessage(null)
    try {
      const r = await fetch('/api/admin/sign-settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...info.settings, [key]: value }) })
      if (!r.ok) throw new Error()
      setMessage({ text: 'Salvat.', ok: true })
    } catch {
      setInfo(before)
      setMessage({ text: 'Nu s-a salvat. Încearcă din nou.', ok: false })
    } finally {
      setSaving(false)
    }
  }

  return (
    <div style={{ color: C.ink, lineHeight: 1.5 }}>
      <p style={{ color: C.muted, marginTop: 0 }}>
        Pozele noi din știri, articole, galerii și din text primesc jos semnul PARINTELEMARIN.COM. Schimbările de aici se aplică
        la pozele încărcate de acum înainte; cele deja publicate rămân cum sunt. Pentru o singură poză, folosește butonul „Fără semn” de sub ea.
      </p>
      {info && ROWS.map(({ key, label, hint }) => (
        <label key={key} style={{ display: 'flex', gap: '0.9rem', alignItems: 'flex-start', padding: '0.9rem 0', borderTop: `1px solid ${C.line}`, opacity: key !== 'enabled' && !info.settings.enabled ? 0.5 : 1, cursor: 'pointer' }}>
          <input type="checkbox" role="switch" checked={info.settings[key]} disabled={saving || (key !== 'enabled' && !info.settings.enabled)}
            onChange={e => void change(key, e.target.checked)} data-testid={`sign-${key}`} style={{ width: '1.25rem', height: '1.25rem', marginTop: '0.15rem', accentColor: C.red }} />
          <span>
            <span style={{ display: 'block', color: C.gold }}>{label}</span>
            <span style={{ display: 'block', color: C.muted, fontSize: '0.85rem' }}>{hint}</span>
          </span>
        </label>
      ))}
      <div role="status" style={{ minHeight: '1.5rem', color: message?.ok ? C.ok : C.err }}>{message?.text}</div>
      <p style={{ color: C.muted, fontSize: '0.85rem', borderTop: `1px solid ${C.line}`, paddingTop: '0.9rem' }}>
        Nu primesc niciodată semn: poza parohului, poza din Mesajul Părintelui, pozele sub 500 px și GIF-urile animate.
      </p>
      {info && (
        <p style={{ color: C.muted, fontSize: '0.85rem' }}>
          Originale păstrate pe server: {info.originals.files} ({mb(info.originals.bytes)} din {mb(info.originals.limitBytes)}).
          {info.storage && <> Poze publice: {mb(info.storage.usedBytes)} din {mb(info.storage.limitBytes)}.</>}
        </p>
      )}
    </div>
  )
}

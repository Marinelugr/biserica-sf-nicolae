'use client'

import { useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'

const noop = () => () => {}

/** Butonul de tipărire + partajarea (Viber, WhatsApp, Telegram, copiere link). */
export default function ProgramActions({ url, title }: { url: string; title: string }) {
  const [copied, setCopied] = useState<'ok' | 'fail' | null>(null)
  const text = `${title} — program de rugăciune`
  const links = [
    { name: 'Viber', href: `viber://forward?text=${encodeURIComponent(`${text}: ${url}`)}` },
    { name: 'WhatsApp', href: `https://wa.me/?text=${encodeURIComponent(`${text}: ${url}`)}` },
    { name: 'Telegram', href: `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}` },
  ]

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setCopied('ok')
    } catch {
      setCopied('fail')
    }
    setTimeout(() => setCopied(null), 2500)
  }

  return (
    <div className="card pp-actions flex flex-col gap-4" data-testid="pp-actions">
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn" onClick={() => window.print()} data-testid="pp-print">
          <span aria-hidden="true">🖨</span> Tipărește / Descarcă PDF
        </button>
        <span className="mute text-[16px]">Pentru PDF, alege „Salvează ca PDF” în fereastra de tipărire.</span>
      </div>
      <div className="flex flex-wrap items-center gap-2" aria-label="Trimite programul">
        <span className="mute text-[16px] mr-1">Trimite:</span>
        {links.map(l => (
          <a key={l.name} href={l.href} target="_blank" rel="noopener noreferrer" className="chip">{l.name}</a>
        ))}
        <button type="button" className="chip" onClick={copy}>Copiază linkul</button>
        <span role="status" className="text-[16px] gold">{copied === 'ok' ? 'Linkul a fost copiat' : copied === 'fail' ? `Copiază manual: ${url}` : ''}</span>
      </div>
    </div>
  )
}

/** Foaia de tipărit, mutată direct în <body>: la tipărire se ascunde tot restul paginii (vezi programe.css). */
export function PrintPortal({ children }: { children: React.ReactNode }) {
  const mounted = useSyncExternalStore(noop, () => true, () => false)
  return mounted ? createPortal(children, document.body) : null
}

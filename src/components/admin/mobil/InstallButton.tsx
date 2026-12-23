'use client'
import { useEffect, useState } from 'react'
import { isStandalone } from '@/lib/mobile/nav'

interface BIPEvent extends Event { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> }

/** Pe Android/Chrome: butonul „Instalează” al browserului. Pe iPhone nu există; se urmează pașii de mai jos. */
export default function InstallButton() {
  const [evt, setEvt] = useState<BIPEvent | null>(null)
  const [installed, setInstalled] = useState(false)
  useEffect(() => {
    const onPrompt = (e: Event) => { e.preventDefault(); setEvt(e as BIPEvent) }
    const onInstalled = () => setInstalled(true)
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    const t = setTimeout(() => { if (isStandalone()) setInstalled(true) }, 0)
    return () => { clearTimeout(t); window.removeEventListener('beforeinstallprompt', onPrompt); window.removeEventListener('appinstalled', onInstalled) }
  }, [])
  if (installed) return <div className="m-msg ok">Aplicația e instalată. O găsești pe ecranul telefonului: „PM Admin”.</div>
  if (!evt) return null
  return <button type="button" className="m-btn primary block" onClick={async () => { await evt.prompt(); setEvt(null) }}>📲 Instalează acum</button>
}

'use client'
import { useSyncExternalStore } from 'react'
import InstallGuide from './InstallGuide'
import KeyboardAware from './KeyboardAware'
import MobileEditor from './MobileEditor'
import MobileHome from './MobileHome'

const noop = () => () => {}

/** Ecranul potrivit adresei cerute (service worker-ul dă același HTML pentru toate paginile aplicației). */
export default function AppShell() {
  const path = useSyncExternalStore(noop, () => window.location.pathname.replace(/\/$/, ''), () => null)
  if (path === null) return <main><p className="m-hint">Se deschide aplicația…</p></main>
  return (
    <>
      {path === '/admin/mobil/nou' ? <MobileEditor /> : path === '/admin/mobil/instaleaza' ? <InstallGuide /> : <MobileHome />}
      <KeyboardAware />
    </>
  )
}

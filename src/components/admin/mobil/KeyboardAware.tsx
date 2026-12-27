'use client'
import { useEffect } from 'react'

/**
 * Tastatura virtuală: cât e deschisă, bara de jos se ascunde, pagina primește loc de derulare sub câmp, iar câmpul
 * activ e adus în partea vizibilă (pe iPhone tastatura acoperă pagina, nu o micșorează).
 */
export default function KeyboardAware() {
  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return
    let wasOpen = false
    const update = () => {
      const app = document.querySelector<HTMLElement>('.m-app')
      const field = document.activeElement
      const typing = field instanceof HTMLElement && field.matches('input, textarea, select')
      const open = typing && vv.scale < 1.05 && window.innerHeight - vv.height > 140
      if (!app) return
      app.classList.toggle('m-kb', open)
      app.style.setProperty('--m-vvh', `${Math.round(vv.height)}px`)
      if (open && !wasOpen) requestAnimationFrame(() => (field as HTMLElement).scrollIntoView({ block: 'start' }))
      wasOpen = open
    }
    vv.addEventListener('resize', update)
    document.addEventListener('focusin', update)
    document.addEventListener('focusout', update)
    return () => { vv.removeEventListener('resize', update); document.removeEventListener('focusin', update); document.removeEventListener('focusout', update) }
  }, [])
  return null
}

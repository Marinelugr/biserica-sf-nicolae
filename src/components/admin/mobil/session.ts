'use client'
import { signOut } from 'next-auth/react'
import { getEngine } from './engine'

/**
 * Sesiune expirată sau peste 30 de zile de la login: se închide sesiunea veche (altfel pagina de login ar trimite
 * înapoi, crezând că ești logat) și se revine, după Face ID, exact la ciorna deschisă.
 */
export async function relogin() {
  getEngine()?.persistAll()
  await signOut({ redirect: false }).catch(() => {})
  window.location.href = `/admin/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`
}

/** Delogare: ciornele deja salvate pe server ies din telefon; cele netrimise rămân până la următorul login. */
export async function logout() {
  await getEngine()?.forgetSynced()
  await signOut({ callbackUrl: '/admin/login?next=/admin/mobil' })
}

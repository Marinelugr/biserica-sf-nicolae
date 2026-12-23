// Căile din Storage pentru fișierele de pe telefon. Numele original NU intră niciodată în cale.
import { randomBytes, randomUUID } from 'node:crypto'

const EXT_RE = /^[a-z0-9]{2,5}$/

function safeExt(ext: string): string {
  const e = ext.toLowerCase()
  if (!EXT_RE.test(e)) throw new Error('extensie nepermisă')
  return e
}

export function inboxPath(ext: string, suffix = ''): string {
  return `inbox/${randomUUID()}${suffix}.${safeExt(ext)}`
}

/** Calea în biblioteca normală, în același stil ca /api/admin/upload. */
export function libraryPath(kind: 'image' | 'thumb' | 'video', ext: string, now = Date.now()): string {
  const folder = kind === 'image' ? 'admin' : kind === 'thumb' ? 'thumbnails' : 'video'
  return `${folder}/${now}-telefon-${randomBytes(6).toString('hex')}.${safeExt(ext)}`
}

export function isInboxPath(p: string): boolean {
  return /^inbox\/[0-9a-f-]{36}(-thumb)?\.[a-z0-9]{2,5}$/.test(p)
}

/** Numele de pe telefon, doar pentru afișare: fără căi, fără caractere de control, scurtat. */
export function sanitizeDisplayName(name: unknown): string | null {
  if (typeof name !== 'string') return null
  const base = name.split(/[\\/]/).pop() ?? ''
  const clean = base.normalize('NFC').replace(/[\u0000-\u001f\u007f<>"'`]/g, '').replace(/\s+/g, ' ').trim()
  return clean ? clean.slice(0, 120) : null
}

export function extOf(path: string): string {
  return path.split('.').pop() ?? ''
}

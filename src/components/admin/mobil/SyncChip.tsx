'use client'
import type { LocalDraft } from './engine'
import { useEngine } from './engine'

/** Indicator: offline / se trimite / salvat. Pentru o ciornă anume sau pentru toate. */
export default function SyncChip({ clientId }: { clientId?: string }) {
  const e = useEngine()
  if (!e) return <span className="m-chip">…</span>
  const drafts: LocalDraft[] = clientId ? [e.drafts.get(clientId)].filter((d): d is LocalDraft => !!d) : [...e.drafts.values()]
  const localPhotos = drafts.reduce((n, d) => n + e.pendingPhotos(d.doc.clientId).local, 0)
  const dirty = drafts.some(d => d.dirty)
  const pending = drafts.some(d => d.pendingAction)
  const error = drafts.find(d => d.error)?.error
  if (!e.online) {
    return <span className="m-chip warn" role="status" data-testid="sync-chip" data-state="offline">● Fără internet{dirty || localPhotos ? ' – salvat în telefon' : ''}</span>
  }
  if (!e.authOk) return <span className="m-chip warn" role="status" data-testid="sync-chip" data-state="auth">● Intră din nou</span>
  if (error) return <span className="m-chip err" role="status" data-testid="sync-chip" data-state="error">● {error}</span>
  if (localPhotos) return <span className="m-chip warn" role="status" data-testid="sync-chip" data-state="uploading">● Se trimit {localPhotos} fișiere…</span>
  if (dirty || pending) return <span className="m-chip warn" role="status" data-testid="sync-chip" data-state="saving">● Se salvează…</span>
  return <span className="m-chip ok" role="status" data-testid="sync-chip" data-state="saved">● {clientId ? 'Salvat' : 'Totul e trimis'}</span>
}

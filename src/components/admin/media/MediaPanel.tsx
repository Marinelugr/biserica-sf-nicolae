'use client'

// Fereastra „📱 De pe telefon” / „🗂 Din bibliotecă” din MediaPicker.
// Rămâne montată cât trăiește formularul (doar ascunsă), ca sesiunea și fișierele primite să nu se piardă
// la închidere. Interogarea la 2 s rulează doar cât fereastra e deschisă pe fila „telefon”.

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { SignCollection } from '@/lib/sign/collections'
import QrCode from './QrCode'
import InboxGrid from './InboxGrid'
import { C, Spinner, smallBtn, type Accept, type InboxItem, type PickedMedia } from './types'

export type PanelTab = 'phone' | 'library'

interface Props {
  open: boolean
  tab: PanelTab
  onTab: (t: PanelTab) => void
  onClose: () => void
  accept: Accept
  collection: SignCollection
  multiple: boolean
  useLabel: string
  onPick: (items: PickedMedia[]) => void | Promise<void>
  /** Câte mai încap (galerie); undefined = fără limită. */
  remaining?: number
}

type PairStatus = 'idle' | 'creating' | 'active' | 'expired' | 'revoked' | 'error'

interface Pairing { id: string; url: string; deadline: number; maxFiles: number; count: number }

const POLL_MS = 2000

async function readJson(res: Response): Promise<Record<string, unknown> | null> {
  try { return await res.json() } catch { return null }
}

function errorOf(res: Response, body: Record<string, unknown> | null): string {
  if (res.status === 401) return 'Sesiunea de admin a expirat. Reîncarcă pagina și autentifică-te din nou.'
  if (body && typeof body.error === 'string') return body.error
  return `Serverul nu a răspuns (cod ${res.status}). Încearcă din nou.`
}

function mmss(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

export default function MediaPanel({ open, tab, onTab, onClose, accept, collection, multiple, useLabel, onPick, remaining }: Props) {
  const [pairing, setPairing] = useState<Pairing | null>(null)
  const [pairStatus, setPairStatus] = useState<PairStatus>('idle')
  const [pairError, setPairError] = useState('')
  const [netError, setNetError] = useState(false)
  const [phoneItems, setPhoneItems] = useState<InboxItem[]>([])
  const [library, setLibrary] = useState<InboxItem[] | null>(null)
  const [libError, setLibError] = useState('')
  const [busy, setBusy] = useState<Record<string, 'use' | 'ignore' | undefined>>({})
  const [errors, setErrors] = useState<Record<string, string | undefined>>({})
  const [copied, setCopied] = useState(false)
  const [now, setNow] = useState(() => Date.now())
  const dialogRef = useRef<HTMLDivElement>(null)

  // ─── Sesiunea ────────────────────────────────────────────────────────────
  const createPairing = useCallback(async () => {
    setPairStatus('creating')
    setPairError('')
    try {
      const res = await fetch(`/api/admin/media/pairing?collection=${collection}`, { method: 'POST' })
      const body = await readJson(res)
      if (res.status !== 201 || !body) throw new Error(errorOf(res, body))
      setPairing({ id: String(body.id), url: String(body.url), deadline: Date.now() + Number(body.expiresInMs), maxFiles: Number(body.maxFiles), count: 0 })
      setPairStatus('active')
      setNetError(false)
    } catch (err) {
      setPairStatus('error')
      setPairError(err instanceof Error && err.message !== 'Failed to fetch' ? err.message : 'Nu s-a putut genera codul. Verifică internetul și încearcă din nou.')
    }
  }, [collection])

  async function revoke(thenCreate: boolean) {
    if (pairing && pairStatus === 'active') {
      await fetch(`/api/admin/media/pairing/${pairing.id}`, { method: 'DELETE' }).catch(() => {})
    }
    if (thenCreate) await createPairing()
    else setPairStatus('revoked')
  }

  useEffect(() => {
    if (open && tab === 'phone' && pairStatus === 'idle') void createPairing()
  }, [open, tab, pairStatus, createPairing])

  // Interogare la 2 s + reînnoire cât timp fereastra e deschisă.
  const pairingId = pairing?.id
  useEffect(() => {
    if (!open || tab !== 'phone' || !pairingId || pairStatus !== 'active') return
    let stopped = false
    async function poll() {
      try {
        const res = await fetch(`/api/admin/media/pairing/${pairingId}/items?renew=1`, { cache: 'no-store' })
        const body = await readJson(res)
        if (stopped) return
        if (!res.ok || !body) {
          if (res.status === 401) { setPairStatus('error'); setPairError(errorOf(res, body)); return }
          setNetError(true)
          return
        }
        setNetError(false)
        const incoming = (body.items as InboxItem[]) ?? []
        setPhoneItems(prev => {
          const map = new Map(prev.map(i => [i.id, i]))
          for (const i of incoming) {
            const old = map.get(i.id)
            // un element folosit local rămâne „folosit” chiar dacă răspunsul a plecat înainte
            map.set(i.id, old?.status === 'used' ? { ...i, status: 'used', url: old.url, thumbnailUrl: old.thumbnailUrl } : i)
          }
          return [...map.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
        })
        setPairing(p => (p ? { ...p, deadline: Date.now() + Number(body.expiresInMs), count: Number(body.count) } : p))
        if (body.status === 'expired') setPairStatus('expired')
        if (body.status === 'revoked') setPairStatus('revoked')
      } catch {
        if (!stopped) setNetError(true)
      }
    }
    void poll()
    const t = setInterval(poll, POLL_MS)
    return () => { stopped = true; clearInterval(t) }
  }, [open, tab, pairingId, pairStatus])

  // Cronometrul de expirare (doar afișare; serverul decide).
  useEffect(() => {
    if (!open || pairStatus !== 'active') return
    const t = setInterval(() => {
      const t = Date.now()
      setNow(t)
      if (pairing && pairing.deadline <= t) setPairStatus('expired')
    }, 1000)
    return () => clearInterval(t)
  }, [open, pairStatus, pairing])

  // ─── Biblioteca ──────────────────────────────────────────────────────────
  const loadLibrary = useCallback(async () => {
    setLibError('')
    try {
      const res = await fetch('/api/admin/media/inbox', { cache: 'no-store' })
      const body = await readJson(res)
      if (!res.ok || !body) throw new Error(errorOf(res, body))
      setLibrary(body.items as InboxItem[])
    } catch (err) {
      setLibError(err instanceof Error && err.message !== 'Failed to fetch' ? err.message : 'Conexiunea s-a întrerupt. Încearcă din nou.')
    }
  }, [])

  useEffect(() => { if (open && tab === 'library') void loadLibrary() }, [open, tab, loadLibrary])

  // Escape închide; focus în fereastră la deschidere.
  useEffect(() => {
    if (!open) return
    dialogRef.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  // ─── Acțiuni ─────────────────────────────────────────────────────────────
  function markEverywhere(id: string, next: InboxItem | null) {
    const apply = (list: InboxItem[]) => (next ? list.map(i => (i.id === id ? next : i)) : list.filter(i => i.id !== id))
    setPhoneItems(apply)
    setLibrary(l => (l ? apply(l) : l))
  }

  async function applyItem(item: InboxItem): Promise<boolean> {
    setBusy(b => ({ ...b, [item.id]: 'use' }))
    setErrors(e => ({ ...e, [item.id]: undefined }))
    try {
      const res = await fetch(`/api/admin/media/inbox/${item.id}/use?collection=${collection}`, { method: 'POST' })
      const body = await readJson(res)
      if (!res.ok || !body) throw new Error(errorOf(res, body))
      const used = body as unknown as InboxItem
      await onPick([{ url: used.url, thumbnailUrl: used.thumbnailUrl ?? undefined, kind: used.kind, mime: used.mime }])
      markEverywhere(item.id, used)
      return true
    } catch (err) {
      setErrors(e => ({ ...e, [item.id]: err instanceof Error && err.message !== 'Failed to fetch' ? err.message : 'Conexiunea s-a întrerupt.' }))
      return false
    } finally {
      setBusy(b => ({ ...b, [item.id]: undefined }))
    }
  }

  async function pickOne(item: InboxItem) {
    if (remaining !== undefined && remaining <= 0) { setErrors(e => ({ ...e, [item.id]: 'Galeria e plină.' })); return }
    const ok = await applyItem(item)
    if (ok && !multiple) onClose()
  }

  async function pickAll(list: InboxItem[]) {
    let left = remaining ?? Infinity
    for (const item of list) {
      if (left <= 0) break
      if (await applyItem(item)) left--
    }
  }

  async function ignore(item: InboxItem) {
    setBusy(b => ({ ...b, [item.id]: 'ignore' }))
    try {
      const res = await fetch(`/api/admin/media/inbox/${item.id}`, { method: 'DELETE' })
      if (!res.ok) throw new Error(errorOf(res, await readJson(res)))
      markEverywhere(item.id, null)
    } catch (err) {
      setErrors(e => ({ ...e, [item.id]: err instanceof Error ? err.message : 'Eroare' }))
    } finally {
      setBusy(b => ({ ...b, [item.id]: undefined }))
    }
  }

  const usable = (list: InboxItem[]) => list.filter(i => i.status === 'pending' && !(i.kind === 'video' && accept === 'image'))

  if (!open) return null

  const tabBtn = (t: PanelTab, label: string) => (
    <button type="button" role="tab" aria-selected={tab === t} onClick={() => onTab(t)}
      style={{ background: tab === t ? '#1A1200' : 'transparent', color: tab === t ? C.gold : C.muted, border: `1px solid ${tab === t ? C.gold : C.line}`, borderRadius: 4, padding: '0.4rem 0.8rem', fontFamily: 'Georgia, serif', fontSize: '0.85rem', cursor: 'pointer' }}>
      {label}
    </button>
  )

  const phoneUsable = usable(phoneItems)
  const libUsable = library ? usable(library) : []

  // Portal pe <body>: deasupra modalurilor de editare (z-index 200) și în afara contextelor lor de stivuire.
  return createPortal(
    <div role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}
      style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.72)', zIndex: 350, display: 'flex', alignItems: 'flex-start', justifyContent: 'center', padding: '4vh 1rem', overflowY: 'auto' }}>
      <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Alege media" data-testid="media-panel"
        style={{ width: 'min(880px, 100%)', background: C.bg, border: `1px solid ${C.line}`, borderRadius: 8, padding: '1rem 1.1rem 1.25rem', fontFamily: 'Georgia, serif', outline: 'none' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '1rem', flexWrap: 'wrap' }}>
          <div role="tablist" style={{ display: 'flex', gap: '0.4rem' }}>
            {tabBtn('phone', '📱 De pe telefon')}
            {tabBtn('library', '🗂 Din bibliotecă')}
          </div>
          <button type="button" onClick={onClose} aria-label="Închide" style={{ ...smallBtn, marginLeft: 'auto', padding: '0.35rem 0.7rem' }}>✕ Închide</button>
        </div>

        {tab === 'phone' ? (
          <div>
            <div style={{ display: 'flex', gap: '1.25rem', flexWrap: 'wrap', alignItems: 'flex-start', marginBottom: '1rem' }}>
              {pairStatus === 'active' && pairing ? (
                <>
                  <QrCode text={pairing.url} size={190} />
                  <div style={{ flex: 1, minWidth: 240, display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                    <div style={{ color: C.ink, fontSize: '0.95rem', lineHeight: 1.5 }}>
                      Scanează codul cu camera telefonului, apoi fă sau alege poze și video. Apar aici în câteva secunde.
                    </div>
                    <div style={{ display: 'flex', gap: '0.4rem' }}>
                      <input readOnly value={pairing.url} data-testid="pairing-url" onFocus={e => e.currentTarget.select()}
                        style={{ flex: 1, minWidth: 0, background: '#1A1008', border: `1px solid ${C.line}`, borderRadius: 4, padding: '0.4rem 0.6rem', color: C.muted, fontSize: '0.75rem', fontFamily: 'monospace' }} />
                      <button type="button" style={smallBtn}
                        onClick={() => { void navigator.clipboard?.writeText(pairing.url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) }, () => {}) }}>
                        {copied ? 'Copiat ✓' : 'Copiază'}
                      </button>
                    </div>
                    <div style={{ color: C.muted, fontSize: '0.8rem' }}>
                      Codul expiră în <strong data-testid="pairing-timer" style={{ color: C.gold }}>{mmss(pairing.deadline - now)}</strong> (se prelungește cât e deschisă fereastra) · {pairing.count} din {pairing.maxFiles} fișiere
                    </div>
                    <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                      <button type="button" style={smallBtn} onClick={() => void revoke(false)}>Revocă codul</button>
                      <button type="button" style={smallBtn} onClick={() => void revoke(true)}>Generează nou</button>
                    </div>
                    {netError && <div role="alert" style={{ color: C.warn, fontSize: '0.8rem' }}>Conexiunea cu serverul s-a întrerupt. Reîncerc automat… Fișierele primite deja nu se pierd.</div>}
                  </div>
                </>
              ) : pairStatus === 'creating' || pairStatus === 'idle' ? (
                <div style={{ color: C.muted, display: 'flex', gap: '0.5rem', alignItems: 'center' }}><Spinner /> Se generează codul…</div>
              ) : (
                <div role="alert" style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                  <div style={{ color: pairStatus === 'error' ? C.err : C.warn, fontSize: '0.95rem' }}>
                    {pairStatus === 'expired' && 'Codul a expirat. Fișierele primite deja rămân mai jos.'}
                    {pairStatus === 'revoked' && 'Codul a fost revocat: telefonul nu mai poate trimite. Fișierele primite rămân mai jos.'}
                    {pairStatus === 'error' && (pairError || 'Nu s-a putut genera codul.')}
                  </div>
                  <div><button type="button" style={smallBtn} onClick={() => void createPairing()}>Generează cod nou</button></div>
                </div>
              )}
            </div>

            {phoneUsable.length > 1 && multiple && (
              <div style={{ marginBottom: '0.6rem' }}>
                <button type="button" style={smallBtn} onClick={() => void pickAll(phoneUsable)}>{useLabel} — toate ({phoneUsable.length})</button>
              </div>
            )}
            <InboxGrid items={phoneItems} accept={accept} useLabel={useLabel} busy={busy} errors={errors} onUse={i => void pickOne(i)} onIgnore={i => void ignore(i)}
              empty="Încă nimic. Fișierele trimise de pe telefon apar aici." />
          </div>
        ) : (
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.75rem', flexWrap: 'wrap' }}>
              <div style={{ color: C.gold, fontSize: '0.95rem' }}>Încărcate de pe telefon</div>
              <span style={{ color: C.dim, fontSize: '0.75rem' }}>nefolosite încă · din /admin/telefon și din codurile QR</span>
              <button type="button" style={{ ...smallBtn, marginLeft: 'auto', padding: '0.3rem 0.6rem' }} onClick={() => void loadLibrary()}>↻ Reîncarcă</button>
            </div>
            {libUsable.length > 1 && multiple && (
              <div style={{ marginBottom: '0.6rem' }}>
                <button type="button" style={smallBtn} onClick={() => void pickAll(libUsable)}>{useLabel} — toate ({libUsable.length})</button>
              </div>
            )}
            {libError && <div role="alert" style={{ color: C.err, fontSize: '0.85rem', marginBottom: '0.5rem' }}>✗ {libError}</div>}
            {library === null && !libError ? (
              <div style={{ color: C.muted, display: 'flex', gap: '0.5rem', alignItems: 'center' }}><Spinner /> Se încarcă…</div>
            ) : (
              <InboxGrid items={library ?? []} accept={accept} useLabel={useLabel} busy={busy} errors={errors} onUse={i => void pickOne(i)} onIgnore={i => void ignore(i)}
                empty={<>Nimic aici. Pe telefon, deschide <strong>/admin/telefon</strong> (logat ca admin) sau folosește „📱 De pe telefon”.</>} />
            )}
          </div>
        )}
      </div>
    </div>
  , document.body)
}

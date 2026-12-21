'use client'

// Componenta comună pentru alegerea media în admin: „Încarcă de pe calculator”, „🗂 Din bibliotecă”
// și „📱 De pe telefon”. Folosită de câmpurile cu o singură poză (copertă, icoană, poza Părintelui),
// de galerii (MediaGallery, galeria cărților) și de editorul de text (inserare inline).
// Formularul primește mereu același lucru: adrese publice din Storage (PickedMedia), ca la un upload obișnuit.

import { useCallback, useEffect, useRef, useState } from 'react'
import { formatBytes } from '@/lib/imageOptimizer'
import { uploadImage } from '@/lib/mediaUpload'
import { prepareImage, videoMime } from '@/lib/media/clientPrepare'
import { sendVideo } from '@/lib/media/xhr'
import MediaPanel, { type PanelTab } from './MediaPanel'
import { C, Spinner, smallBtn, type Accept, type InboxItem, type PickedMedia } from './types'

export type { PickedMedia } from './types'

export interface MediaPickerHandle { openComputer: () => void }

interface Props {
  /** Galerie / inserare multiplă (true) sau un singur câmp (false). */
  multiple?: boolean
  /** 'media' = poze și video (doar editorul de text); implicit doar poze. */
  accept?: Accept
  /** Eticheta butonului de folosire din panouri, după context. */
  useLabel?: string
  /** Eticheta butonului de încărcare de pe calculator. */
  computerLabel?: string
  /** Primește fiecare fișier pe măsură ce e gata. Poate arunca: eroarea apare în rezumat. */
  onPick: (items: PickedMedia[]) => void | Promise<void>
  /** Câte mai încap (galerie). */
  remaining?: number
  /** Galeria încarcă și o miniatură separată. */
  withThumbnails?: boolean
  /** Anunță părintele cât timp se încarcă (ex. ca să nu se salveze formularul între timp). */
  onBusyChange?: (busy: boolean) => void
  /** Pentru zona goală a galeriei („click pentru a adăuga poze”). */
  handleRef?: React.RefObject<MediaPickerHandle | null>
  primary?: boolean
  style?: React.CSSProperties
}

interface Summary { ok: number; total: number; failures: { name: string; reason: string }[]; skipped: number }

const fmt = (bytes: number) => formatBytes(bytes).replace('.', ',')

export default function MediaPicker({
  multiple = false, accept = 'image', useLabel, computerLabel, onPick, remaining, withThumbnails = false,
  onBusyChange, handleRef, primary = false, style,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState('')
  const [summary, setSummary] = useState<Summary | null>(null)
  const [panel, setPanel] = useState<{ open: boolean; tab: PanelTab }>({ open: false, tab: 'phone' })

  const label = useLabel ?? (multiple ? (accept === 'media' ? 'Inserează' : 'Adaugă în galerie') : 'Folosește')

  useEffect(() => {
    if (handleRef) handleRef.current = { openComputer: () => inputRef.current?.click() }
  }, [handleRef])

  useEffect(() => {
    onBusyChange?.(busy)
    return () => { if (busy) onBusyChange?.(false) }
  }, [busy, onBusyChange])

  // Avertisment dacă pagina e închisă în timpul încărcării.
  useEffect(() => {
    if (!busy) return
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [busy])

  // Un video de pe calculator trece prin același inbox ca cele de pe telefon, apoi e „folosit” imediat.
  async function uploadVideo(file: File, mime: string): Promise<PickedMedia> {
    const r = await sendVideo('/api/admin/media/phone/video', file, mime, f => setStatus(`${file.name} · ${Math.round(f * 100)}%`))
    if (!r.ok) throw new Error(r.error)
    const item = r.item as unknown as InboxItem
    const res = await fetch(`/api/admin/media/inbox/${item.id}/use`, { method: 'POST' })
    const used = await res.json().catch(() => null) as InboxItem | null
    if (!res.ok || !used) throw new Error('Video-ul a ajuns, dar nu a putut fi mutat în bibliotecă. Îl găsești în „Din bibliotecă”.')
    return { url: used.url, kind: 'video', mime: used.mime }
  }

  async function uploadOne(original: File): Promise<PickedMedia> {
    const vmime = accept === 'media' ? videoMime(original) : null
    if (vmime) return uploadVideo(original, vmime)
    const { file, thumb, originalSize } = await prepareImage(original, { thumbnail: withThumbnails, onStatus: setStatus })
    setStatus(file === original ? `${original.name} (${fmt(originalSize)}) · Se încarcă...` : `${fmt(originalSize)} → ${fmt(file.size)} · Se încarcă...`)
    const url = await uploadImage(file)
    // Miniatura e opțională: fără ea se afișează poza principală.
    const thumbnailUrl = thumb ? await uploadImage(thumb, { thumbnail: true }).catch(() => undefined) : undefined
    return { url, thumbnailUrl, kind: 'image', mime: file.type }
  }

  async function handleFiles(list: FileList | null) {
    if (!list?.length) return
    const all = Array.from(list)
    const cap = remaining ?? Infinity
    const files = multiple ? all.slice(0, Math.max(cap, 0)) : all.slice(0, 1)
    if (!files.length) { setError('Galeria e plină.'); return }

    setBusy(true)
    setError('')
    setSummary(null)
    setProgress({ done: 0, total: files.length })
    const failures: Summary['failures'] = []
    let ok = 0
    for (const [i, file] of files.entries()) {
      try {
        const picked = await uploadOne(file)
        await onPick([picked])
        ok++
      } catch (err) {
        const reason = err instanceof Error ? err.message.replace(`${file.name}: `, '') : 'Eroare necunoscută'
        failures.push({ name: file.name, reason })
      }
      setProgress({ done: i + 1, total: files.length })
    }
    if (multiple) setSummary({ ok, total: files.length, failures, skipped: all.length - files.length })
    else if (failures.length) setError(failures[0].reason)
    setBusy(false)
    setStatus('')
    setProgress(null)
    if (inputRef.current) inputRef.current.value = ''
  }

  const openPanel = (tab: PanelTab) => setPanel({ open: true, tab })
  const closePanel = useCallback(() => setPanel(p => ({ ...p, open: false })), [])
  const setTab = useCallback((tab: PanelTab) => setPanel(p => ({ ...p, tab })), [])
  const full = remaining !== undefined && remaining <= 0
  const computerText = computerLabel ?? 'Încarcă de pe calculator'

  return (
    <span data-media-picker={label} style={{ display: 'inline-flex', flexDirection: 'column', gap: '0.35rem', maxWidth: '100%', ...style }}>
      <input
        ref={inputRef}
        type="file"
        accept={accept === 'media' ? 'image/*,.heic,.heif,video/mp4,video/quicktime,video/webm' : 'image/*,.heic,.heif'}
        multiple={multiple}
        onChange={e => void handleFiles(e.target.files)}
        style={{ display: 'none' }}
        aria-hidden
        data-testid="media-picker-file"
      />
      <span style={{ display: 'inline-flex', gap: '0.4rem', flexWrap: 'wrap' }}>
        <button type="button" onClick={() => { setError(''); inputRef.current?.click() }} disabled={busy || full}
          style={{ ...smallBtn, ...(primary ? { backgroundColor: C.red, color: C.ink, border: 'none' } : {}), cursor: busy || full ? 'not-allowed' : 'pointer', opacity: full ? 0.5 : 1 }}>
          {busy ? <><Spinner /> Se încarcă...</> : <>📎 {computerText}</>}
        </button>
        <button type="button" onClick={() => openPanel('library')} disabled={full} style={{ ...smallBtn, opacity: full ? 0.5 : 1 }} title="Fișiere încărcate de pe telefon, încă nefolosite">
          🗂 Din bibliotecă
        </button>
        <button type="button" onClick={() => openPanel('phone')} disabled={full} style={{ ...smallBtn, opacity: full ? 0.5 : 1 }} title="Scanează un cod QR cu telefonul">
          📱 De pe telefon
        </button>
      </span>

      {busy && (progress?.total ?? 0) > 1 && (
        <span style={{ display: 'block', minWidth: 200 }}>
          <span style={{ display: 'block', backgroundColor: '#1A1008', borderRadius: '4px', height: '5px', overflow: 'hidden' }}>
            <span style={{ display: 'block', backgroundColor: C.gold, height: '100%', width: `${(progress!.done / progress!.total) * 100}%`, transition: 'width 0.3s' }} />
          </span>
          <span style={{ color: C.dim, fontSize: '0.72rem' }}>{progress!.done} / {progress!.total}</span>
        </span>
      )}
      {busy && status && <span style={{ color: C.warn, fontSize: '0.75rem', fontFamily: 'Georgia, serif' }}>⚡ {status}</span>}
      {error && <span role="alert" style={{ color: C.err, fontFamily: 'Georgia, serif', fontSize: '0.75rem' }}>✗ {error}</span>}
      {summary && (
        <span style={{ display: 'block', fontFamily: 'Georgia, serif', fontSize: '0.8rem', padding: '0.5rem 0.75rem', backgroundColor: C.bg2, borderRadius: '4px', border: `1px solid ${summary.failures.length ? '#3A1010' : '#1A1008'}` }}>
          <span style={{ display: 'block', color: summary.failures.length ? C.err : C.ok }}>
            {summary.failures.length ? '✗' : '✓'} {summary.ok} din {summary.total} {summary.total === 1 ? 'fișier încărcat' : 'fișiere încărcate'}.
          </span>
          {summary.failures.length > 0 && (
            <ul style={{ margin: '0.35rem 0 0', paddingLeft: '1.1rem', color: '#C06050' }}>
              {summary.failures.map((f, i) => <li key={i}><strong>{f.name}</strong>: {f.reason}</li>)}
            </ul>
          )}
          {summary.skipped > 0 && (
            <span style={{ display: 'block', color: C.warn, marginTop: '0.35rem' }}>
              {summary.skipped} {summary.skipped === 1 ? 'fișier nu a fost adăugat' : 'fișiere nu au fost adăugate'}: galeria e plină.
            </span>
          )}
        </span>
      )}

      <MediaPanel
        open={panel.open}
        tab={panel.tab}
        onTab={setTab}
        onClose={closePanel}
        accept={accept}
        multiple={multiple}
        useLabel={label}
        onPick={onPick}
        remaining={remaining}
      />
    </span>
  )
}

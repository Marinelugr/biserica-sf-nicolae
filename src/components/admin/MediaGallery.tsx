'use client'

import { useState, useEffect, useRef, useCallback } from 'react'
import { attachMedia } from '@/lib/mediaUpload'
import SignToggle, { type SignedVersion } from '@/components/admin/media/SignToggle'
import MediaPicker, { type MediaPickerHandle, type PickedMedia } from '@/components/admin/media/MediaPicker'
import { movePending, removePending, setPendingCaption, type PendingMedia } from '@/lib/pendingMedia'
import { describeLoadFailure } from '@/lib/imageLoad'

interface MediaItem {
  id: string
  url: string
  thumbnailUrl?: string
  caption: string | null
  order: number
}

interface Props {
  entityType: string
  /** null = formular nou, nesalvat: pozele rămân „în așteptare” la părinte până la salvare. */
  entityId: string | null
  maxPhotos?: number
  pending?: PendingMedia[]
  onPendingChange?: (items: PendingMedia[]) => void
  /** Textul afișat în modul „în așteptare”, în locul butonului de salvare. */
  pendingNote?: string
  /** Anunță părintele cât timp se încarcă poze (ex. ca să nu se salveze formularul între timp). */
  onUploadingChange?: (uploading: boolean) => void
}

const inp: React.CSSProperties = { width: '100%', backgroundColor: '#1A1008', border: '1px solid #2A1A0A', borderRadius: '4px', padding: '0.45rem 0.7rem', color: '#F2EBD9', fontSize: '0.82rem', fontFamily: 'Georgia, serif', outline: 'none', boxSizing: 'border-box' }

function Spinner() {
  return (
    <span style={{ display: 'inline-block', width: '12px', height: '12px', border: '2px solid #3A2A0A', borderTopColor: '#C9A84C', borderRadius: '50%', animation: 'spin 0.7s linear infinite', flexShrink: 0 }}>
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
    </span>
  )
}

const NO_PENDING: PendingMedia[] = []

// Miniatura, apoi poza principală; dacă nici aceasta nu se încarcă (ex. .heic în Chrome),
// un chenar cu motivul, în loc de o imagine de înălțime zero.
function GalleryImage({ item, onBroken }: { item: MediaItem; onBroken: (id: string) => void }) {
  const [src, setSrc] = useState(item.thumbnailUrl || item.url)
  const [broken, setBroken] = useState(false)
  const [contentType, setContentType] = useState<string | null>(null)

  function handleError() {
    if (src !== item.url) { setSrc(item.url); return }
    setBroken(true)
    onBroken(item.id)
    fetch(item.url, { method: 'HEAD' })
      .then(res => { if (res.ok) setContentType(res.headers.get('content-type')) })
      .catch(() => {})
  }

  if (broken) {
    const { detail } = describeLoadFailure(item.url, contentType)
    return (
      <div style={{ minHeight: '120px', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '0.3rem', margin: '0.35rem', padding: '0.75rem 0.5rem', border: '1px dashed #6A2020', borderRadius: '4px', textAlign: 'center', fontFamily: 'Georgia, serif' }}>
        <span style={{ color: '#CA4A4A', fontSize: '0.8rem' }}>Poza nu se poate afișa</span>
        {detail && <span style={{ color: '#8B6014', fontSize: '0.72rem' }}>{detail}</span>}
      </div>
    )
  }

  return <img src={src} alt={item.caption || ''} style={{ width: '100%', height: 'auto', display: 'block' }} onError={handleError} />
}

function newTempId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

export default function MediaGallery({ entityType, entityId, maxPhotos = 50, pending = NO_PENDING, onPendingChange, pendingNote = 'Ordinea și descrierile se salvează odată cu știrea.', onUploadingChange }: Props) {
  const isPending = entityId === null
  const [items, setItems] = useState<MediaItem[]>([])
  const [loading, setLoading] = useState(!isPending)
  const [uploading, setUploading] = useState(false)
  const [saving, setSaving] = useState(false)
  // Pozele care nu se încarcă în browser (stare de eroare din GalleryImage, nu după extensie).
  const [broken, setBroken] = useState<Set<string>>(() => new Set())
  const [cleaning, setCleaning] = useState<{ done: number; total: number } | null>(null)
  const [cleanResult, setCleanResult] = useState<{ text: string; failed: boolean } | null>(null)
  const pickerRef = useRef<MediaPickerHandle | null>(null)

  // Ultima listă în așteptare, citită în bucla de încărcare (props-ul se schimbă între poze).
  const pendingRef = useRef(pending)
  useEffect(() => { pendingRef.current = pending }, [pending])
  // Idem pentru galeria salvată: ordinea noii poze = câte sunt deja.
  const itemsRef = useRef(items)
  useEffect(() => { itemsRef.current = items }, [items])

  const shown: MediaItem[] = isPending
    ? pending.map(p => ({ id: p.tempId, url: p.url, thumbnailUrl: p.thumbnailUrl, caption: p.caption, order: p.order }))
    : items

  const brokenShown = shown.filter(i => broken.has(i.id))

  const markBroken = useCallback((id: string) => {
    setBroken(prev => (prev.has(id) ? prev : new Set(prev).add(id)))
  }, [])

  function setPending(next: PendingMedia[]) {
    pendingRef.current = next
    onPendingChange?.(next)
  }

  const load = useCallback(async () => {
    if (entityId === null) return
    try {
      const res = await fetch(`/api/admin/media?entityType=${entityType}&entityId=${encodeURIComponent(entityId)}`)
      if (res.ok) setItems(await res.json())
    } finally {
      setLoading(false)
    }
  }, [entityType, entityId])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    onUploadingChange?.(uploading)
    // Dacă galeria dispare în timpul încărcării, părintele nu rămâne blocat.
    return () => { if (uploading) onUploadingChange?.(false) }
  }, [uploading, onUploadingChange])

  // Fiecare poză, imediat ce e gata (de pe calculator, din bibliotecă sau de pe telefon). La eroare,
  // MediaPicker o trece în rezumat. Fără reîncercare la atașare: un POST repetat ar dubla poza.
  async function addPicked(picked: PickedMedia[]) {
    for (const { url, thumbnailUrl, kind } of picked) {
      if (kind !== 'image') throw new Error('Galeria acceptă doar poze.')
      if (entityId === null) {
        const current = pendingRef.current
        setPending([...current, { tempId: newTempId(), url, thumbnailUrl, caption: '', order: current.length }])
      } else {
        const item = await attachMedia<MediaItem>({ url, thumbnailUrl, entityType, entityId, order: itemsRef.current.length })
        itemsRef.current = [...itemsRef.current, item]
        setItems(prev => [...prev, item])
      }
    }
  }

  async function handleDelete(id: string) {
    if (isPending) { setPending(removePending(pending, id)); return }
    await fetch(`/api/admin/media/${id}`, { method: 'DELETE' })
    setItems(prev => prev.filter(i => i.id !== id))
  }

  // Șterge doar înregistrările din galerie; fișierele din Storage rămân (se curăță separat).
  async function deleteBroken() {
    const targets = brokenShown
    const total = targets.length
    if (!total) return
    if (!confirm(`Se vor șterge ${total} ${total === 1 ? 'poză care nu se poate afișa' : 'poze care nu se pot afișa'}. Pozele care se văd rămân. Continui?`)) return
    setCleanResult(null)

    if (isPending) {
      setPending(targets.reduce((list, t) => removePending(list, t.id), pendingRef.current))
      setCleanResult({ text: `Am scos ${total} ${total === 1 ? 'poză' : 'poze'} din listă.`, failed: false })
      return
    }

    let failed = 0
    for (const [i, t] of targets.entries()) {
      setCleaning({ done: i + 1, total })
      try {
        const res = await fetch(`/api/admin/media/${t.id}`, { method: 'DELETE' })
        if (!res.ok) failed++
      } catch {
        failed++
      }
    }
    setCleaning(null)
    await load()
    setCleanResult(failed
      ? { text: `${failed} din ${total} poze nu au putut fi șterse. Încearcă din nou.`, failed: true }
      : { text: `Am șters ${total} ${total === 1 ? 'poză' : 'poze'}.`, failed: false })
  }

  // „Fără semn” / „Cu semn”: poza primește o adresă nouă (în galeria salvată, serverul a actualizat deja rândul)
  function replacePhoto(id: string, v: SignedVersion) {
    const next = { url: v.url, thumbnailUrl: v.thumbnailUrl ?? undefined }
    if (isPending) setPending(pendingRef.current.map(p => (p.tempId === id ? { ...p, ...next } : p)))
    else setItems(prev => prev.map(i => (i.id === id ? { ...i, ...next } : i)))
  }

  function move(index: number, dir: -1 | 1) {
    if (isPending) { setPending(movePending(pending, index, dir)); return }
    const next = [...items]
    const target = index + dir
    if (target < 0 || target >= next.length) return
    ;[next[index], next[target]] = [next[target], next[index]]
    next.forEach((item, i) => { item.order = i })
    setItems(next)
  }

  function updateCaption(id: string, caption: string) {
    if (isPending) { setPending(setPendingCaption(pending, id, caption)); return }
    setItems(prev => prev.map(i => i.id === id ? { ...i, caption } : i))
  }

  async function saveOrder() {
    setSaving(true)
    try {
      await fetch('/api/admin/media', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: items.map(({ id, caption, order }) => ({ id, caption, order })) }),
      })
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <div style={{ padding: '1rem', color: '#5A4020', fontFamily: 'Georgia, serif', fontSize: '0.875rem' }}>Se încarcă galeria...</div>

  return (
    <div>
      {/* Counter + actions */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
        <span style={{ color: '#5A4020', fontFamily: 'Georgia, serif', fontSize: '0.8rem', paddingTop: '0.5rem' }}>
          {shown.length} din {maxPhotos} poze
        </span>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'flex-start' }}>
          {isPending ? (
            <span style={{ color: '#5A4020', fontFamily: 'Georgia, serif', fontSize: '0.78rem', alignSelf: 'center' }}>
              {pendingNote}
            </span>
          ) : shown.length > 0 && (
            <button type="button"
              onClick={saveOrder}
              disabled={saving}
              style={{ backgroundColor: saving ? '#1A1008' : '#1E1208', color: '#C9A84C', border: '1px solid #2A1A0A', borderRadius: '4px', padding: '0.4rem 0.875rem', fontFamily: 'Georgia, serif', fontSize: '0.8rem', cursor: saving ? 'not-allowed' : 'pointer' }}
            >
              {saving ? 'Se salvează...' : '💾 Salvează ordine & captions'}
            </button>
          )}
          <MediaPicker
            multiple
            primary
            computerLabel="Adaugă poze"
            useLabel="Adaugă în galerie"
            remaining={maxPhotos - shown.length}
            onPick={addPicked}
            onBusyChange={setUploading}
            handleRef={pickerRef}
          />
        </div>
      </div>

      {(brokenShown.length > 0 || cleaning) && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem', fontFamily: 'Georgia, serif', fontSize: '0.8rem', marginBottom: '0.75rem', padding: '0.5rem 0.75rem', backgroundColor: '#1A0606', borderRadius: '4px', border: '1px solid #6A2020', color: '#E06A5A' }}>
          <span>
            {cleaning
              ? `Se șterg ${cleaning.done} din ${cleaning.total}…`
              : brokenShown.length === 1
                ? '✗ 1 poză nu se poate afișa. Șterge-o (✕) și încarc-o din nou ca JPG.'
                : `✗ ${brokenShown.length} poze nu se pot afișa. Șterge-le (✕) și încarcă-le din nou ca JPG.`}
          </span>
          <button type="button"
            onClick={deleteBroken}
            disabled={!!cleaning || uploading}
            style={{ backgroundColor: '#8B1A1A', color: '#F2EBD9', border: 'none', borderRadius: '4px', padding: '0.35rem 0.75rem', fontFamily: 'Georgia, serif', fontSize: '0.78rem', cursor: (cleaning || uploading) ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', gap: '0.4rem' }}
          >
            {cleaning ? <><Spinner /> Se șterg...</> : '🗑 Șterge pozele nefuncționale'}
          </button>
        </div>
      )}

      {cleanResult && !cleaning && (
        <div style={{ color: cleanResult.failed ? '#CA4A4A' : '#7A9A50', fontFamily: 'Georgia, serif', fontSize: '0.8rem', marginBottom: '0.75rem' }}>
          {cleanResult.failed ? '✗' : '✓'} {cleanResult.text}
        </div>
      )}

      {shown.length === 0 ? (
        <div
          onClick={() => pickerRef.current?.openComputer()}
          style={{ padding: '3rem 1rem', textAlign: 'center', color: '#3A2A0A', fontFamily: 'Georgia, serif', fontSize: '0.875rem', border: '1px dashed #2A1A0A', borderRadius: '6px', cursor: 'pointer' }}
        >
          Nicio imagine. Click pentru a adăuga poze.<br />
          <span style={{ fontSize: '0.75rem', color: '#2A1A0A', marginTop: '0.4rem', display: 'block' }}>
            JPG, PNG, WebP, HEIC — compresie automată WebP
          </span>
          <span style={{ fontSize: '0.75rem', color: '#5A4020', marginTop: '0.25rem', display: 'block' }}>
            Poți alege mai multe poze deodată.
          </span>
        </div>
      ) : (
        <div className="mg-grid">
          {shown.map((item, i) => (
            <div key={item.id} className="mg-item" style={{ backgroundColor: '#0A0704', border: '1px solid #2A1A0A', borderRadius: '6px', overflow: 'hidden' }}>
              <div style={{ position: 'relative' }}>
                <GalleryImage key={item.url} item={item} onBroken={markBroken} />
                <button type="button"
                  onClick={() => handleDelete(item.id)}
                  style={{ position: 'absolute', top: '0.35rem', right: '0.35rem', backgroundColor: 'rgba(90,10,10,0.9)', border: 'none', borderRadius: '3px', color: '#F2EBD9', cursor: 'pointer', padding: '0.15rem 0.4rem', fontSize: '0.75rem', lineHeight: 1.4 }}
                >✕</button>
              </div>
              <div style={{ padding: '0.5rem' }}>
                <input
                  value={item.caption || ''}
                  onChange={e => updateCaption(item.id, e.target.value)}
                  placeholder="Caption..."
                  style={inp}
                />
                <div style={{ display: 'flex', gap: '0.3rem', marginTop: '0.4rem', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                  <span style={{ marginRight: 'auto' }}><SignToggle url={item.url} mediaItemId={isPending ? undefined : item.id} onChange={v => replacePhoto(item.id, v)} /></span>
                  <button type="button"
                    onClick={() => move(i, -1)}
                    disabled={i === 0}
                    style={{ backgroundColor: 'transparent', color: i === 0 ? '#2A1A0A' : '#9B8050', border: '1px solid #2A1A0A', borderRadius: '3px', padding: '0.15rem 0.4rem', fontSize: '0.7rem', cursor: i === 0 ? 'default' : 'pointer' }}
                  >↑ Sus</button>
                  <button type="button"
                    onClick={() => move(i, 1)}
                    disabled={i === shown.length - 1}
                    style={{ backgroundColor: 'transparent', color: i === shown.length - 1 ? '#2A1A0A' : '#9B8050', border: '1px solid #2A1A0A', borderRadius: '3px', padding: '0.15rem 0.4rem', fontSize: '0.7rem', cursor: i === shown.length - 1 ? 'default' : 'pointer' }}
                  >↓ Jos</button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
      <style>{`
        .mg-grid { columns: 5; column-gap: 0.875rem; }
        .mg-item { break-inside: avoid; margin-bottom: 0.875rem; }
        @media (max-width: 1200px) { .mg-grid { columns: 4; } }
        @media (max-width: 900px)  { .mg-grid { columns: 3; } }
        @media (max-width: 600px)  { .mg-grid { columns: 2; } }
      `}</style>
    </div>
  )
}

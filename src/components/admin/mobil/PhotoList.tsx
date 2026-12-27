'use client'
import { useEffect, useRef, useState } from 'react'
import { move } from '@/lib/mobile/order'
import type { LocalPhoto, UploadState } from './engine'

interface Props {
  photos: LocalPhoto[]
  coverId: string | null
  uploads: Map<string, UploadState>
  onReorder: (photos: LocalPhoto[]) => void
  onRemove: (id: string) => void
  onRotate: (id: string) => void
  onCover: (id: string) => void
  onSign: (id: string, sign: boolean) => void
  onRetry: (id: string) => void
}

/** Previzualizare locală pentru pozele încă netrimise (din IndexedDB), eliberată la demontare. */
function useLocalPreview(photo: LocalPhoto): string | null {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!photo.local) return
    let objectUrl: string | null = null
    let alive = true
    import('./idb').then(({ idbGet, BLOBS }) => idbGet<{ blob: Blob }>(BLOBS, photo.id)).then(rec => {
      if (!alive || !rec) return
      objectUrl = URL.createObjectURL(rec.blob)
      setUrl(objectUrl)
    }).catch(() => {})
    return () => { alive = false; if (objectUrl) URL.revokeObjectURL(objectUrl) }
  }, [photo.id, photo.local])
  return photo.local ? url : null
}

function Row({ photo, index, count, isCover, upload, p, dragging, over, onHandleDown }: {
  photo: LocalPhoto; index: number; count: number; isCover: boolean; upload: UploadState | undefined; p: Props
  dragging: boolean; over: boolean; onHandleDown: (e: React.PointerEvent, index: number) => void
}) {
  const preview = useLocalPreview(photo)
  const src = photo.thumbnailUrl || photo.url || preview
  const status = photo.local ? upload?.status ?? 'queued' : 'done'
  return (
    <li className={`m-photo${dragging ? ' dragging' : ''}${over ? ' over' : ''}`} data-index={index} data-testid="photo" data-photo-id={photo.id} data-status={status} data-w={photo.width ?? ''} data-h={photo.height ?? ''}>
      <span className="handle" onPointerDown={e => onHandleDown(e, index)} aria-hidden="true" data-testid="drag-handle">⠿</span>
      {src ? <img className="thumb" src={src} alt="" loading="lazy" decoding="async" /> : <span className="thumb" />}
      <div className="grow" style={{ minWidth: 0, flex: 1 }}>
        <div className="m-sub" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {index + 1}. {isCover ? '★ Copertă · ' : ''}{photo.name || 'poză'}
        </div>
        {status === 'uploading' || status === 'queued' ? (
          <div className="m-progress" style={{ marginTop: 6 }} aria-label={`Încărcare ${Math.round((upload?.progress ?? 0) * 100)}%`}><i style={{ width: `${Math.round((upload?.progress ?? 0) * 100)}%` }} /></div>
        ) : status === 'error' ? (
          <button type="button" className="m-btn small danger" style={{ marginTop: 4, minHeight: 36 }} onClick={() => p.onRetry(photo.id)} data-testid="retry">↻ Reîncearcă</button>
        ) : null}
        {status === 'error' && <div className="m-sub" style={{ color: 'var(--m-err)' }}>{upload?.error}</div>}
        {status === 'queued' && upload?.error && <div className="m-sub">Se reîncearcă singur…</div>}
      </div>
      <div className="btns">
        <button type="button" onClick={() => p.onReorder(move(p.photos, index, index - 1))} disabled={index === 0} aria-label={`Mută poza ${index + 1} mai sus`} data-testid="up">↑</button>
        <button type="button" onClick={() => p.onRotate(photo.id)} disabled={!!photo.local} aria-label={`Rotește poza ${index + 1}`} data-testid="rotate">⟳</button>
        <button type="button" onClick={() => p.onCover(photo.id)} aria-pressed={isCover} aria-label={`Fă poza ${index + 1} copertă`} data-testid="cover">★</button>
        <button type="button" onClick={() => p.onReorder(move(p.photos, index, index + 1))} disabled={index === count - 1} aria-label={`Mută poza ${index + 1} mai jos`} data-testid="down">↓</button>
        {photo.signed === undefined ? <span /> : (
          <button type="button" className="sign" onClick={() => p.onSign(photo.id, !photo.signed)} disabled={!!photo.local || status !== 'done' || upload?.status === 'uploading'} aria-pressed={photo.signed} aria-label={photo.signed ? `Scoate semnul de pe poza ${index + 1}` : `Pune semnul pe poza ${index + 1}`} data-testid="sign">semn</button>
        )}
        <button type="button" onClick={() => p.onRemove(photo.id)} aria-label={`Șterge poza ${index + 1}`} data-testid="remove">✕</button>
      </div>
    </li>
  )
}

/** Lista pozelor: reordonare prin tragere (touch), butoane sus/jos, rotire, copertă, ștergere dintr-o atingere. */
export default function PhotoList(props: Props) {
  const { photos, coverId, uploads } = props
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const scrollRaf = useRef<number | null>(null)
  const lastY = useRef(0)
  const cover = coverId && photos.some(p => p.id === coverId) ? coverId : photos[0]?.id

  function indexAt(y: number): number | null {
    const el = document.elementFromPoint(window.innerWidth / 2, y)?.closest('[data-index]') as HTMLElement | null
    return el ? Number(el.dataset.index) : null
  }

  function autoScroll() {
    const y = lastY.current
    const edge = 90
    const scroller = listRef.current?.closest('.m-scroll') ?? document.scrollingElement
    if (y < edge) scroller?.scrollBy(0, -12)
    else if (y > window.innerHeight - edge - 80) scroller?.scrollBy(0, 12)
    scrollRaf.current = requestAnimationFrame(autoScroll)
  }

  function onHandleDown(e: React.PointerEvent, index: number) {
    e.preventDefault()
    ;(e.target as HTMLElement).setPointerCapture?.(e.pointerId)
    lastY.current = e.clientY
    setDrag({ from: index, to: index })
    scrollRaf.current = requestAnimationFrame(autoScroll)
    const moveFn = (ev: PointerEvent) => {
      lastY.current = ev.clientY
      const i = indexAt(ev.clientY)
      if (i !== null) setDrag(d => (d && d.to !== i ? { ...d, to: i } : d))
    }
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', moveFn)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      if (scrollRaf.current) cancelAnimationFrame(scrollRaf.current)
      const to = ev.type === 'pointercancel' ? null : indexAt(ev.clientY)
      setDrag(null)
      if (to !== null && to !== index) props.onReorder(move(props.photos, index, to))
    }
    window.addEventListener('pointermove', moveFn)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  return (
    <ul className="m-list" ref={listRef} data-testid="photo-list">
      {photos.map((ph, i) => (
        <Row key={ph.id} photo={ph} index={i} count={photos.length} isCover={ph.id === cover} upload={uploads.get(ph.id)} p={props}
          dragging={drag?.from === i} over={!!drag && drag.to === i && drag.from !== i} onHandleDown={onHandleDown} />
      ))}
    </ul>
  )
}

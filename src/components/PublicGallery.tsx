'use client'

import { useState, useEffect, useRef, useCallback } from 'react'

interface GalleryItem {
  id: string
  url: string
  thumbnailUrl?: string | null
  caption: string | null
  width?: number | null
  height?: number | null
}

/** Raportul lățime/înălțime: din baza de date, altfel măsurat la încărcare, altfel 4:3 până se încarcă. */
export function galleryRatio(item: Pick<GalleryItem, 'width' | 'height'>, measured?: number): number {
  const r = item.width && item.height ? item.width / item.height : measured ?? 4 / 3
  return Math.min(4, Math.max(0.25, r))
}

/** Înălțimea țintă a rândului (px); rândurile se întind pe toată lățimea fără decupare (vezi .pg-just). */
const ROW_HEIGHT = 200

interface Props {
  items: GalleryItem[]
}

export default function PublicGallery({ items }: Props) {
  const [lightbox, setLightbox] = useState<number | null>(null)
  const [fade, setFade] = useState(true)
  const [showHint, setShowHint] = useState(false)
  const touchStartX = useRef(0)
  const touchStartY = useRef(0)
  const hintShown = useRef(false)
  const [measured, setMeasured] = useState<Record<string, number>>({})

  function measure(item: GalleryItem, el: HTMLImageElement) {
    if ((item.width && item.height) || !el.naturalWidth || !el.naturalHeight) return
    setMeasured(m => (m[item.id] ? m : { ...m, [item.id]: el.naturalWidth / el.naturalHeight }))
  }

  const open = useCallback((i: number) => {
    setLightbox(i)
    setFade(true)
    if (!hintShown.current) {
      setShowHint(true)
      hintShown.current = true
      setTimeout(() => setShowHint(false), 2500)
    }
  }, [])

  const close = useCallback(() => setLightbox(null), [])

  const go = useCallback((dir: 1 | -1) => {
    setFade(false)
    setTimeout(() => {
      setLightbox(i => i != null ? (i + dir + items.length) % items.length : null)
      setFade(true)
    }, 120)
  }, [items.length])

  // Keyboard navigation
  useEffect(() => {
    if (lightbox === null) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'ArrowLeft') go(-1)
      else if (e.key === 'ArrowRight') go(1)
      else if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [lightbox, go, close])

  // Prevent body scroll when lightbox open
  useEffect(() => {
    document.body.style.overflow = lightbox !== null ? 'hidden' : ''
    return () => { document.body.style.overflow = '' }
  }, [lightbox])

  if (!items.length) return null

  return (
    <>
      {/* Rânduri justificate: fiecare poză are lățimea proporțională cu raportul ei (flex-grow), iar înălțimea
          vine din același raport (padding-bottom): rândul se umple fără goluri și fără decupare. */}
      <div className="pg-just" data-testid="public-gallery">
        {items.map((item, i) => {
          const r = galleryRatio(item, measured[item.id])
          return (
            <button
              type="button"
              key={item.id}
              className="pg-item"
              onClick={() => open(i)}
              aria-label={item.caption || `Fotografia ${i + 1}`}
              style={{ flexGrow: r, flexBasis: `${r * ROW_HEIGHT}px`, ['--r' as string]: r }}
            >
              <i aria-hidden="true" style={{ display: 'block', paddingBottom: `${100 / r}%` }} />
              <img
                src={item.thumbnailUrl || item.url}
                alt={item.caption || ''}
                loading="lazy"
                decoding="async"
                width={item.width ?? undefined}
                height={item.height ?? undefined}
                // o poză încărcată înainte ca React să pornească nu mai dă onLoad: o măsurăm din ref
                ref={el => { if (el?.complete) measure(item, el) }}
                onLoad={e => measure(item, e.currentTarget)}
                onError={e => { const el = e.target as HTMLImageElement; if (item.thumbnailUrl && el.src !== item.url) el.src = item.url }}
              />
              {item.caption && <span className="pg-cap">{item.caption}</span>}
            </button>
          )
        })}
        <span aria-hidden="true" className="pg-fill" />
      </div>
      <style>{`
        .pg-just { display: flex; flex-wrap: wrap; gap: 6px; align-items: flex-start; }
        .pg-just .pg-item { position: relative; padding: 0; margin: 0; border: 0; cursor: pointer; border-radius: 8px; overflow: hidden; background: rgba(10, 18, 44, 0.7); min-width: 0; }
        .pg-just .pg-item img { position: absolute; inset: 0; width: 100%; height: 100%; display: block; object-fit: cover; transition: transform .25s; }
        .pg-just .pg-item:hover img { transform: scale(1.03); }
        .pg-just .pg-item:focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }
        .pg-just .pg-cap { position: absolute; left: 0; right: 0; bottom: 0; padding: 0.4rem 0.6rem calc(0.4rem + 9% / var(--r)); /* descrierea stă deasupra semnului de jos */ color: var(--ink); font-size: 14px; line-height: 1.35; text-align: left; background: linear-gradient(transparent, rgba(3, 6, 16, 0.85)); }
        /* ultimul rând nu se întinde peste măsură (umplutura ia restul) */
        .pg-just .pg-fill { flex-grow: 999; flex-basis: 0; height: 0; }
        @media (max-width: 640px) { .pg-just .pg-item { flex-basis: calc(var(--r) * 120px) !important; } .pg-just { gap: 4px; } }
      `}</style>

      {lightbox !== null && (
        <div
          style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(3, 6, 16, 0.96)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}
          onClick={close}
          // Touch swipe handlers
          onTouchStart={e => {
            touchStartX.current = e.touches[0].clientX
            touchStartY.current = e.touches[0].clientY
          }}
          onTouchEnd={e => {
            const dx = touchStartX.current - e.changedTouches[0].clientX
            const dy = touchStartY.current - e.changedTouches[0].clientY
            if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
              go(dx > 0 ? 1 : -1)
            }
          }}
        >
          {/* Prev button */}
          <button
            onClick={e => { e.stopPropagation(); go(-1) }}
            style={{ position: 'absolute', left: '0.75rem', top: '50%', transform: 'translateY(-50%)', backgroundColor: 'rgba(5,10,26,0.7)', border: '1px solid var(--gold-d)', color: 'var(--gold)', borderRadius: '50%', width: '48px', height: '48px', cursor: 'pointer', fontSize: '1.4rem', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'background 0.15s', zIndex: 10 }}
            aria-label="Fotografie anterioară"
          >‹</button>

          {/* Image area */}
          <div
            onClick={e => e.stopPropagation()}
            style={{ maxWidth: '92vw', maxHeight: '92vh', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem', transition: 'opacity 0.12s', opacity: fade ? 1 : 0 }}
          >
            <img
              src={items[lightbox].url}
              alt={items[lightbox].caption || ''}
              style={{ maxWidth: '100%', maxHeight: '80vh', objectFit: 'contain', borderRadius: '14px', display: 'block' }}
            />
            {items[lightbox].caption && (
              <p style={{ color: 'var(--ink)', fontSize: '17px', textAlign: 'center', maxWidth: '600px', lineHeight: 1.5 }}>
                {items[lightbox].caption}
              </p>
            )}
            {/* Counter */}
            <span style={{ color: 'var(--mute)', fontSize: '15px' }}>
              {lightbox + 1} / {items.length}
            </span>
          </div>

          {/* Next button */}
          <button
            onClick={e => { e.stopPropagation(); go(1) }}
            style={{ position: 'absolute', right: '0.75rem', top: '50%', transform: 'translateY(-50%)', backgroundColor: 'rgba(5,10,26,0.7)', border: '1px solid var(--gold-d)', color: 'var(--gold)', borderRadius: '50%', width: '48px', height: '48px', cursor: 'pointer', fontSize: '1.4rem', display: 'flex', alignItems: 'center', justifyContent: 'center', transition: 'background 0.15s', zIndex: 10 }}
            aria-label="Fotografie următoare"
          >›</button>

          {/* Close button */}
          <button
            onClick={close}
            style={{ position: 'absolute', top: '0.875rem', right: '0.875rem', backgroundColor: 'rgba(0,0,0,0.6)', border: '1px solid var(--gold-d)', color: 'var(--ink)', borderRadius: '50%', width: '48px', height: '48px', cursor: 'pointer', fontSize: '1.1rem', zIndex: 10 }}
            aria-label="Închide"
          >✕</button>

          {/* Keyboard hint (desktop, first open only) */}
          {showHint && (
            <div style={{ position: 'absolute', bottom: '1.25rem', left: '50%', transform: 'translateX(-50%)', backgroundColor: 'rgba(0,0,0,0.7)', border: '1px solid var(--line)', color: 'var(--mute)', borderRadius: '999px', padding: '0.45rem 1rem', fontSize: '15px', whiteSpace: 'nowrap', pointerEvents: 'none', animation: 'fadein 0.3s ease' }}>
              ← → taste · swipe pe mobil · ESC pentru închidere
              <style>{`@keyframes fadein { from { opacity: 0; transform: translateX(-50%) translateY(6px); } to { opacity: 1; transform: translateX(-50%) translateY(0); } }`}</style>
            </div>
          )}
        </div>
      )}
    </>
  )
}

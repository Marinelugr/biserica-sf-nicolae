'use client'

import { C, Spinner, type Accept, type InboxItem } from './types'

interface Props {
  items: InboxItem[]
  accept: Accept
  useLabel: string
  busy: Record<string, 'use' | 'ignore' | undefined>
  errors: Record<string, string | undefined>
  onUse: (item: InboxItem) => void
  onIgnore: (item: InboxItem) => void
  empty: React.ReactNode
}

const fmtSize = (n: number) => (n >= 1024 * 1024 ? `${(n / (1024 * 1024)).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

/** Miniaturi cu acțiuni: „Folosește/Inserează/Adaugă în galerie” și „Ignoră”. */
export default function InboxGrid({ items, accept, useLabel, busy, errors, onUse, onIgnore, empty }: Props) {
  if (!items.length) return <div style={{ color: C.dim, fontSize: '0.85rem', padding: '1.25rem 0.5rem', textAlign: 'center' }}>{empty}</div>
  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '0.75rem' }}>
      {items.map(item => {
        const videoBlocked = item.kind === 'video' && accept === 'image'
        const state = busy[item.id]
        const uploading = item.status === 'uploading'
        return (
          <div key={item.id} data-testid="inbox-item" data-kind={item.kind} data-status={item.status}
            style={{ background: C.bg2, border: `1px solid ${item.status === 'used' ? '#3A4A20' : C.line}`, borderRadius: 6, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
            <div style={{ aspectRatio: '4/3', background: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative' }}>
              {uploading ? (
                <span style={{ color: C.muted, fontSize: '0.78rem', display: 'flex', gap: '0.4rem', alignItems: 'center' }}><Spinner /> Se trimite de pe telefon…</span>
              ) : item.kind === 'video' ? (
                <video src={item.url} muted playsInline preload="metadata" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={item.thumbnailUrl || item.url} alt={item.name || ''} loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
              )}
              {item.kind === 'video' && !uploading && <span style={{ position: 'absolute', left: 6, top: 6, background: 'rgba(0,0,0,0.7)', color: C.ink, fontSize: '0.7rem', padding: '0.1rem 0.35rem', borderRadius: 3 }}>🎬 video</span>}
              {item.status === 'used' && <span style={{ position: 'absolute', right: 6, top: 6, background: 'rgba(20,40,10,0.9)', color: '#B8D890', fontSize: '0.7rem', padding: '0.1rem 0.35rem', borderRadius: 3 }}>Folosit ✓</span>}
            </div>
            <div style={{ padding: '0.4rem 0.5rem', display: 'flex', flexDirection: 'column', gap: '0.35rem', flex: 1 }}>
              <div style={{ color: C.muted, fontSize: '0.7rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={item.name ?? ''}>
                {item.name || (item.kind === 'video' ? 'Video' : 'Poză')} · {fmtSize(item.size)}
              </div>
              {videoBlocked ? (
                <div style={{ color: C.warn, fontSize: '0.72rem' }}>Video-ul se poate insera doar în text (editor).</div>
              ) : (
                <button type="button" disabled={uploading || !!state} onClick={() => onUse(item)}
                  style={{ background: C.red, color: C.ink, border: 'none', borderRadius: 4, padding: '0.4rem 0.5rem', fontFamily: 'Georgia, serif', fontSize: '0.78rem', cursor: uploading || state ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.35rem', opacity: uploading ? 0.5 : 1 }}>
                  {state === 'use' ? <><Spinner /> Se pregătește…</> : useLabel}
                </button>
              )}
              {item.status !== 'used' && (
                <button type="button" disabled={!!state} onClick={() => onIgnore(item)}
                  style={{ background: 'transparent', color: C.muted, border: `1px solid ${C.line}`, borderRadius: 4, padding: '0.3rem 0.5rem', fontFamily: 'Georgia, serif', fontSize: '0.72rem', cursor: state ? 'not-allowed' : 'pointer' }}>
                  {state === 'ignore' ? 'Se șterge…' : 'Ignoră'}
                </button>
              )}
              {errors[item.id] && <div style={{ color: C.err, fontSize: '0.72rem' }}>✗ {errors[item.id]}</div>}
            </div>
          </div>
        )
      })}
    </div>
  )
}

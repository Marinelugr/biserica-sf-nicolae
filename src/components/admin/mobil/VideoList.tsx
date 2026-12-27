'use client'
import type { DraftVideo } from '@/lib/mobile/draft'
import { formatMb } from '@/lib/media/limits'
import type { UploadState } from './engine'

/** Videoclipurile postării (apar pe site după text): progres, reîncercare, ștergere. */
export default function VideoList({ videos, uploads, onRemove, onRetry }: { videos: DraftVideo[]; uploads: Map<string, UploadState>; onRemove: (id: string) => void; onRetry: (id: string) => void }) {
  if (!videos.length) return null
  return (
    <ul className="m-list" data-testid="video-list">
      {videos.map((v, i) => {
        const u = uploads.get(v.id)
        const status = v.local ? u?.status ?? 'queued' : 'done'
        const pct = Math.round((u?.progress ?? 0) * 100)
        return (
          <li key={v.id} className="m-photo" data-testid="video" data-status={status}>
            <span className="thumb m-video-thumb" aria-hidden="true">🎬</span>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div className="m-sub m-ellipsis">{v.name || `Video ${i + 1}`}{v.size ? ` · ${formatMb(v.size)}` : ''}</div>
              {(status === 'uploading' || status === 'queued') && <div className="m-progress" style={{ marginTop: 6 }} aria-label={`Încărcare video ${pct}%`}><i style={{ width: `${pct}%` }} /></div>}
              {status === 'queued' && u?.error && <div className="m-sub">Se reîncearcă singur…</div>}
              {status === 'error' && <>
                <div className="m-sub" style={{ color: 'var(--m-err)' }}>{u?.error}</div>
                <button type="button" className="m-btn small danger" style={{ marginTop: 4 }} onClick={() => onRetry(v.id)}>↻ Reîncearcă</button>
              </>}
              {status === 'done' && <div className="m-sub" style={{ color: 'var(--m-ok)' }}>Trimis ✓</div>}
            </div>
            <button type="button" className="m-btn small" onClick={() => onRemove(v.id)} aria-label={`Șterge videoclipul ${i + 1}`} data-testid="remove-video">✕</button>
          </li>
        )
      })}
    </ul>
  )
}

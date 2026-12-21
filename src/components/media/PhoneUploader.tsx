'use client'

// Încărcarea de pe telefon: pagina publică /m/[token] și /admin/telefon (admin logat pe telefon).
// Mobile-first, text mare. Pozele se pregătesc în browser (HEIC → JPEG, micșorare, fără EXIF), video-urile
// merg direct în stocare prin URL semnat. Fișierele se trimit pe rând (serverul procesează o poză odată).

import { useEffect, useRef, useState } from 'react'
import { prepareImage, videoMime } from '@/lib/media/clientPrepare'
import { errorText, sendVideo, xhrSend } from '@/lib/media/xhr'

type Status = 'waiting' | 'preparing' | 'uploading' | 'done' | 'error'

interface Entry {
  key: string
  file: File
  kind: 'image' | 'video'
  preview: string | null
  status: Status
  progress: number
  error?: string
}

interface Props {
  imageEndpoint: string
  videoEndpoint: string
  imageMaxBytes: number
  videoMaxBytes: number
  /** Textul de după încărcare (ex. „vezi pe calculator”). */
  doneText: string
  /** Dacă tokenul expiră în timpul folosirii. */
  expiredText?: string
}

const mb = (n: number) => `${Math.round(n / (1024 * 1024))} MB`
const C = { gold: '#C9A84C', ink: '#F2EBD9', muted: '#9B8050', dim: '#5A4020', line: '#2A1A0A', bg: '#110C07', red: '#8B1A1A', ok: '#7A9A50', err: '#E06A5A' }

const bigBtn: React.CSSProperties = {
  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.6rem', width: '100%',
  minHeight: '4.25rem', borderRadius: '12px', fontFamily: 'Georgia, serif', fontSize: '1.25rem',
  cursor: 'pointer', border: `1px solid ${C.line}`, padding: '0.9rem 1rem', boxSizing: 'border-box',
}

let seq = 0

export default function PhoneUploader({ imageEndpoint, videoEndpoint, imageMaxBytes, videoMaxBytes, doneText, expiredText }: Props) {
  const [entries, setEntries] = useState<Entry[]>([])
  const [running, setRunning] = useState(false)
  const [fatal, setFatal] = useState<string | null>(null)
  const cameraRef = useRef<HTMLInputElement>(null)
  const galleryRef = useRef<HTMLInputElement>(null)
  const queueRef = useRef<Entry[]>([])
  const runningRef = useRef(false)

  // eliberează previzualizările la ieșire
  const entriesRef = useRef(entries)
  useEffect(() => { entriesRef.current = entries }, [entries])
  useEffect(() => () => { entriesRef.current.forEach(e => e.preview && URL.revokeObjectURL(e.preview)) }, [])

  function patch(key: string, p: Partial<Entry>) {
    setEntries(list => list.map(e => (e.key === key ? { ...e, ...p } : e)))
  }

  async function uploadOne(e: Entry): Promise<void> {
    patch(e.key, { status: 'preparing', progress: 0, error: undefined })
    try {
      if (e.kind === 'video') {
        const mime = videoMime(e.file) ?? 'video/mp4'
        if (e.file.size > videoMaxBytes) throw (new Error(`Video-ul are ${mb(e.file.size)}; limita este ${mb(videoMaxBytes)}. Scurtează-l sau pune-l pe YouTube.`))
        patch(e.key, { status: 'uploading' })
        const r = await sendVideo(videoEndpoint, e.file, mime, f => patch(e.key, { progress: f }))
        if (!r.ok) { if (r.status === 410) setFatal(r.error); throw new Error(r.error) }
      } else {
        if (e.file.size > imageMaxBytes) throw (new Error(`Poza are ${mb(e.file.size)}; limita este ${mb(imageMaxBytes)}.`))
        const { file } = await prepareImage(e.file)
        patch(e.key, { status: 'uploading' })
        const fd = new FormData()
        fd.append('file', file)
        const r = await xhrSend({ method: 'POST', url: imageEndpoint, body: fd, onProgress: f => patch(e.key, { progress: f }) })
        if (r.status === 410) setFatal(errorText(r))
        if (r.status !== 201) throw new Error(errorText(r))
      }
      patch(e.key, { status: 'done', progress: 1 })
    } catch (err) {
      patch(e.key, { status: 'error', error: err instanceof Error ? err.message : 'Eroare necunoscută' })
    }
  }

  async function drain() {
    if (runningRef.current) return
    runningRef.current = true
    setRunning(true)
    while (queueRef.current.length) {
      const next = queueRef.current.shift()!
      await uploadOne(next)
    }
    runningRef.current = false
    setRunning(false)
  }

  function add(files: FileList | null) {
    if (!files?.length || fatal) return
    const fresh: Entry[] = Array.from(files).map(file => {
      const kind = videoMime(file) ? 'video' : 'image'
      return { key: `f${++seq}`, file, kind, preview: kind === 'image' ? URL.createObjectURL(file) : null, status: 'waiting', progress: 0 }
    })
    setEntries(list => [...list, ...fresh])
    queueRef.current.push(...fresh)
    void drain()
  }

  function retry(e: Entry) {
    queueRef.current.push(e)
    patch(e.key, { status: 'waiting', error: undefined })
    void drain()
  }

  const done = entries.filter(e => e.status === 'done').length
  const failed = entries.filter(e => e.status === 'error').length
  const allFinished = entries.length > 0 && !running && entries.every(e => e.status === 'done' || e.status === 'error')

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
      {fatal ? (
        <div role="alert" style={{ padding: '1rem', borderRadius: '12px', border: `1px solid #6A2020`, background: '#1A0606', color: C.err, fontSize: '1.1rem', lineHeight: 1.5 }}>
          {fatal}{expiredText ? <><br />{expiredText}</> : null}
        </div>
      ) : (
        <>
          <input ref={cameraRef} type="file" accept="image/*,video/*" capture="environment" style={{ display: 'none' }}
            onChange={e => { add(e.target.files); e.target.value = '' }} data-testid="phone-camera-input" />
          <input ref={galleryRef} type="file" accept="image/*,video/*,.heic,.heif" multiple style={{ display: 'none' }}
            onChange={e => { add(e.target.files); e.target.value = '' }} data-testid="phone-gallery-input" />
          <button type="button" onClick={() => cameraRef.current?.click()} style={{ ...bigBtn, background: C.red, color: C.ink, border: 'none' }}>
            📷 Fă o poză / filmează
          </button>
          <button type="button" onClick={() => galleryRef.current?.click()} style={{ ...bigBtn, background: '#1E1208', color: C.gold }}>
            🖼️ Alege din galerie
          </button>
          <p style={{ color: C.dim, fontSize: '0.95rem', margin: 0, lineHeight: 1.5 }}>
            Poze: JPG, PNG, WebP, HEIC, GIF (max {mb(imageMaxBytes)}). Video: MP4, MOV, WebM (max {mb(videoMaxBytes)}).
          </p>
        </>
      )}

      {allFinished && done > 0 && !fatal && (
        <div role="status" style={{ padding: '1rem', borderRadius: '12px', border: `1px solid #3A4A20`, background: '#0E1206', color: C.ok, fontSize: '1.2rem', textAlign: 'center' }}>
          {doneText}{failed ? <div style={{ color: C.err, fontSize: '0.95rem', marginTop: '0.35rem' }}>{failed} {failed === 1 ? 'fișier nu a putut fi trimis' : 'fișiere nu au putut fi trimise'}.</div> : null}
          <div style={{ color: C.muted, fontSize: '0.95rem', marginTop: '0.35rem' }}>Poți adăuga încă, cu butoanele de mai sus.</div>
        </div>
      )}

      {entries.length > 0 && (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '0.6rem' }} aria-label="Fișiere">
          {entries.map(e => (
            <li key={e.key} data-status={e.status} style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', padding: '0.6rem', borderRadius: '10px', border: `1px solid ${C.line}`, background: C.bg }}>
              <div style={{ width: 64, height: 64, flexShrink: 0, borderRadius: 8, overflow: 'hidden', background: '#0A0704', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.8rem' }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {e.preview ? <img src={e.preview} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : '🎬'}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ color: C.ink, fontSize: '1rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{e.file.name || (e.kind === 'video' ? 'Video' : 'Poză')}</div>
                {(e.status === 'uploading' || e.status === 'preparing') && (
                  <div style={{ marginTop: '0.35rem', height: 8, borderRadius: 4, background: '#1A1008', overflow: 'hidden' }}>
                    <div style={{ width: `${Math.round(e.progress * 100)}%`, height: '100%', background: C.gold, transition: 'width 0.2s' }} />
                  </div>
                )}
                <div style={{ fontSize: '0.95rem', marginTop: '0.25rem', color: e.status === 'error' ? C.err : e.status === 'done' ? C.ok : C.muted }}>
                  {e.status === 'waiting' && 'În așteptare…'}
                  {e.status === 'preparing' && 'Se pregătește…'}
                  {e.status === 'uploading' && `Se trimite… ${Math.round(e.progress * 100)}%`}
                  {e.status === 'done' && 'Trimis ✓'}
                  {e.status === 'error' && `✗ ${e.error}`}
                </div>
              </div>
              {e.status === 'error' && !fatal && (
                <button type="button" onClick={() => retry(e)} style={{ background: '#1E1208', color: C.gold, border: `1px solid ${C.line}`, borderRadius: 8, padding: '0.6rem 0.8rem', fontSize: '1rem', fontFamily: 'Georgia, serif', cursor: 'pointer' }}>
                  Reîncearcă
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

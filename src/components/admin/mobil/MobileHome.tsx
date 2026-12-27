'use client'
import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { DRAFT_TYPES, draftTitle, TYPE_LABELS, type DraftDoc, type DraftType, type GalleryKey } from '@/lib/mobile/draft'
import type { PostSummary } from '@/lib/mobile/posts.server'
import { useEngine } from './engine'
import SyncChip from './SyncChip'
import StorageNotice from './StorageNotice'
import AuthNotice from './AuthNotice'
import { logout, relogin } from './session'

interface ServerDraft { clientId: string; type: DraftType; title: string; rev: number; updatedAt: string; photos: number; targetId: string | null; gallery: GalleryKey | null }
const STATUS: Record<PostSummary['status'], string> = { ciorna: 'Ciornă', publicat: 'Publicat', programat: 'Programat', expirat: 'Expirat' }
const when = (iso: string) => new Date(iso).toLocaleString('ro-RO', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export default function MobileHome() {
  const e = useEngine()
  const router = useRouter()
  const [posts, setPosts] = useState<PostSummary[] | null>(null)
  const [serverDrafts, setServerDrafts] = useState<ServerDraft[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const [p, d] = await Promise.all([fetch('/api/admin/mobil/posts', { cache: 'no-store' }), fetch('/api/admin/mobil/drafts', { cache: 'no-store' })])
      if (p.status === 401) { await relogin(); return }
      if (p.ok) setPosts((await p.json()).posts)
      if (d.ok) setServerDrafts((await d.json()).drafts)
      setError(null)
    } catch {
      setError('Fără internet: lista postărilor nu se poate încărca. Poți scrie în continuare; se trimite când revine conexiunea.')
    }
  }, [])

  useEffect(() => { Promise.resolve().then(load).catch(() => {}) }, [load])
  useEffect(() => {
    const on = () => { void load() }
    window.addEventListener('online', on)
    return () => window.removeEventListener('online', on)
  }, [load])

  function start(type: DraftType) {
    if (!e) return
    const id = e.create(type)
    router.push(`/admin/mobil/nou?ciorna=${id}`)
  }

  async function edit(p: PostSummary) {
    setBusy(p.id)
    try {
      const r = await fetch('/api/admin/mobil/edit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: p.kind, id: p.id }) })
      const j = await r.json().catch(() => null)
      if (!r.ok || !j) throw new Error(j?.error ?? 'Nu s-a putut deschide postarea.')
      e?.adopt(j as DraftDoc)
      router.push(`/admin/mobil/nou?ciorna=${encodeURIComponent(j.clientId)}`)
    } catch (err) {
      setError((err as Error).message)
      setBusy(null)
    }
  }

  async function unpublish(p: PostSummary) {
    if (confirm !== `u${p.id}`) { setConfirm(`u${p.id}`); return }
    setConfirm(null); setBusy(p.id)
    try {
      const r = await fetch('/api/admin/mobil/unpublish', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: p.kind, id: p.id }) })
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? 'Nu s-a putut depublica.')
      await load()
    } catch (err) { setError((err as Error).message) }
    setBusy(null)
  }

  async function remove(p: PostSummary) {
    if (confirm !== `x${p.id}`) { setConfirm(`x${p.id}`); return }
    setConfirm(null); setBusy(p.id)
    try {
      const r = await fetch('/api/admin/mobil/delete', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: p.kind, id: p.id }) })
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.error ?? 'Nu s-a putut șterge.')
      await load()
    } catch (err) { setError(err instanceof TypeError ? 'Fără internet: postarea nu s-a șters.' : (err as Error).message) }
    setBusy(null)
  }

  async function signOutNow() {
    if (confirm !== 'logout') { setConfirm('logout'); return }
    setConfirm(null)
    await logout()
  }

  async function discard(clientId: string) {
    if (confirm !== `d${clientId}`) { setConfirm(`d${clientId}`); return }
    setConfirm(null)
    await e?.discard(clientId)
    setServerDrafts(s => s.filter(d => d.clientId !== clientId))
  }

  const local = e ? [...e.drafts.values()].sort((a, b) => b.doc.rev - a.doc.rev) : []
  const localIds = new Set(local.map(d => d.doc.clientId))
  const drafts = [
    ...local.map(d => ({ clientId: d.doc.clientId, type: d.doc.type, title: draftTitle(d.doc.type, d.doc.title, d.doc.payload.gallery), photos: d.doc.payload.photos.length, localPhotos: e!.pendingPhotos(d.doc.clientId).local, pending: d.pendingAction, edit: !!d.doc.targetId, at: null as string | null })),
    ...serverDrafts.filter(d => !localIds.has(d.clientId)).map(d => ({ clientId: d.clientId, type: d.type, title: draftTitle(d.type, d.title, d.gallery), photos: d.photos, localPhotos: 0, pending: null, edit: !!d.targetId, at: d.updatedAt })),
  ]

  return (
    <main>
      <div className="m-top">
        <div className="m-row">
          <img src="/logo.png" alt="" width={20} height={40} />
          <div>
            <h1>Postează</h1>
            <div className="m-sub">parintelemarin.com</div>
          </div>
        </div>
        <SyncChip />
      </div>

      {error && <div className="m-msg warn" role="alert">{error}</div>}
      <AuthNotice />
      <StorageNotice mode="warn" />

      <div className="m-types" aria-label="Ce vrei să postezi?">
        {DRAFT_TYPES.map((t, i) => (
          <button key={t} type="button" className={`m-type${i === 0 || i === DRAFT_TYPES.length - 1 ? ' wide' : ''}`} onClick={() => start(t)} data-testid={`new-${t}`}>
            <span aria-hidden="true">{TYPE_LABELS[t].emoji}</span>{TYPE_LABELS[t].label}
          </button>
        ))}
      </div>

      {drafts.length > 0 && (
        <>
          <h2>Ciorne</h2>
          <ul className="m-list" data-testid="drafts">
            {drafts.map(d => (
              <li key={d.clientId} className="m-card">
                <div className="m-row">
                  <div className="grow">
                    <div className="m-title">{TYPE_LABELS[d.type].emoji} {d.title}</div>
                    <div className="m-sub">
                      {d.edit ? 'Editare · ' : ''}{d.photos} poze
                      {d.localPhotos ? ` · ${d.localPhotos} netrimise` : ''}
                      {d.pending ? ' · se publică la revenirea internetului' : ''}
                      {d.at ? ` · ${when(d.at)}` : ''}
                    </div>
                  </div>
                </div>
                <div className="m-actions">
                  <Link className="m-btn small" href={`/admin/mobil/nou?ciorna=${encodeURIComponent(d.clientId)}`} data-testid="resume-draft">Continuă</Link>
                  <button type="button" className="m-btn small danger" onClick={() => discard(d.clientId)}>{confirm === `d${d.clientId}` ? 'Sigur ștergi?' : 'Șterge'}</button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      <h2>Ultimele postări</h2>
      {posts === null ? <p className="m-hint">Se încarcă…</p> : posts.length === 0 ? <p className="m-hint">Nicio postare încă.</p> : (
        <ul className="m-list" data-testid="posts">
          {posts.map(p => (
            <li key={`${p.kind}-${p.id}`} className="m-card" data-testid="post" data-status={p.status}>
              <div className="m-row">
                {p.cover ? <img src={p.cover} alt="" width={52} height={52} style={{ width: 52, height: 52, objectFit: 'cover', borderRadius: 8 }} loading="lazy" /> : <span style={{ fontSize: 28 }} aria-hidden="true">{TYPE_LABELS[p.type].emoji}</span>}
                <div className="grow">
                  <div className="m-title">{p.title}</div>
                  <div className="m-sub">{TYPE_LABELS[p.type].noun} · {when(p.date)}</div>
                </div>
                <span className={`m-badge ${p.status}`}>{STATUS[p.status]}</span>
              </div>
              <div className="m-actions">
                <button type="button" className="m-btn small" disabled={busy === p.id} onClick={() => edit(p)} data-testid="edit-post">Editează</button>
                {p.canUnpublish && <button type="button" className="m-btn small danger" disabled={busy === p.id} onClick={() => unpublish(p)} data-testid="unpublish">{confirm === `u${p.id}` ? 'Sigur depublici?' : 'Depublică'}</button>}
                {p.url && <a className="m-btn small" href={p.url} target="_blank" rel="noopener">Vezi ↗</a>}
                <button type="button" className="m-btn small danger" disabled={busy === p.id} onClick={() => remove(p)} data-testid="delete-post">{confirm === `x${p.id}` ? 'Sigur? Nu se poate recupera' : 'Șterge'}</button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <StorageNotice mode="info" />
      <div className="m-actions" style={{ marginTop: 16 }}>
        <Link className="m-btn small" href="/admin/mobil/instaleaza">📲 Instalează aplicația</Link>
        <a className="m-btn small" href="/admin/calendar-social" data-testid="calendar-social">🗓 Calendarul zilei</a>
        <a className="m-btn small" href="/admin">Admin complet</a>
        <button type="button" className="m-btn small" onClick={signOutNow} data-testid="logout">{confirm === 'logout' ? 'Sigur ieși?' : 'Ieși din cont'}</button>
      </div>
      {confirm === 'logout' && !!e?.unsent() && <p className="m-msg warn" role="status">Ai {e.unsent()} ciorne netrimise: rămân în acest telefon și se trimit după ce intri din nou.</p>}
    </main>
  )
}

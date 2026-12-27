'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { CAPS, GALLERIES, LIMITS, TYPE_LABELS, DRAFT_TYPES, type DraftType, type GalleryKey } from '@/lib/mobile/draft'
import type { PublishAction, PublishResult } from '@/lib/mobile/publish.server'
import { utcToChisinauLocalInputValue } from '@/lib/chisinauTime'
import { useEngine, type LocalDraft } from './engine'
import TextEditor from './TextEditor'
import PhotoList from './PhotoList'
import Preview from './Preview'
import { formatMb, videoMaxBytes } from '@/lib/media/limits'
import VideoList from './VideoList'
import AuthNotice from './AuthNotice'
import SyncChip from './SyncChip'
import StorageNotice from './StorageNotice'

type Step = 1 | 2 | 3

const todayLocal = () => utcToChisinauLocalInputValue(new Date()).slice(0, 10)

function tomorrowAt9(): string {
  const d = new Date(Date.now() + 86400_000)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T09:00`
}

export default function MobileEditor() {
  const e = useEngine()
  const [clientId, setClientId] = useState<string | null>(null)
  const [missing, setMissing] = useState(false)
  const [step, setStep] = useState<Step>(1)
  const [message, setMessage] = useState<{ kind: 'err' | 'warn' | 'ok'; text: string } | null>(null)
  const [result, setResult] = useState<PublishResult | null>(null)
  const [showSchedule, setShowSchedule] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const camRef = useRef<HTMLInputElement>(null)
  const videoRef = useRef<HTMLInputElement>(null)
  const filmRef = useRef<HTMLInputElement>(null)

  // ?ciorna=<id> (reluare) sau ?tip=<tip> (nouă); citit din adresă, ca scheletul paginii să fie același offline
  useEffect(() => {
    if (!e) return
    let alive = true
    void e.ready.then(async () => {
      const q = new URLSearchParams(window.location.search)
      const id = q.get('ciorna')
      const tip = q.get('tip') as DraftType | null
      if (id) {
        if (!e.drafts.has(id) && !(await e.fetchServerDraft(id).catch(() => false))) { if (alive) setMissing(e.authOk); return }
        if (alive) setClientId(id)
      } else {
        const nid = e.create(tip && DRAFT_TYPES.includes(tip) ? tip : 'stire')
        window.history.replaceState(null, '', `/admin/mobil/nou?ciorna=${nid}`)
        if (alive) setClientId(nid)
      }
    })
    return () => { alive = false }
  }, [e])

  const draft: LocalDraft | undefined = clientId && e ? e.drafts.get(clientId) : undefined
  const done = clientId && e ? e.results.get(clientId) ?? result : result

  // mesajele apar sus, iar butoanele sunt jos: aducem mesajul în ecran
  const messageRef = useRef<HTMLDivElement>(null)
  useEffect(() => { if (message) messageRef.current?.scrollIntoView({ block: 'center' }) }, [message])

  const setText = useCallback((text: string, urgent = false) => {
    if (!e || !clientId) return
    e.update(clientId, d => (d.payload.text === text ? d : { ...d, payload: { ...d.payload, text } }))
    if (urgent) e.persistAll() // aplicația se închide / ecranul se schimbă: scriem acum
  }, [e, clientId])

  if (done) {
    const label = done.status === 'publicat' ? 'Publicat pe site ✓' : done.status === 'programat' ? 'Programat ✓' : 'Salvat ca ciornă pe site ✓'
    return (
      <main>
        <h1>{label}</h1>
        <div className="m-msg ok" role="status" data-testid="publish-result" data-status={done.status}>{label}</div>
        <div className="m-actions">
          {done.url && <a className="m-btn primary" href={done.url} target="_blank" rel="noopener" data-testid="view-public">Vezi pe site ↗</a>}
          <Link className="m-btn" href="/admin/mobil" data-testid="back-home">Înapoi la postări</Link>
        </div>
      </main>
    )
  }
  if (missing) {
    return <main><h1>Ciorna nu a fost găsită</h1><p className="m-hint">Poate a fost publicată sau ștearsă de pe alt dispozitiv.</p><Link className="m-btn" href="/admin/mobil">Înapoi</Link></main>
  }
  if (!e || !clientId || !draft) return <main><AuthNotice /><p className="m-hint">Se deschide ciorna…</p></main>

  const doc = draft.doc
  const p = doc.payload
  const caps = CAPS[doc.type]
  const label = TYPE_LABELS[doc.type]
  const pend = e.pendingPhotos(clientId)
  const uploaded = pend.total - pend.local
  const progress = pend.total ? (uploaded + [...p.photos, ...p.videos].filter(ph => ph.local).reduce((s, ph) => s + (e.uploads.get(ph.id)?.progress ?? 0), 0)) / pend.total : 1
  const setPayload = (fn: (pl: typeof p) => typeof p) => e.update(clientId, d => ({ ...d, payload: fn(d.payload) }))
  const isGallery = doc.type === 'galerie'
  const files = p.videos.length ? 'Fișiere trimise' : 'Poze trimise'
  const steps: { n: Step; label: string }[] = caps.photos ? [{ n: 1, label: isGallery ? '1. Galeria' : '1. Text' }, { n: 2, label: '2. Poze' }, { n: 3, label: '3. Publică' }] : [{ n: 1, label: '1. Text' }, { n: 3, label: '2. Publică' }]
  const goTo = (n: Step) => { setStep(n); setConfirming(false) }
  const next = () => goTo(step === 1 && caps.photos ? 2 : 3)

  async function pickVideos(list: FileList | null) {
    if (!list?.length || !e || !clientId) return
    const msg = await e.addVideos(clientId, Array.from(list))
    setMessage(msg ? { kind: 'warn', text: msg } : null)
  }

  async function pick(files: FileList | null) {
    if (!files?.length || !e || !clientId) return
    const list = Array.from(files)
    const msg = await e.addPhotos(clientId, list)
    setMessage(msg ? { kind: 'warn', text: msg } : null)
  }

  async function act(action: PublishAction) {
    if (!e || !clientId) return
    setMessage(null)
    setConfirming(false)
    if (isGallery && !p.gallery) { setStep(1); setMessage({ kind: 'err', text: 'Alege galeria.' }); return }
    if (isGallery && !p.photos.length) { setStep(2); setMessage({ kind: 'err', text: 'Alege cel puțin o poză.' }); return }
    if (!isGallery && !doc.title.trim()) { setStep(1); setMessage({ kind: 'err', text: 'Scrie un titlu.' }); return }
    if (action === 'schedule' && !p.scheduleAt) { setMessage({ kind: 'err', text: 'Alege data și ora.' }); return }
    if (pend.failed) { setMessage({ kind: 'err', text: `${pend.failed} fișiere nu s-au încărcat. Reîncearcă sau șterge-le.` }); setStep(2); return }
    if (action === 'draft' && !caps.siteDraft) {
      await e.saveServer(clientId)
      setMessage({ kind: 'ok', text: 'Ciorna e salvată (în telefon și pe server). Apare pe site doar după „Publică acum”.' })
      return
    }
    const r = await e.publish(clientId, action)
    if (r) setResult(r)
    else {
      const d = e.drafts.get(clientId)
      if (d?.error) setMessage({ kind: 'err', text: d.error })
    }
  }

  /** „Publică acum” cere o confirmare; ce lipsește se spune înainte de ea. */
  function askPublish() {
    if (isGallery ? p.gallery && p.photos.length : doc.title.trim()) { setMessage(null); setConfirming(true) }
    else void act('publish')
  }

  return (
    <main>
      <div className="m-top">
        <Link href="/admin/mobil" className="m-btn small" aria-label="Înapoi la postări">←</Link>
        <div className="m-title" style={{ flex: 1, textAlign: 'center' }}>{label.emoji} {doc.targetId ? `Editare ${label.noun.toLowerCase()}` : label.label}</div>
        <SyncChip clientId={clientId} />
      </div>
      <nav className="m-steps" aria-label="Pași">
        {steps.map(s => <button key={s.n} type="button" aria-current={step === s.n ? 'step' : undefined} onClick={() => goTo(s.n)} data-testid={`step-${s.n}`}>{s.label}</button>)}
      </nav>
      <AuthNotice />
      {pend.local > 0 && (
        <div style={{ margin: '8px 0' }} data-testid="global-progress" aria-label={`${files}: ${uploaded} din ${pend.total}`}>
          <div className="m-sub">{files}: {uploaded} din {pend.total}{!e.online ? ' · se reiau când revine internetul' : ''}</div>
          <div className="m-progress"><i style={{ width: `${Math.round(progress * 100)}%` }} /></div>
        </div>
      )}
      {message && <div ref={messageRef} className={`m-msg ${message.kind}`} role={message.kind === 'err' ? 'alert' : 'status'} data-testid="editor-message">{message.text}</div>}
      {draft.error && !message && <div className="m-msg err" role="alert">{draft.error}</div>}
      {draft.pendingAction && (
        <div className="m-msg warn" role="status" data-testid="pending-action">
          {!e.online ? 'Fără internet: ' : pend.local ? 'Se trimit fișierele: ' : ''}
          {draft.pendingAction === 'schedule' ? 'se va programa' : draft.pendingAction === 'draft' ? 'se va salva' : 'se va publica'} automat {!e.online ? 'când revine conexiunea' : 'imediat după'}.
          <div><button type="button" className="m-btn small" style={{ marginTop: 6 }} onClick={() => e.cancelPending(clientId)}>Anulează</button></div>
        </div>
      )}

      {step === 1 && isGallery && (
        <section aria-label="Galeria">
          <h2>În ce galerie?</h2>
          <div className="m-choice" role="radiogroup" aria-label="Galeria">
            {(Object.keys(GALLERIES) as GalleryKey[]).map(k => (
              <button key={k} type="button" role="radio" aria-checked={p.gallery === k} className="m-btn block" onClick={() => setPayload(pl => ({ ...pl, gallery: k }))} data-testid={`gallery-${k}`}>{GALLERIES[k].label}</button>
            ))}
          </div>
          <p className="m-hint">Pozele noi se adaugă după cele care sunt deja în galerie, în ordinea în care au fost făcute.</p>
        </section>
      )}

      {step === 1 && !isGallery && (
        <section aria-label="Titlu și text">
          <label className="m-label" htmlFor="m-title">Titlu</label>
          <input id="m-title" className="m-input" value={doc.title} maxLength={LIMITS.title} data-testid="title" autoCapitalize="sentences"
            onChange={ev => { const title = ev.target.value; e.update(clientId, d => ({ ...d, title })) }} enterKeyHint="next" placeholder={doc.type === 'anunt' ? 'ex: Program de Crăciun' : 'ex: Sfânta Liturghie de duminică'} />
          {(doc.type === 'stire' || doc.type === 'articol') && (
            <>
              <label className="m-label" htmlFor="m-cat">Categorie</label>
              <input id="m-cat" className="m-input" list="m-cats" value={p.category} maxLength={LIMITS.category} onChange={ev => { const category = ev.target.value; setPayload(pl => ({ ...pl, category })) }} />
              <datalist id="m-cats">{['Evenimente', 'Învățături', 'Cuvinte duhovnicești', 'Sfinți', 'Taine', 'Teologie'].map(c => <option key={c} value={c} />)}</datalist>
              <label className="m-label" htmlFor="m-date">Data (implicit ziua publicării)</label>
              <input id="m-date" className="m-input" type="date" max={todayLocal()} value={p.date ?? ''} data-testid="date" onChange={ev => { const date = ev.target.value || null; setPayload(pl => ({ ...pl, date })) }} />
            </>
          )}
          {doc.type === 'anunt' && (
            <>
              <label className="m-label" htmlFor="m-zile">Câte zile se afișează</label>
              <input id="m-zile" className="m-input" type="number" inputMode="numeric" min={1} max={365} value={p.zileAfisare} onChange={ev => { const z = Math.max(1, Math.min(365, Number(ev.target.value) || 1)); setPayload(pl => ({ ...pl, zileAfisare: z })) }} />
            </>
          )}
          <label className="m-label">{doc.type === 'anunt' ? 'Mesajul' : 'Textul'}</label>
          {p.textLocked ? (
            <div className="m-msg warn">Textul acestei postări are formatare de pe calculator (imagini, linkuri). Pe telefon poți schimba titlul, pozele și publicarea; textul îl editezi din admin-ul complet.</div>
          ) : (
            <TextEditor key={clientId} value={p.text} onChange={setText} placeholder={doc.type === 'anunt' ? 'Scrie anunțul…' : 'Scrie aici… (sau dictează)'} />
          )}
        </section>
      )}

      {step === 2 && caps.photos && (
        <section aria-label="Poze">
          <StorageNotice mode="warn" />
          <div className="m-actions">
            <button type="button" className="m-btn primary" onClick={() => fileRef.current?.click()} data-testid="add-photos">🖼️ Alege poze</button>
            <button type="button" className="m-btn" onClick={() => camRef.current?.click()} data-testid="take-photo">📷 Fă o poză</button>
          </div>
          <input ref={fileRef} type="file" accept="image/*" multiple hidden data-testid="file-input" onChange={ev => { void pick(ev.target.files); ev.target.value = '' }} />
          <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={ev => { void pick(ev.target.files); ev.target.value = '' }} />
          <p className="m-hint">{p.photos.length} / {LIMITS.photos} poze · ordine după ora fotografierii · trage de ⠿ sau folosește ↑ ↓{isGallery ? '' : ' · ★ = copertă (implicit prima)'} · „semn” = cu sau fără PARINTELEMARIN.COM</p>
          <PhotoList
            photos={p.photos}
            coverId={p.coverId}
            noCover={isGallery}
            uploads={e.uploads}
            onReorder={photos => setPayload(pl => ({ ...pl, photos }))}
            onRemove={id => e.removePhoto(clientId, id)}
            onRotate={id => { void e.rotate(clientId, id).then(err => err && setMessage({ kind: 'err', text: err })) }}
            onCover={id => setPayload(pl => ({ ...pl, coverId: id }))}
            onSign={(id, sign) => { void e.setSign(clientId, id, sign).then(err => err && setMessage({ kind: 'err', text: err })) }}
            onRetry={id => e.retry(clientId, id)}
          />
          {caps.videos && (
            <>
              <h2>Video</h2>
              <VideoList videos={p.videos} uploads={e.uploads} onRemove={id => e.removeVideo(clientId, id)} onRetry={id => e.retry(clientId, id, true)} />
              <div className="m-actions">
                <button type="button" className="m-btn" onClick={() => videoRef.current?.click()} data-testid="add-video">🎬 Alege video</button>
                <button type="button" className="m-btn" onClick={() => filmRef.current?.click()}>🎥 Filmează</button>
              </div>
              <input ref={videoRef} type="file" accept="video/*" multiple hidden data-testid="video-input" onChange={ev => { void pickVideos(ev.target.files); ev.target.value = '' }} />
              <input ref={filmRef} type="file" accept="video/*" capture="environment" hidden onChange={ev => { void pickVideos(ev.target.files); ev.target.value = '' }} />
              <p className="m-hint">MP4, MOV sau WebM, cel mult {formatMb(videoMaxBytes())} fiecare. Apare după text. Locul filmării (GPS) nu se poate șterge din video.</p>
            </>
          )}
        </section>
      )}

      {step === 3 && (
        <section aria-label="Publică">
          <h2>Așa va arăta pe site</h2>
          <Preview doc={doc} />
          {caps.schedule && showSchedule && (
            <>
              <label className="m-label" htmlFor="m-when">{doc.type === 'anunt' ? 'Din ziua' : 'Data și ora publicării (ora Moldovei)'}</label>
              <input id="m-when" className="m-input" data-testid="schedule-at" type={doc.type === 'anunt' ? 'date' : 'datetime-local'}
                value={doc.type === 'anunt' ? (p.scheduleAt ?? '').slice(0, 10) : p.scheduleAt ?? ''}
                onChange={ev => { const v = ev.target.value || null; setPayload(pl => ({ ...pl, scheduleAt: v })) }} />
              <button type="button" className="m-btn primary block" style={{ marginTop: 10 }} onClick={() => act('schedule')} data-testid="confirm-schedule">⏰ Programează</button>
            </>
          )}
        </section>
      )}

      <div className="m-bottom">
        {confirming && step === 3 ? (
          <div className="m-confirm" role="alertdialog" aria-label="Confirmă publicarea" data-testid="publish-confirm">
            <div>{isGallery ? `Adaugi ${p.photos.length} poze în „${GALLERIES[p.gallery!].label}”?` : doc.targetId ? 'Publici modificările pe site?' : 'Publici acum pe site?'}</div>
            <button type="button" className="m-btn" onClick={() => setConfirming(false)}>Înapoi</button>
            <button type="button" className="m-btn primary" onClick={() => act('publish')} data-testid="confirm-publish">Da, publică</button>
          </div>
        ) : step !== 3 ? (
          <button type="button" className="m-btn primary" onClick={next} data-testid="next">Mai departe →</button>
        ) : (
          <>
            <button type="button" className="m-btn primary" onClick={askPublish} data-testid="publish-now">Publică acum</button>
            {caps.schedule && <button type="button" className="m-btn" onClick={() => { setShowSchedule(true); if (!p.scheduleAt) setPayload(pl => ({ ...pl, scheduleAt: doc.type === 'anunt' ? tomorrowAt9().slice(0, 10) : tomorrowAt9() })) }} data-testid="schedule">Programează</button>}
            <button type="button" className="m-btn" onClick={() => act('draft')} data-testid="save-draft">Ciornă</button>
          </>
        )}
      </div>
    </main>
  )
}

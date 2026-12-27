'use client'
// Motorul aplicației de pe telefon: ciorne locale (IndexedDB) + autosalvare pe server la 5 s,
// coada de încărcare a pozelor (3 în paralel, reluare la eșec) și publicarea amânată când nu e internet.
// Un singur obiect pe pagină; componentele îl citesc prin useEngine() (useSyncExternalStore).

import { useSyncExternalStore } from 'react'
import { photoForm, prepareImage, videoMime } from '@/lib/media/clientPrepare'
import { formatMb, videoMaxBytes } from '@/lib/media/limits'
import { xhrSend, errorText, sendVideo } from '@/lib/media/xhr'
import { readExif } from '@/lib/mobile/exif'
import { mergeChronological } from '@/lib/mobile/order'
import { emptyPayload, LIMITS, withDefaults, type DraftDoc, type DraftPhoto, type DraftType, type DraftVideo } from '@/lib/mobile/draft'
import type { PublishAction, PublishResult } from '@/lib/mobile/publish.server'
import { BLOBS, DRAFTS, idbAll, idbDelete, idbPut, loadFile, storeFile } from './idb'

export type LocalPhoto = DraftPhoto & { local?: boolean }
export interface LocalDraft {
  doc: DraftDoc & { payload: DraftDoc['payload'] & { photos: LocalPhoto[] } }
  dirty: boolean
  savedRev: number
  pendingAction: PublishAction | null
  error: string | null
}
export interface UploadState { status: 'queued' | 'uploading' | 'error' | 'done'; progress: number; error?: string; attempts?: number; transient?: boolean }
type PhotoVersion = Pick<DraftPhoto, 'url' | 'thumbnailUrl' | 'width' | 'height' | 'signed'>
const versionOf = (v: PhotoVersion): PhotoVersion => ({ url: v.url, thumbnailUrl: v.thumbnailUrl, width: v.width, height: v.height, signed: v.signed })

const SERVER_SAVE_MS = 5000
const LOCAL_SAVE_MS = 300
const PARALLEL = 3
/** Reîncercări automate pentru erori de rețea / server (nu pentru fișiere invalide). */
const RETRY_DELAYS = [1000, 3000, 8000, 15000, 30000]
const RESCUE = 'pm-mobil-rescue:'

export function newId(prefix = ''): string {
  const b = new Uint8Array(12)
  crypto.getRandomValues(b)
  return prefix + btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function api(url: string, init?: RequestInit): Promise<{ status: number; body: Record<string, unknown> | null }> {
  const res = await fetch(url, { ...init, cache: 'no-store', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) } })
  let body: Record<string, unknown> | null = null
  try { body = await res.json() } catch { /* nu e JSON */ }
  return { status: res.status, body }
}

const errMsg = (r: { status: number; body: Record<string, unknown> | null }) =>
  typeof r.body?.error === 'string' ? r.body.error : r.status === 401 ? 'Sesiunea a expirat. Intră din nou.' : `Serverul nu a răspuns (cod ${r.status}).`

class Engine {
  drafts = new Map<string, LocalDraft>()
  uploads = new Map<string, UploadState>()
  results = new Map<string, PublishResult>()
  online = true
  /** false = sesiunea a expirat: nu se mai trimite nimic până la un login nou; totul rămâne în telefon */
  authOk = true
  private listeners = new Set<() => void>()
  private version = 0
  private queue: { clientId: string; photoId: string; video?: boolean }[] = []
  private active = 0
  private localTimers = new Map<string, ReturnType<typeof setTimeout>>()
  private serverTimers = new Map<string, ReturnType<typeof setTimeout>>()
  private saving = new Set<string>()
  private publishing = new Set<string>()
  ready: Promise<void>

  constructor() {
    this.online = navigator.onLine
    window.addEventListener('online', () => { this.online = true; this.emit(); this.resume() })
    window.addEventListener('offline', () => { this.online = false; this.emit() })
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') this.persistAll() })
    window.addEventListener('pagehide', () => this.persistAll())
    this.ready = this.load()
  }

  // ── stare pentru React ──
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn) } }
  snapshot = () => this.version
  private emit() { this.version++; for (const fn of this.listeners) fn() }

  private async load() {
    try {
      const all = await idbAll<LocalDraft>(DRAFTS)
      for (const d of all) this.drafts.set(d.doc.clientId, { ...d, doc: withDefaults(d.doc), error: null })
    } catch { /* fără IndexedDB (navigare privată veche): ciornele merg doar pe server */ }
    // copia de urgență scrisă sincron la închiderea aplicației (dacă e mai nouă decât IndexedDB)
    try {
      for (const key of Object.keys(localStorage)) {
        if (!key.startsWith(RESCUE)) continue
        const r = JSON.parse(localStorage.getItem(key) ?? 'null') as LocalDraft | null
        const cur = r ? this.drafts.get(r.doc.clientId) : undefined
        if (r?.doc?.clientId && (!cur || r.doc.rev > cur.doc.rev)) {
          this.drafts.set(r.doc.clientId, { ...r, doc: withDefaults(r.doc), dirty: true, error: null })
          await idbPut(DRAFTS, r).catch(() => {})
        }
        localStorage.removeItem(key)
      }
    } catch { /* localStorage indisponibil */ }
    for (const d of this.drafts.values()) {
      for (const p of d.doc.payload.photos) if (p.local) this.enqueue(d.doc.clientId, p.id)
      for (const v of d.doc.payload.videos) if (v.local) this.enqueue(d.doc.clientId, v.id, false, true)
    }
    this.emit()
    setInterval(() => this.resume(), 15_000)
    this.resume()
  }

  /** Reia tot ce a rămas: încărcări, salvări pe server, publicări amânate. */
  resume() {
    if (!this.online || !this.authOk) return
    const again = (id: string) => { const u = this.uploads.get(id); return u?.status === 'error' && u.transient }
    for (const d of this.drafts.values()) {
      for (const p of d.doc.payload.photos) if (p.local && again(p.id)) this.enqueue(d.doc.clientId, p.id, true)
      for (const v of d.doc.payload.videos) if (v.local && again(v.id)) this.enqueue(d.doc.clientId, v.id, true, true)
    }
    this.pump()
    for (const [id, d] of this.drafts) {
      if (d.dirty) this.scheduleServer(id, 0)
      else this.tryPending(id)
    }
  }

  // ── ciorne ──
  create(type: DraftType): string {
    const clientId = newId('m')
    const doc = { clientId, type, title: '', payload: emptyPayload(type), rev: 1, targetId: null }
    this.drafts.set(clientId, { doc, dirty: true, savedRev: 0, pendingAction: null, error: null })
    this.persistSoon(clientId, 0)
    this.emit()
    return clientId
  }

  /** Ciornă de pe server (alt dispozitiv / editare rapidă), dacă nu e deja în telefon sau e mai nouă. */
  adopt(doc: DraftDoc) {
    const local = this.drafts.get(doc.clientId)
    if (local && local.doc.rev >= doc.rev) return
    this.drafts.set(doc.clientId, { doc: withDefaults(doc) as LocalDraft['doc'], dirty: false, savedRev: doc.rev, pendingAction: null, error: null })
    this.persistSoon(doc.clientId, 0)
    this.emit()
  }

  async fetchServerDraft(clientId: string): Promise<boolean> {
    const r = await api(`/api/admin/mobil/drafts/${encodeURIComponent(clientId)}`)
    if (r.status === 401) this.expired()
    if (r.status !== 200 || !r.body) return false
    this.adopt(r.body as unknown as DraftDoc)
    return true
  }

  update(clientId: string, fn: (doc: LocalDraft['doc']) => LocalDraft['doc']) {
    const d = this.drafts.get(clientId)
    if (!d) return
    const doc = fn(d.doc)
    if (doc === d.doc) return
    this.drafts.set(clientId, { ...d, doc: { ...doc, rev: d.doc.rev + 1 }, dirty: true, error: null })
    this.persistSoon(clientId)
    this.scheduleServer(clientId)
    this.emit()
  }

  private persistSoon(clientId: string, ms = LOCAL_SAVE_MS) {
    clearTimeout(this.localTimers.get(clientId))
    this.localTimers.set(clientId, setTimeout(() => { this.localTimers.delete(clientId); void this.persist(clientId) }, ms))
  }

  private async persist(clientId: string) {
    const d = this.drafts.get(clientId)
    if (!d) return
    try { await idbPut(DRAFTS, d) } catch { /* fără spațiu: rămâne în memorie și pe server */ }
  }

  /** La închidere: scrie acum în IndexedDB și, sincron, o copie de urgență în localStorage (IndexedDB poate fi întrerupt). */
  persistAll() {
    for (const id of [...this.localTimers.keys()]) {
      clearTimeout(this.localTimers.get(id)); this.localTimers.delete(id)
      const d = this.drafts.get(id)
      if (d) try { localStorage.setItem(RESCUE + id, JSON.stringify(d)) } catch { /* plin */ }
      void this.persist(id).then(() => { try { localStorage.removeItem(RESCUE + id) } catch { /* */ } })
    }
  }

  private scheduleServer(clientId: string, ms = SERVER_SAVE_MS) {
    if (this.serverTimers.has(clientId) && ms > 0) return // deja programată: salvare cel mult o dată la 5 s
    clearTimeout(this.serverTimers.get(clientId))
    this.serverTimers.set(clientId, setTimeout(() => { this.serverTimers.delete(clientId); void this.saveServer(clientId) }, ms))
  }

  /** Trimite ciorna pe server (doar pozele deja încărcate; cele locale rămân în telefon până se încarcă). */
  async saveServer(clientId: string) {
    const d = this.drafts.get(clientId)
    if (!d || !d.dirty || !this.online || !this.authOk || this.saving.has(clientId)) return
    this.saving.add(clientId)
    const doc = d.doc
    try {
      const body = { ...doc, payload: { ...doc.payload, photos: doc.payload.photos.filter(p => !p.local), videos: doc.payload.videos.filter(v => !v.local) } }
      const r = await api(`/api/admin/mobil/drafts/${encodeURIComponent(clientId)}`, { method: 'PUT', body: JSON.stringify(body) })
      const cur = this.drafts.get(clientId)
      if (!cur) return
      if (r.status === 200) {
        this.drafts.set(clientId, { ...cur, savedRev: doc.rev, dirty: cur.doc.rev > doc.rev, error: null })
      } else {
        if (r.status === 401) { this.expired(); return }
        this.drafts.set(clientId, { ...cur, error: errMsg(r) })
      }
      this.persistSoon(clientId, 0)
      this.emit()
      const after = this.drafts.get(clientId)
      if (after?.dirty) this.scheduleServer(clientId)
      else this.tryPending(clientId)
    } catch {
      // fără rețea: rămâne „nesalvat pe server” și se reia la revenirea conexiunii
    } finally {
      this.saving.delete(clientId)
    }
  }

  async discard(clientId: string) {
    const d = this.drafts.get(clientId)
    this.drafts.delete(clientId)
    this.queue = this.queue.filter(q => q.clientId !== clientId)
    clearTimeout(this.serverTimers.get(clientId)); this.serverTimers.delete(clientId)
    clearTimeout(this.localTimers.get(clientId)); this.localTimers.delete(clientId)
    this.emit()
    await idbDelete(DRAFTS, clientId).catch(() => {})
    try { localStorage.removeItem(RESCUE + clientId) } catch { /* */ }
    for (const p of [...(d?.doc.payload.photos ?? []), ...(d?.doc.payload.videos ?? [])]) if (p.local) await idbDelete(BLOBS, p.id).catch(() => {})
    if (this.online) await api(`/api/admin/mobil/drafts/${encodeURIComponent(clientId)}`, { method: 'DELETE' }).catch(() => {})
  }

  /** Sesiunea a expirat: ne oprim (fără erori pe fiecare poză); după login pagina se reîncarcă și reia totul. */
  private expired() {
    if (!this.authOk) return
    this.authOk = false
    this.emit()
  }

  /** Ce ar rămâne doar în telefon la delogare (ciorne nesalvate pe server sau fișiere netrimise). */
  unsent(): number {
    return [...this.drafts.values()].filter(d => d.dirty || d.pendingAction || this.pendingPhotos(d.doc.clientId).local > 0).length
  }

  /** La delogare: ciornele salvate deja pe server se scot din telefon (revin la următorul login); cele netrimise rămân. */
  async forgetSynced() {
    for (const [id, d] of [...this.drafts]) {
      if (d.dirty || d.pendingAction || this.pendingPhotos(id).local > 0) continue
      this.drafts.delete(id)
      clearTimeout(this.localTimers.get(id)); this.localTimers.delete(id)
      await idbDelete(DRAFTS, id).catch(() => {})
    }
    this.emit()
  }

  // ── poze ──
  /** Adaugă pozele alese; întoarce un mesaj dacă s-a depășit limita de 100. */
  async addPhotos(clientId: string, files: File[]): Promise<string | null> {
    const d = this.drafts.get(clientId)
    if (!d) return null
    const room = LIMITS.photos - d.doc.payload.photos.length
    let message: string | null = null
    if (files.length > room) {
      message = room <= 0
        ? `O postare poate avea cel mult ${LIMITS.photos} de poze. Șterge din ele ca să adaugi altele.`
        : `O postare poate avea cel mult ${LIMITS.photos} de poze: am adăugat primele ${room} din ${files.length}.`
      files = files.slice(0, Math.max(0, room))
    }
    const base = d.doc.payload.photos.reduce((m, p) => Math.max(m, p.seq + 1), 0)
    const added: LocalPhoto[] = []
    for (let i = 0; i < files.length; i++) {
      const f = files[i]
      const id = newId('p')
      let exif = { takenAt: null as number | null, orientation: null as number | null }
      try { exif = readExif(await f.slice(0, 256 * 1024).arrayBuffer()) } catch { /* fără EXIF */ }
      try {
        await storeFile(id, clientId, f)
      } catch {
        message = 'Telefonul nu mai are spațiu pentru poze netrimise. Trimite-le întâi pe cele de acum.'
        break
      }
      added.push({ id, url: '', thumbnailUrl: null, width: null, height: null, takenAt: exif.takenAt, lastModified: f.lastModified || null, seq: base + i, name: f.name.slice(0, 120), local: true })
      this.uploads.set(id, { status: 'queued', progress: 0 })
    }
    this.update(clientId, doc => ({ ...doc, payload: { ...doc.payload, photos: mergeChronological(doc.payload.photos, added) } }))
    for (const p of added) this.enqueue(clientId, p.id)
    return message
  }

  private enqueue(clientId: string, photoId: string, keepAttempts = false, video = false) {
    const cur = this.uploads.get(photoId)
    if (!cur || cur.status === 'error') this.uploads.set(photoId, { status: 'queued', progress: 0, attempts: keepAttempts ? cur?.attempts ?? 0 : 0 })
    if (!this.queue.some(q => q.photoId === photoId)) this.queue.push({ clientId, photoId, video })
    this.pump()
  }

  retry(clientId: string, photoId: string, video = false) { this.uploads.set(photoId, { status: 'queued', progress: 0, attempts: 0 }); this.enqueue(clientId, photoId, false, video); this.emit() }

  private pump() {
    while (this.online && this.authOk && this.active < PARALLEL && this.queue.length) {
      const job = this.queue.shift()!
      this.active++
      void (job.video ? this.uploadVideo(job.clientId, job.photoId) : this.upload(job.clientId, job.photoId)).finally(() => { this.active--; this.pump() })
    }
  }

  private setUpload(id: string, s: UploadState) { this.uploads.set(id, s); this.emit() }

  private async upload(clientId: string, photoId: string) {
    const still = () => this.drafts.get(clientId)?.doc.payload.photos.some(p => p.id === photoId && p.local)
    if (!still()) return
    const original = await loadFile(photoId)
    if (!original) { this.setUpload(photoId, { status: 'error', progress: 0, error: 'Fișierul nu mai e în telefon. Șterge-l și alege-l din nou.' }); return }
    const attempts = (this.uploads.get(photoId)?.attempts ?? 0) + 1
    this.setUpload(photoId, { status: 'uploading', progress: 0.02, attempts })
    try {
      const prepared = await prepareImage(original)
      let last = 0
      const r = await xhrSend({
        method: 'POST', url: '/api/admin/media/phone/upload', body: photoForm(prepared),
        onProgress: f => { if (f - last > 0.05 || f === 1) { last = f; this.setUpload(photoId, { status: 'uploading', progress: 0.05 + f * 0.85, attempts }) } },
      })
      if (r.status === 401) { this.expired(); this.setUpload(photoId, { status: 'queued', progress: 0, attempts: 0 }); return }
      if (r.status !== 201 || typeof r.body?.id !== 'string') throw Object.assign(new Error(errorText(r)), { permanent: r.status >= 400 && r.status < 500 && r.status !== 429 })
      const used = await api(`/api/admin/media/inbox/${encodeURIComponent(r.body.id)}/use`, { method: 'POST' })
      if (used.status !== 200 || typeof used.body?.url !== 'string') throw new Error(errMsg(used))
      const item = used.body as unknown as PhotoVersion
      if (still()) {
        this.update(clientId, doc => ({
          ...doc,
          payload: { ...doc.payload, photos: doc.payload.photos.map(p => p.id === photoId ? { ...p, ...versionOf(item), local: undefined } : p) },
        }))
      }
      await idbDelete(BLOBS, photoId).catch(() => {})
      this.setUpload(photoId, { status: 'done', progress: 1 })
      this.tryPending(clientId)
    } catch (e) { this.uploadFailed(e, clientId, photoId, attempts, () => !!still(), false) }
  }

  /** Comun pentru poze și video: offline → așteaptă; eroare trecătoare → reia singur; altfel „Reîncearcă”. */
  private uploadFailed(e: unknown, clientId: string, photoId: string, attempts: number, still: () => boolean, video: boolean) {
    if (!navigator.onLine) { this.online = false; this.setUpload(photoId, { status: 'queued', progress: 0, attempts: 0 }); this.queue.push({ clientId, photoId, video }); return }
    const transient = !(e as { permanent?: boolean }).permanent
    const message = (e as Error).message || 'Încărcarea a eșuat.'
    if (transient && attempts <= RETRY_DELAYS.length) {
      // rețea instabilă / server ocupat: se reia singur, cu pauze tot mai mari
      this.setUpload(photoId, { status: 'queued', progress: 0, attempts, error: message, transient })
      setTimeout(() => { if (still()) { this.queue.push({ clientId, photoId, video }); this.pump() } }, RETRY_DELAYS[attempts - 1])
      return
    }
    this.setUpload(photoId, { status: 'error', progress: 0, error: message, attempts, transient })
  }

  // ── video (direct din telefon în Storage, prin URL semnat, ca la „De pe telefon”) ──
  async addVideos(clientId: string, files: File[]): Promise<string | null> {
    const d = this.drafts.get(clientId)
    if (!d) return null
    const max = videoMaxBytes()
    const added: DraftVideo[] = []
    let message: string | null = null
    for (const f of files) {
      if (d.doc.payload.videos.length + added.length >= LIMITS.videos) { message = `O postare poate avea cel mult ${LIMITS.videos} videoclipuri.`; break }
      if (!videoMime(f)) { message = `„${f.name}” nu este un video acceptat (MP4, MOV, WebM).`; continue }
      if (f.size > max) { message = `„${f.name || 'Video'}” are ${formatMb(f.size)}; limita este ${formatMb(max)}. Scurtează-l sau pune-l pe YouTube.`; continue }
      const id = newId('v')
      try {
        await storeFile(id, clientId, f)
      } catch {
        message = 'Telefonul nu mai are spațiu pentru videoclipul netrimis.'
        break
      }
      added.push({ id, url: '', name: f.name.slice(0, 120) || 'Video', size: f.size, local: true })
      this.uploads.set(id, { status: 'queued', progress: 0 })
    }
    if (added.length) this.update(clientId, doc => ({ ...doc, payload: { ...doc.payload, videos: [...doc.payload.videos, ...added] } }))
    for (const v of added) this.enqueue(clientId, v.id, false, true)
    return message
  }

  private async uploadVideo(clientId: string, id: string) {
    const still = () => !!this.drafts.get(clientId)?.doc.payload.videos.some(v => v.id === id && v.local)
    if (!still()) return
    const file = await loadFile(id)
    if (!file) { this.setUpload(id, { status: 'error', progress: 0, error: 'Videoclipul nu mai e în telefon. Șterge-l și alege-l din nou.' }); return }
    const attempts = (this.uploads.get(id)?.attempts ?? 0) + 1
    this.setUpload(id, { status: 'uploading', progress: 0.02, attempts })
    try {
      const r = await sendVideo('/api/admin/media/phone/video', file, videoMime(file) ?? 'video/mp4', f => this.setUpload(id, { status: 'uploading', progress: 0.02 + f * 0.93, attempts }))
      if (!r.ok) {
        if (r.status === 401) { this.expired(); this.setUpload(id, { status: 'queued', progress: 0, attempts: 0 }); return }
        throw Object.assign(new Error(r.error), { permanent: r.status >= 400 && r.status < 500 && r.status !== 429 })
      }
      const used = await api(`/api/admin/media/inbox/${encodeURIComponent(String(r.item.id))}/use`, { method: 'POST' })
      if (used.status !== 200 || typeof used.body?.url !== 'string') throw new Error(errMsg(used))
      const url = used.body.url
      if (still()) this.update(clientId, doc => ({ ...doc, payload: { ...doc.payload, videos: doc.payload.videos.map(v => (v.id === id ? { ...v, url, local: undefined } : v)) } }))
      await idbDelete(BLOBS, id).catch(() => {})
      this.setUpload(id, { status: 'done', progress: 1 })
      this.tryPending(clientId)
    } catch (e) { this.uploadFailed(e, clientId, id, attempts, still, true) }
  }

  removeVideo(clientId: string, id: string) {
    this.queue = this.queue.filter(q => q.photoId !== id)
    this.uploads.delete(id)
    this.update(clientId, doc => ({ ...doc, payload: { ...doc.payload, videos: doc.payload.videos.filter(v => v.id !== id) } }))
    void idbDelete(BLOBS, id).catch(() => {})
  }

  removePhoto(clientId: string, photoId: string) {
    this.queue = this.queue.filter(q => q.photoId !== photoId)
    this.uploads.delete(photoId)
    this.update(clientId, doc => ({
      ...doc,
      payload: { ...doc.payload, photos: doc.payload.photos.filter(p => p.id !== photoId), coverId: doc.payload.coverId === photoId ? null : doc.payload.coverId },
    }))
    void idbDelete(BLOBS, photoId).catch(() => {})
  }

  async rotate(clientId: string, photoId: string): Promise<string | null> {
    const p = this.drafts.get(clientId)?.doc.payload.photos.find(x => x.id === photoId)
    if (!p || p.local) return 'Așteaptă să se încarce poza.'
    if (!this.online) return 'Rotirea are nevoie de internet.'
    this.setUpload(photoId, { status: 'uploading', progress: 0.5 })
    const r = await api('/api/admin/mobil/rotate', { method: 'POST', body: JSON.stringify({ url: p.url, degrees: 90 }) }).catch(() => null)
    this.setUpload(photoId, { status: 'done', progress: 1 })
    if (!r || r.status !== 200) return r ? errMsg(r) : 'Fără conexiune.'
    this.setVersion(clientId, photoId, r.body as unknown as PhotoVersion)
    return null
  }

  /** „Fără semn” / „Cu semn” pentru o singură poză: serverul face o versiune nouă din original. */
  async setSign(clientId: string, photoId: string, sign: boolean): Promise<string | null> {
    const p = this.drafts.get(clientId)?.doc.payload.photos.find(x => x.id === photoId)
    if (!p || p.local) return 'Așteaptă să se încarce poza.'
    if (!this.online) return 'Schimbarea semnului are nevoie de internet.'
    this.setUpload(photoId, { status: 'uploading', progress: 0.5 })
    const r = await api('/api/admin/media/sign', { method: 'POST', body: JSON.stringify({ url: p.url, sign }) }).catch(() => null)
    this.setUpload(photoId, { status: 'done', progress: 1 })
    if (!r || r.status !== 200) return r ? errMsg(r) : 'Fără conexiune.'
    this.setVersion(clientId, photoId, r.body as unknown as PhotoVersion)
    return null
  }

  private setVersion(clientId: string, photoId: string, v: PhotoVersion) {
    this.update(clientId, doc => ({ ...doc, payload: { ...doc.payload, photos: doc.payload.photos.map(x => (x.id === photoId ? { ...x, ...versionOf(v) } : x)) } }))
  }

  // ── publicare ──
  /** Poze și videoclipuri: câte sunt, câte încă în telefon, câte au eșuat. */
  pendingPhotos(clientId: string) {
    const p = this.drafts.get(clientId)?.doc.payload
    const photos: { id: string; local?: boolean }[] = [...(p?.photos ?? []), ...(p?.videos ?? [])]
    const local = photos.filter(p => p.local)
    return { total: photos.length, local: local.length, failed: local.filter(p => this.uploads.get(p.id)?.status === 'error').length }
  }

  /** Publică acum dacă se poate; altfel ține minte acțiunea și o face singur când revin internetul și pozele. */
  async publish(clientId: string, action: PublishAction): Promise<PublishResult | null> {
    const d = this.drafts.get(clientId)
    if (!d) return null
    this.drafts.set(clientId, { ...d, pendingAction: action, error: null })
    this.persistSoon(clientId, 0)
    this.emit()
    return this.tryPending(clientId)
  }

  cancelPending(clientId: string) {
    const d = this.drafts.get(clientId)
    if (!d) return
    this.drafts.set(clientId, { ...d, pendingAction: null })
    this.persistSoon(clientId, 0)
    this.emit()
  }

  private async tryPending(clientId: string): Promise<PublishResult | null> {
    const d = this.drafts.get(clientId)
    if (!d?.pendingAction || !this.online || !this.authOk || this.publishing.has(clientId)) return null
    if (this.pendingPhotos(clientId).local > 0) return null
    this.publishing.add(clientId)
    try {
      const action = d.pendingAction
      const r = await api('/api/admin/mobil/publish', { method: 'POST', body: JSON.stringify({ action, draft: d.doc }) })
      const cur = this.drafts.get(clientId)
      if (r.status === 200 && r.body) {
        const result = r.body as unknown as PublishResult
        this.results.set(clientId, result)
        this.drafts.delete(clientId)
        clearTimeout(this.serverTimers.get(clientId)); this.serverTimers.delete(clientId)
        clearTimeout(this.localTimers.get(clientId)); this.localTimers.delete(clientId)
        await idbDelete(DRAFTS, clientId).catch(() => {})
        try { localStorage.removeItem(RESCUE + clientId) } catch { /* */ }
        for (const p of d.doc.payload.photos) this.uploads.delete(p.id)
        this.emit()
        return result
      }
      if (r.status === 401) { this.expired(); return null } // rămâne în așteptare și pleacă după login
      if (cur) this.drafts.set(clientId, { ...cur, pendingAction: null, error: errMsg(r) })
      this.persistSoon(clientId, 0)
      this.emit()
      return null
    } catch {
      return null // fără rețea: rămâne în așteptare
    } finally {
      this.publishing.delete(clientId)
    }
  }
}

let engine: Engine | null = null
export function getEngine(): Engine | null {
  if (typeof window === 'undefined') return null
  return (engine ??= new Engine())
}

const noop = () => () => {}
const zero = () => 0
/**
 * Re-randează componenta la orice schimbare din motor; întoarce motorul. Pe server și la hidratare întoarce null
 * (ca HTML-ul să fie identic cu cel de pe server), apoi motorul imediat după.
 */
export function useEngine(): Engine | null {
  const hydrated = useSyncExternalStore(noop, () => true, () => false)
  const e = hydrated ? getEngine() : null
  useSyncExternalStore(e ? e.subscribe : noop, e ? e.snapshot : zero, zero)
  return e
}

// Ciorna de pe telefon: aceeași formă în browser (IndexedDB), pe server (MobileDraft.payload) și la publicare.

export const DRAFT_TYPES = ['stire', 'articol', 'rugaciune', 'acatist', 'anunt', 'galerie'] as const
export type DraftType = (typeof DRAFT_TYPES)[number]

export const TYPE_LABELS: Record<DraftType, { label: string; emoji: string; noun: string }> = {
  stire: { label: 'Știre nouă', emoji: '📰', noun: 'Știre' },
  articol: { label: 'Articol', emoji: '✍️', noun: 'Articol' },
  rugaciune: { label: 'Rugăciune', emoji: '🙏', noun: 'Rugăciune' },
  acatist: { label: 'Acatist', emoji: '📖', noun: 'Acatist' },
  anunt: { label: 'Anunț', emoji: '🔔', noun: 'Anunț' },
  galerie: { label: 'Poze în galerie', emoji: '🖼️', noun: 'Galerie' },
}

/** Ce poate face fiecare tip (după audit: cărțile nu au ciornă/programare pe site; anunțurile nu au poze; în galerie merg doar poze). */
export const CAPS: Record<DraftType, { photos: boolean; videos: boolean; schedule: boolean; siteDraft: boolean }> = {
  stire: { photos: true, videos: true, schedule: true, siteDraft: true },
  articol: { photos: true, videos: true, schedule: true, siteDraft: true },
  rugaciune: { photos: true, videos: true, schedule: false, siteDraft: false },
  acatist: { photos: true, videos: true, schedule: false, siteDraft: false },
  anunt: { photos: false, videos: false, schedule: true, siteDraft: true },
  galerie: { photos: true, videos: false, schedule: false, siteDraft: false },
}

/** Galeriile existente de pe site, cu aceleași limite ca în admin-ul de pe calculator. `entityId` null = preotul paroh (din bază). */
export const GALLERIES = {
  'sfantul-nicolae': { label: 'Sfântul Nicolae', entityType: 'saint', entityId: 'sfantul-nicolae', max: 50, url: '/sfantul-nicolae' },
  istoria: { label: 'Istoria bisericii', entityType: 'history', entityId: 'church-history', max: 100, url: '/istoria-bisericii' },
  donatii: { label: 'Donații', entityType: 'donatii', entityId: 'main', max: 30, url: '/donatii' },
  paroh: { label: 'Preotul paroh', entityType: 'priest', entityId: null, max: 30, url: '/paroh' },
} as const
export type GalleryKey = keyof typeof GALLERIES
export const isGalleryKey = (v: unknown): v is GalleryKey => typeof v === 'string' && Object.hasOwn(GALLERIES, v)

export interface DraftPhoto {
  id: string
  url: string
  thumbnailUrl: string | null
  width: number | null
  height: number | null
  takenAt: number | null
  lastModified: number | null
  seq: number
  name: string
  /** are semnul pe ea; lipsește la pozele vechi, la care nu se poate schimba */
  signed?: boolean
  /** doar în telefon: poza încă nu e încărcată (serverul nu o primește) */
  local?: boolean
}

export interface DraftVideo {
  id: string
  url: string
  name: string
  size: number | null
  /** doar în telefon: încă nu e încărcat */
  local?: boolean
}

export interface DraftPayload {
  text: string
  photos: DraftPhoto[]
  /** apar pe site după text */
  videos: DraftVideo[]
  /** data afișată a știrii, „YYYY-MM-DD” (ora Chișinăului); null = ziua publicării */
  date: string | null
  /** doar la „Poze în galerie” */
  gallery: GalleryKey | null
  coverId: string | null
  category: string
  /** ora locală Chișinău „YYYY-MM-DDTHH:mm” (anunț: se folosește doar data) */
  scheduleAt: string | null
  zileAfisare: number
  /** textul existent are formatare de pe calculator: pe telefon nu se modifică */
  textLocked: boolean
}

export interface DraftDoc {
  clientId: string
  type: DraftType
  title: string
  payload: DraftPayload
  rev: number
  targetId: string | null
  updatedAt?: string
}

export const LIMITS = { title: 300, text: 300_000, photos: 100, videos: 5, category: 80 }
export const CLIENT_ID_RE = /^[A-Za-z0-9_-]{8,64}$/

const s = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '')
const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const int = (v: unknown) => { const x = n(v); return x !== null && Number.isInteger(x) && x > 0 && x < 100_000 ? x : null }

export function emptyPayload(type: DraftType): DraftPayload {
  return { text: '', photos: [], videos: [], date: null, gallery: null, coverId: null, category: type === 'stire' ? 'Evenimente' : '', scheduleAt: null, zileAfisare: 7, textLocked: false }
}

/** Zi reală din calendar („2026-02-30” nu trece). */
export function isDay(v: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v)
  if (!m) return false
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))
  return d.toISOString().slice(0, 10) === v
}

/** Ciornele salvate de versiunile mai vechi ale aplicației nu au toate câmpurile. */
export function withDefaults<T extends DraftDoc>(doc: T): T {
  return { ...doc, payload: { ...emptyPayload(doc.type), ...doc.payload } }
}

/** Titlul afișat în liste (la galerie nu se scrie titlu). */
export function draftTitle(type: DraftType, title: string, gallery?: GalleryKey | null): string {
  if (type === 'galerie') return gallery ? `Poze: ${GALLERIES[gallery].label}` : 'Poze în galerie'
  return title || 'Fără titlu'
}

/** Curăță o ciornă primită de la client (tipuri, lungimi, max 100 de poze). Aruncă Error cu mesaj în română. */
export function sanitizeDraft(input: unknown, clientId: string): DraftDoc {
  const d = (input ?? {}) as Record<string, unknown>
  const p = (d.payload ?? {}) as Record<string, unknown>
  if (!CLIENT_ID_RE.test(clientId)) throw new Error('Ciornă invalidă.')
  const type = DRAFT_TYPES.includes(d.type as DraftType) ? (d.type as DraftType) : null
  if (!type) throw new Error('Tip de conținut necunoscut.')
  const rawPhotos = Array.isArray(p.photos) ? p.photos : []
  if (rawPhotos.length > LIMITS.photos) throw new Error(`Maximum ${LIMITS.photos} de poze într-o postare.`)
  const photos: DraftPhoto[] = rawPhotos.flatMap((x, i) => {
    const o = (x ?? {}) as Record<string, unknown>
    const url = s(o.url, 1000)
    if (!url || !/^https?:\/\//.test(url)) return []
    return [{
      id: s(o.id, 64) || `p${i}`, url, thumbnailUrl: s(o.thumbnailUrl, 1000) || null,
      width: int(o.width), height: int(o.height), takenAt: n(o.takenAt), lastModified: n(o.lastModified),
      seq: n(o.seq) ?? i, name: s(o.name, 120),
      ...(typeof o.signed === 'boolean' ? { signed: o.signed } : {}),
    }]
  })
  const rawVideos = Array.isArray(p.videos) ? p.videos : []
  if (rawVideos.length > LIMITS.videos) throw new Error(`Maximum ${LIMITS.videos} videoclipuri într-o postare.`)
  const videos: DraftVideo[] = rawVideos.flatMap((x, i) => {
    const o = (x ?? {}) as Record<string, unknown>
    const url = s(o.url, 1000)
    return /^https?:\/\//.test(url) ? [{ id: s(o.id, 64) || `v${i}`, url, name: s(o.name, 120), size: n(o.size) }] : []
  })
  const date = typeof p.date === 'string' && isDay(p.date) ? p.date : null
  const coverId = typeof p.coverId === 'string' && photos.some(ph => ph.id === p.coverId) ? p.coverId : null
  const scheduleAt = typeof p.scheduleAt === 'string' && /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(p.scheduleAt) ? p.scheduleAt : null
  const z = Number(p.zileAfisare)
  return {
    clientId,
    type,
    title: s(d.title, LIMITS.title),
    payload: {
      text: s(p.text, LIMITS.text), photos, videos, date, gallery: isGalleryKey(p.gallery) ? p.gallery : null, coverId, category: s(p.category, LIMITS.category).trim(), scheduleAt,
      zileAfisare: Number.isFinite(z) && z >= 1 ? Math.min(365, Math.round(z)) : 7, textLocked: p.textLocked === true,
    },
    rev: Math.max(0, Math.floor(Number(d.rev) || 0)),
    targetId: typeof d.targetId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(d.targetId) ? d.targetId : null,
  }
}

/** Copertă: cea aleasă, altfel prima poză. */
export function coverOf(payload: Pick<DraftPayload, 'photos' | 'coverId'>): DraftPhoto | null {
  return payload.photos.find(p => p.id === payload.coverId) ?? payload.photos[0] ?? null
}

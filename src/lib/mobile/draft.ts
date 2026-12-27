// Ciorna de pe telefon: aceeași formă în browser (IndexedDB), pe server (MobileDraft.payload) și la publicare.

export const DRAFT_TYPES = ['stire', 'articol', 'rugaciune', 'acatist', 'anunt'] as const
export type DraftType = (typeof DRAFT_TYPES)[number]

export const TYPE_LABELS: Record<DraftType, { label: string; emoji: string; noun: string }> = {
  stire: { label: 'Știre nouă', emoji: '📰', noun: 'Știre' },
  articol: { label: 'Articol', emoji: '✍️', noun: 'Articol' },
  rugaciune: { label: 'Rugăciune', emoji: '🙏', noun: 'Rugăciune' },
  acatist: { label: 'Acatist', emoji: '📖', noun: 'Acatist' },
  anunt: { label: 'Anunț', emoji: '🔔', noun: 'Anunț' },
}

/** Ce poate face fiecare tip (după audit: cărțile nu au ciornă/programare pe site; anunțurile nu au poze). */
export const CAPS: Record<DraftType, { photos: boolean; schedule: boolean; siteDraft: boolean }> = {
  stire: { photos: true, schedule: true, siteDraft: true },
  articol: { photos: true, schedule: true, siteDraft: true },
  rugaciune: { photos: true, schedule: false, siteDraft: false },
  acatist: { photos: true, schedule: false, siteDraft: false },
  anunt: { photos: false, schedule: true, siteDraft: true },
}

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

export interface DraftPayload {
  text: string
  photos: DraftPhoto[]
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

export const LIMITS = { title: 300, text: 300_000, photos: 100, category: 80 }
export const CLIENT_ID_RE = /^[A-Za-z0-9_-]{8,64}$/

const s = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '')
const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const int = (v: unknown) => { const x = n(v); return x !== null && Number.isInteger(x) && x > 0 && x < 100_000 ? x : null }

export function emptyPayload(type: DraftType): DraftPayload {
  return { text: '', photos: [], coverId: null, category: type === 'stire' ? 'Evenimente' : '', scheduleAt: null, zileAfisare: 7, textLocked: false }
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
  const coverId = typeof p.coverId === 'string' && photos.some(ph => ph.id === p.coverId) ? p.coverId : null
  const scheduleAt = typeof p.scheduleAt === 'string' && /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(p.scheduleAt) ? p.scheduleAt : null
  const z = Number(p.zileAfisare)
  return {
    clientId,
    type,
    title: s(d.title, LIMITS.title),
    payload: {
      text: s(p.text, LIMITS.text), photos, coverId, category: s(p.category, LIMITS.category).trim(), scheduleAt,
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

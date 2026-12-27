// Ce poze primesc semn. Colecția o dă formularul din admin; valorile implicite se pot schimba din /admin/semn-poze.

export const COLLECTIONS = ['content', 'product', 'saint-icon', 'book-cover', 'portrait'] as const
export type SignCollection = (typeof COLLECTIONS)[number]

export interface SignSettings {
  enabled: boolean
  /** Colecțiile cu comutator. `content` urmează doar comutatorul global, `portrait` nu primește niciodată semn. */
  product: boolean
  saintIcon: boolean
  bookCover: boolean
}

export const DEFAULT_SIGN_SETTINGS: SignSettings = { enabled: true, product: true, saintIcon: false, bookCover: false }

export function parseCollection(v: unknown): SignCollection {
  return COLLECTIONS.includes(v as SignCollection) ? (v as SignCollection) : 'content'
}

export function sanitizeSignSettings(v: unknown): SignSettings {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const out = { ...DEFAULT_SIGN_SETTINGS }
  for (const k of Object.keys(out) as (keyof SignSettings)[]) if (typeof o[k] === 'boolean') out[k] = o[k]
  return out
}

/** Hotărârea finală: portret → niciodată; global oprit → niciodată; apoi alegerea pentru poză; apoi colecția. */
export function shouldSign(collection: SignCollection, settings: SignSettings, override: 'on' | 'off' | null = null): boolean {
  if (collection === 'portrait' || !settings.enabled) return false
  if (override) return override === 'on'
  if (collection === 'product') return settings.product
  if (collection === 'saint-icon') return settings.saintIcon
  if (collection === 'book-cover') return settings.bookCover
  return true
}

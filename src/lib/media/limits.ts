// Limitele funcției „De pe telefon”. Valorile pentru video țin de planul Supabase (Free: max 50 MB per fișier).
export const PAIRING_TTL_MS = 30 * 60 * 1000
/** O sesiune se reînnoiește cât timp e deschis panoul, dar nu mai mult de atât de la creare. */
export const PAIRING_MAX_LIFETIME_MS = 4 * 60 * 60 * 1000
/** Se reînnoiește doar când a rămas mai puțin de atât (nu scriem în bază la fiecare 2 s). */
export const PAIRING_RENEW_BELOW_MS = 25 * 60 * 1000
export const MAX_FILES_PER_PAIRING = 30
/** Încărcări din /admin/telefon încă nefolosite (fără sesiune). */
export const MAX_PENDING_ADMIN_INBOX = 200

export const IMAGE_MAX_BYTES = 25 * 1024 * 1024
const SUPABASE_FREE_MAX_MB = 50

/** MEDIA_VIDEO_MAX_MB (opțional) — doar dacă planul Supabase permite mai mult. Implicit 50. */
export function videoMaxBytes(env: Record<string, string | undefined> = process.env): number {
  const mb = Number(env.MEDIA_VIDEO_MAX_MB)
  return (Number.isFinite(mb) && mb > 0 ? Math.min(mb, 300) : SUPABASE_FREE_MAX_MB) * 1024 * 1024
}

/** Elemente nefolosite: din sesiune → 24 h; din /admin/telefon → 30 de zile. */
export const PENDING_PAIRED_TTL_MS = 24 * 60 * 60 * 1000
export const PENDING_ADMIN_TTL_MS = 30 * 24 * 60 * 60 * 1000
/** Video rezervat (URL semnat), dar netrimis. Supabase ține URL-ul semnat valid 2 h. */
export const UPLOADING_TTL_MS = 3 * 60 * 60 * 1000
/** Rândurile folosite/expirate se șterg după atât (fișierele folosite rămân în bibliotecă). */
export const HISTORY_TTL_MS = 30 * 24 * 60 * 60 * 1000

export function formatMb(bytes: number): string {
  return `${Math.round(bytes / (1024 * 1024))} MB`
}

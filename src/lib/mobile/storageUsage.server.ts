import { prisma } from '@/lib/prisma'

// Spațiul folosit în Supabase Storage: o singură sumă din storage.objects (aceeași bază de date), ținută 5 minute.
// Limita vine din MEDIA_STORAGE_LIMIT_MB (planul Free = 1 GB). Dacă tabelul nu se poate citi, întoarce null.

let cache: { at: number; usedBytes: number } | null = null
const TTL = 5 * 60_000

export async function storageUsage(now = Date.now()) {
  const limitMb = Number(process.env.MEDIA_STORAGE_LIMIT_MB) > 0 ? Number(process.env.MEDIA_STORAGE_LIMIT_MB) : 1024
  if (!cache || now - cache.at > TTL) {
    try {
      const rows = await prisma.$queryRaw<{ total: bigint | number | null }[]>`SELECT COALESCE(SUM((metadata->>'size')::bigint), 0) AS total FROM storage.objects`
      cache = { at: now, usedBytes: Number(rows[0]?.total ?? 0) }
    } catch {
      return null
    }
  }
  const limitBytes = limitMb * 1024 * 1024
  const ratio = cache.usedBytes / limitBytes
  return { usedBytes: cache.usedBytes, limitBytes, ratio, warn: ratio >= 0.8 }
}

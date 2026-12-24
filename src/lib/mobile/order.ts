// Ordinea pozelor dintr-o postare: implicit cronologic după ora fotografierii (EXIF DateTimeOriginal),
// apoi după lastModified, apoi după ordinea selecției. Reordonarea manuală o suprascrie.

export interface Orderable { takenAt?: number | null; lastModified?: number | null; seq: number }

export function chronoCompare(a: Orderable, b: Orderable): number {
  const ta = a.takenAt ?? null, tb = b.takenAt ?? null
  if (ta !== null && tb !== null && ta !== tb) return ta - tb
  // una are EXIF, cealaltă nu: le comparăm după ce au amândouă (lastModified), altfel ordinea selecției
  const la = ta ?? a.lastModified ?? null, lb = tb ?? b.lastModified ?? null
  if (la !== null && lb !== null && la !== lb) return la - lb
  return a.seq - b.seq
}

/** Inserează pozele noi în ordine cronologică printre cele existente (care își păstrează ordinea manuală). */
export function mergeChronological<T extends Orderable>(existing: T[], added: T[]): T[] {
  const sorted = [...added].sort(chronoCompare)
  const out = [...existing]
  for (const p of sorted) {
    let i = out.length
    while (i > 0 && chronoCompare(out[i - 1], p) > 0) i--
    out.splice(i, 0, p)
  }
  return out
}

export function move<T>(list: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || from >= list.length) return list
  const out = [...list]
  const [x] = out.splice(from, 1)
  out.splice(Math.max(0, Math.min(out.length, to)), 0, x)
  return out
}

export const MAX_PHOTOS_PER_POST = 100

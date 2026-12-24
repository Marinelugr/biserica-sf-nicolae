// Validarea datelor trimise din admin (fără Prisma, testabilă).
import { ContentError } from '@/lib/content/errors'
import { isGroup, isKind, type ItemKind, type ProgramGroup } from './meta'
import { slugify } from './labels'

export interface ProgramInput {
  title?: string; slug?: string; group?: ProgramGroup; intro?: string | null
  durationDays?: number; acatistRotation?: boolean; order?: number; published?: boolean
}
export interface ItemInput {
  kind?: ItemKind; label?: string; frequency?: string | null; rotates?: boolean; linkedContentId?: string | null; note?: string | null
}

const obj = (v: unknown): Record<string, unknown> => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new ContentError(400, 'Cerere invalidă.')
  return v as Record<string, unknown>
}
function text(v: unknown, field: string, max: number, required: boolean): string | null {
  if (v === null || v === undefined || v === '') {
    if (required) throw new ContentError(400, `Completează „${field}”.`)
    return null
  }
  if (typeof v !== 'string') throw new ContentError(400, `„${field}” nu e text.`)
  const t = v.replace(/\r\n/g, '\n').trim()
  if (required && !t) throw new ContentError(400, `Completează „${field}”.`)
  if (t.length > max) throw new ContentError(400, `„${field}” are peste ${max} de caractere.`)
  return t || null
}
function int(v: unknown, field: string, min: number, max: number): number {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v
  if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > max) throw new ContentError(400, `„${field}” trebuie să fie între ${min} și ${max}.`)
  return n
}
function bool(v: unknown, field: string): boolean {
  if (typeof v !== 'boolean') throw new ContentError(400, `„${field}” invalid.`)
  return v
}

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/

/** `partial`: doar câmpurile trimise (PATCH). La creare, titlul și grupa sunt obligatorii. */
export function parseProgram(raw: unknown, partial: boolean): ProgramInput {
  const b = obj(raw)
  const out: ProgramInput = {}
  if (!partial || 'title' in b) out.title = text(b.title, 'Titlu', 200, true)!
  if ('slug' in b || !partial) {
    const s = text(b.slug, 'Adresa (slug)', 120, false) ?? (out.title ? slugify(out.title) : null)
    if (!s || !SLUG_RE.test(s)) throw new ContentError(400, 'Adresa (slug) poate avea doar litere mici fără diacritice, cifre și cratime.')
    out.slug = s
  }
  if (!partial || 'group' in b) {
    if (!isGroup(b.group)) throw new ContentError(400, 'Alege grupa.')
    out.group = b.group
  }
  if ('intro' in b) out.intro = text(b.intro, 'Notă de început', 2000, false)
  if ('durationDays' in b) out.durationDays = int(b.durationDays, 'Durata (zile)', 1, 366)
  if ('acatistRotation' in b) out.acatistRotation = bool(b.acatistRotation, 'Câte un acatist pe zi')
  if ('order' in b) out.order = int(b.order, 'Ordinea', 0, 100000)
  if ('published' in b) out.published = bool(b.published, 'Publicat')
  return out
}

export function parseItem(raw: unknown, partial: boolean): ItemInput {
  const b = obj(raw)
  const out: ItemInput = {}
  if (!partial || 'kind' in b) {
    if (!isKind(b.kind)) throw new ContentError(400, 'Alege tipul.')
    out.kind = b.kind
  }
  if (!partial || 'label' in b) out.label = text(b.label, 'Text afișat', 300, true)!
  if ('frequency' in b) out.frequency = text(b.frequency, 'Frecvența', 120, false)
  if ('rotates' in b) out.rotates = bool(b.rotates, 'În rotație')
  if ('note' in b) out.note = text(b.note, 'Notă', 2000, false)
  if ('linkedContentId' in b) {
    const v = b.linkedContentId
    if (v !== null && (typeof v !== 'string' || !ID_RE.test(v))) throw new ContentError(400, 'Text din bibliotecă invalid.')
    out.linkedContentId = v as string | null
  }
  return out
}

export function parseIdList(raw: unknown): string[] {
  const b = obj(raw)
  if (!Array.isArray(b.ids) || b.ids.length > 500 || !b.ids.every(x => typeof x === 'string' && ID_RE.test(x))) throw new ContentError(400, 'Ordine invalidă.')
  if (new Set(b.ids).size !== b.ids.length) throw new ContentError(400, 'Ordine invalidă.')
  return b.ids as string[]
}

export function isId(v: string): boolean { return ID_RE.test(v) }

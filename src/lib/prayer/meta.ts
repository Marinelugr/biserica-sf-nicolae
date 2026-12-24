// Etichetele grupelor și ale tipurilor de elemente (fără Prisma: se importă și în client).

export const GROUPS = ['SANATATE', 'FAMILIE', 'COPII', 'MUNCA_BANI', 'DUHOVNICESC'] as const
export type ProgramGroup = (typeof GROUPS)[number]

export const KINDS = ['ACATIST', 'PARACLIS', 'CANON', 'PSALM', 'PSALTIRE', 'RUGACIUNE_ZILNICA', 'POST', 'TAINA', 'PRACTICA'] as const
export type ItemKind = (typeof KINDS)[number]

export const GROUP_META: Record<ProgramGroup, { label: string; icon: string }> = {
  SANATATE: { label: 'Sănătate', icon: '✚' },
  FAMILIE: { label: 'Familie', icon: '❦' },
  COPII: { label: 'Copii', icon: '✧' },
  MUNCA_BANI: { label: 'Muncă și nevoi', icon: '⚖' },
  DUHOVNICESC: { label: 'Viața duhovnicească', icon: '☦' },
}

export const KIND_LABEL: Record<ItemKind, string> = {
  ACATIST: 'Acatist',
  PARACLIS: 'Paraclis',
  CANON: 'Canon',
  PSALM: 'Psalmi',
  PSALTIRE: 'Psaltire',
  RUGACIUNE_ZILNICA: 'Rugăciune',
  POST: 'Post',
  TAINA: 'Taină',
  PRACTICA: 'Rânduială',
}

/** Doar aceste tipuri au text în bibliotecă și se pot lega automat. */
export const LINKABLE_KINDS: readonly ItemKind[] = ['ACATIST', 'PARACLIS', 'CANON']

export const isGroup = (v: unknown): v is ProgramGroup => typeof v === 'string' && (GROUPS as readonly string[]).includes(v)
export const isKind = (v: unknown): v is ItemKind => typeof v === 'string' && (KINDS as readonly string[]).includes(v)

/** Textul care apare când programul are rotație de acatiste (din foile tipărite). */
export function rotationNotice(durationDays: number): string {
  return `Se citește câte un acatist pe zi. ${durationDays} de zile`
}

/** „1 rugăciune”, „4 rugăciuni”, „20 de rugăciuni” (regula românească pentru „de”). */
export function countLabel(n: number, one = 'rugăciune', many = 'rugăciuni'): string {
  if (n === 1) return `1 ${one}`
  const r = n % 100
  return r >= 20 || (n > 0 && r === 0) ? `${n} de ${many}` : `${n} ${many}`
}

export const PROGRAMS_PATH = '/programe-de-rugaciune'
export const programPath = (slug: string) => `${PROGRAMS_PATH}/${slug}`
export const programOgPath = (slug: string, updatedAt: string) =>
  `/og/programe-de-rugaciune/${slug}.png?v=${Date.parse(updatedAt).toString(36)}`

/** Descrierea scurtă a unui program: nota de început sau primele rugăciuni. */
export function describeProgram(intro: string | null, labels: string[]): string {
  if (intro && intro.trim()) {
    const t = intro.trim().replace(/\s+/g, ' ')
    return t.length > 140 ? `${t.slice(0, 139).replace(/\s+\S*$/, '')}…` : t
  }
  if (labels.length === 0) return ''
  if (labels.length <= 2) return labels.join(', ')
  return `${labels.slice(0, 2).join(', ')} și încă ${labels.length - 2}`
}

/** JSON pentru <script type="application/ld+json">: `<` scăpat, ca textul să nu poată închide eticheta. */
export function jsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c')
}

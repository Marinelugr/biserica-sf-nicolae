// Legarea automată a unui element de program la textul potrivit din bibliotecă (LibraryBook).
import { normalizeText } from './labels'
import type { ItemKind } from './meta'

export interface BookRef { id: string; slug: string; titleRo: string }

const PREFIX: Partial<Record<ItemKind, string>> = { ACATIST: 'acatist', PARACLIS: 'paraclis', CANON: 'canon' }

// Cuvinte de rang/legătură: nu deosebesc un text de altul.
const STOP = new Set([
  'acatistul', 'acatist', 'paraclisul', 'paraclis', 'canonul', 'canon', 'de', 'rugaciune', 'catre', 'la', 'al', 'a',
  'sfantului', 'sfantul', 'sfintilor', 'sfintei', 'sfanta', 'sf', 'ierarh', 'mare', 'mucenic', 'mc', 'prooroc', 'cuvios',
  'cuvioasei', 'si', 'arhangheli', 'arhanghelilor', 'arh',
])

/** Cuvintele care identifică textul (ex. „Acatistul Sfântului Spiridon” → [spirid]). */
export function matchKey(label: string): string[] {
  return normalizeText(label).split(' ').filter(w => w && !STOP.has(w)).map(stem)
}

// Primele 6 litere: „Acoperământul”/„Acoperământului”, „Botezătorul”/„Botezătorului” se potrivesc.
const stem = (w: string) => (w.length > 6 ? w.slice(0, 6) : w)

function hasToken(words: string[], key: string): boolean {
  return words.some(w => (key.length === 6 ? w.startsWith(key) : w === key))
}

export type MatchResult = { status: 'linked'; book: BookRef } | { status: 'none' } | { status: 'ambiguous'; candidates: BookRef[] }

/**
 * Potrivire pe titlu normalizat: titlul cărții începe cu tipul (acatist/paraclis/canon) și conține toate
 * cuvintele-cheie ale elementului. Mai multe candidate → nu se leagă (se alege în admin).
 */
export function matchBook(kind: ItemKind, label: string, books: BookRef[]): MatchResult {
  const prefix = PREFIX[kind]
  if (!prefix) return { status: 'none' }
  const keys = matchKey(label)
  if (keys.length === 0) return { status: 'none' }
  const found = books.filter(b => {
    const words = normalizeText(b.titleRo).split(' ')
    return words[0]?.startsWith(prefix) && keys.every(k => hasToken(words, k))
  })
  if (found.length === 1) return { status: 'linked', book: found[0] }
  if (found.length > 1) return { status: 'ambiguous', candidates: found }
  return { status: 'none' }
}

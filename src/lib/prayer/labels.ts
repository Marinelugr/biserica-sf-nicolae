// Dezvoltarea abrevierilor din foile tipărite și normalizarea titlurilor pentru potrivire.

/**
 * „Ac. Sf. Spiridon” → „Acatistul Sfântului Spiridon”. Regulile sunt doar cele din foi
 * (Ac., Sf., Sf. M. Mc., Sf. Arh.); un text fără abrevieri rămâne neschimbat.
 */
export function expandAbbreviations(text: string): string {
  let s = text.trim().replace(/\s+/g, ' ')
  s = s.replace(/^Ac\. Acoperământul\b/, 'Acatistul Acoperământului')
  s = s.replace(/^Ac\. /, 'Acatistul ')
  s = s.replace(/\bSf\. Arh\. /g, 'Sfinților Arhangheli ')
  s = s.replace(/\bSf\. M\. Mc\. /g, 'Sfântului Mare Mucenic ')
  // „Sf. Ioachim și Ana”: doi sfinți → plural
  s = s.replace(/^Acatistul Sf\. (?=[^,]+ și )/, 'Acatistul Sfinților ')
  s = s.replace(/^Acatistul Sf\. /, 'Acatistul Sfântului ')
  s = s.replace(/\bSf\. Maslu\b/g, 'Sfântul Maslu')
  s = s.replace(/\bMc\. /g, 'Mucenic ')
  return s
}

/** Litere mici, fără diacritice (ş/ţ cu sedilă incluse), fără punctuație. */
export function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/** Corectează ş/ţ cu sedilă în ș/ț cu virgulă (doar afișare/normalizare de diacritice). */
export function normalizeDiacritics(text: string): string {
  return text.replace(/ş/g, 'ș').replace(/Ş/g, 'Ș').replace(/ţ/g, 'ț').replace(/Ţ/g, 'Ț').replace(/ã/g, 'ă')
}

/** Slug ASCII stabil. */
export function slugify(text: string): string {
  return normalizeText(text).replace(/\s+/g, '-').slice(0, 100).replace(/-+$/, '')
}

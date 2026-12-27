/**
 * Textul postării zilnice: funcții pure, fără rețea și fără bază de date.
 * Sursele sunt cele ale paginii /calendar: sărbătorile și posturile calculate + sfinții din tabela Saint.
 * Ce lipsește se omite; nimic nu se completează din presupuneri.
 */
import ro from '@/lib/i18n/ro'
import { getLiturgicalDates, toJulianDate } from '@/lib/utils'
import { FIXED_FASTS, getFixedFeasts, getSingleDayFast, isApostlesFast } from '@/lib/constants/oldCalendarFeasts'

export const SITE = 'https://parintelemarin.com'
export const MAX_LENGTH = 900
/** O zi obișnuită are cel mult ~36 de intrări; mult peste înseamnă date importate greșit (ex. 12 aprilie). */
export const MAX_PLAUSIBLE_ENTRIES = 60
const MAX_NAME = 260

export interface CalendarDate { year: number; month: number; day: number }
export interface SaintRow { id: string; nameRo: string; feastType: string | null }
export interface DayPost { text: string; url: string; note: string | null; saints: string[] }

const MONTHS = ro.calendar.months.map(m => m.toLowerCase())
const WEEKDAYS = ['Duminică', 'Luni', 'Marți', 'Miercuri', 'Joi', 'Vineri', 'Sâmbătă']

/** ş/ţ cu sedilă → ș/ț cu virgulă; spații și punct final curate. */
export function cleanRo(text: string): string {
  return text.normalize('NFC')
    .replace(/ş/g, 'ș').replace(/ţ/g, 'ț').replace(/Ş/g, 'Ș').replace(/Ţ/g, 'Ț').replace(/ã/g, 'ă')
    .replace(/\s+/g, ' ').trim().replace(/[.\s]+$/, '')
}

const plain = (s: string) => cleanRo(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')

export function dayUrl(d: CalendarDate): string {
  return `${SITE}/calendar?zi=${d.day}&luna=${d.month}&an=${d.year}`
}

// ─── Sărbători și posturi (aceleași reguli ca pagina /calendar) ───────────────

export function feastsAndFasts(d: CalendarDate): { feasts: { name: string; great: boolean; passion: boolean }[]; fasts: string[] } {
  const names = ro.calendar.feastNames
  const fastNames = ro.calendar.fastNames
  const lit = getLiturgicalDates(d.year)
  const target = new Date(d.year, d.month - 1, d.day)
  const same = (x: Date) => x.getFullYear() === d.year && x.getMonth() === d.month - 1 && x.getDate() === d.day

  const feasts = getFixedFeasts(d.day, d.month).map(f => ({ name: names[f.nameKey], great: f.type === 'GREAT', passion: false }))
  const movable: [Date, keyof typeof names, boolean][] = [
    [lit.palmSunday, 'palmSunday', true], [lit.holyThursday, 'holyThursday', true], [lit.holyFriday, 'holyFriday', true],
    [lit.easter, 'easter', true], [lit.thomasSunday, 'thomasSunday', false], [lit.ascension, 'ascension', true],
    [lit.pentecost, 'pentecost', true], [lit.allSaintsDay, 'allSaints', true],
  ]
  for (const [date, key, great] of movable) {
    if (same(date)) feasts.push({ name: names[key], great, passion: key === 'holyThursday' || key === 'holyFriday' })
  }

  const fasts: string[] = []
  if (target >= lit.greatLentStart && target < lit.easter) fasts.push(fastNames.greatLent)
  if (isApostlesFast(d.day, d.month, d.year, lit.allSaintsDay)) fasts.push(fastNames.apostlesFast)
  for (const f of FIXED_FASTS) if (f.inFast(d.day, d.month, d.year)) fasts.push(fastNames[f.nameKey])
  const single = getSingleDayFast(d.day, d.month)
  if (single) fasts.push(fastNames[single.nameKey])
  return { feasts, fasts }
}

// ─── Sfinți ───────────────────────────────────────────────────────────────────

/**
 * Tabela Saint conține și altceva decât sfinți: duminici și praznice mobile rămase din alți ani,
 * „Zi fara post”, citiri („Gal. IV, 4-7”). Se acceptă doar ce începe limpede ca un nume de sfânt.
 */
const SAINT_START = /^(sf[ai]nt(ul|a|ului)?|sfint(i|ii|ilor|ele|elor|ei)|sf\.|cuv\.|mc\.|noul mucenic|cuvio(sul|asa|sii|asele)|preacuvio(sul|asa|sii)|drept(ul|ii)|dreapta|mucenic(ul|a|ii|ita|ele)?|fericit(ul|a|ii)|prooroc(ul|ii)|bine-?credincio(sul|asa|sii)|soborul|cei \d+ (de )?(sfinti )?mucenici)(?![a-z])/
const NOT_FIXED = /schimbatoare|arhistrategi|soborul(ui)? (tuturor|sfintilor (romani|ocrotitori))|duminic|cincizecim|\bpasti\b|zi de post|fara post|dezlegare/

export function isSaintEntry(name: string): boolean {
  const p = plain(name)
  return SAINT_START.test(p) && !NOT_FIXED.test(p)
}

/** Paranteze care nu fac parte din nume: ani, secole, „or. Sivas…”. „(Kallidis)” rămâne. */
const ASIDE = /\s*\((?=[^()]*(?:\d|\+|or\.|sec\.|sau )|[IVX\s,.-]+(?:î[^()]*)?\))[^()]*\)/g

/**
 * Numele scurt: fără ani și localizări în paranteze, fără istorisirea de după „, care …”.
 * Într-o listă („Sfinții Mucenici: Diogen, care…, și Averchie, care…”) tăierea ar pierde nume, deci rămâne întreagă.
 */
export function shortName(name: string): string {
  let s = cleanRo(name).replace(/^Sfântului (?=Sfințit|Mare|Mucenic|Ierarh|Cuvios|Apostol|Prooroc)/, 'Sfântul ').replace(/^Sfinților (?=\d)/, 'Sfinții ')
  if ((s.match(/\(/g) ?? []).length === (s.match(/\)/g) ?? []).length) s = s.replace(ASIDE, '')
  const cut = s.search(/,\s+(care|când|unde)\s/i)
  if (cut > 0) {
    const kept = s.slice(0, cut), rest = s.slice(cut)
    const plural = /^sfin|^cuviosii|^cei /.test(plain(s))
    const losesNames = plural && (/[,;]\s+(și|iar|dimpreună cu)\s+(?!care)[^,]*[A-ZȘȚÎ]/.test(rest) || (kept.includes(':') && !/ și |, /.test(kept.split(':')[1])))
    if (!losesNames) s = kept
  }
  return cleanRo(s.replace(/\s+([,;:.])/g, '$1').replace(/[,;:]+$/, ''))
}

/** „Sfântul Ierarh Nicolae, arhiepiscopul…” ≠ „Sfântul Ierarh Nicolae, episcop de Patara”. */
function identity(name: string): string {
  const [head, rest = ''] = plain(name).split(/,(.*)/)
  return `${head.trim()}|${rest.trim().slice(0, 5)}`
}

const rank = (t: string | null) => (t === 'MARE' ? 0 : t === 'praznic' ? 1 : 2)

/** Sfinții zilei, cei mai însemnați primii: marcajul din admin/sursă, apoi ordinea din calendarul-sursă (păstrată de id). */
export function selectSaints(rows: SaintRow[], feastNames: string[]): { names: string[]; note: string | null } {
  if (rows.length > MAX_PLAUSIBLE_ENTRIES) return { names: [], note: `sfinți omiși: ${rows.length} de intrări în baza de date, date neverosimile` }
  const seen = new Set(feastNames.map(identity))
  const feastHeads = feastNames.filter(f => !f.includes(',')).map(plain)
  const names: string[] = []
  const sorted = rows.filter(r => isSaintEntry(r.nameRo))
    .sort((a, b) => rank(a.feastType) - rank(b.feastType) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  for (const row of sorted) {
    const name = shortName(row.nameRo)
    const id = identity(name)
    if (seen.has(id) || feastHeads.some(h => id.startsWith(h))) continue
    seen.add(id)
    names.push(name)
  }
  return { names, note: names.length ? null : 'fără sfinți în calendar' }
}

// ─── Textul ───────────────────────────────────────────────────────────────────

function dateLine(d: CalendarDate): string {
  const date = new Date(d.year, d.month - 1, d.day)
  const old = toJulianDate(date)
  const oldYear = old.year === d.year ? '' : ` ${old.year}`
  return `${WEEKDAYS[date.getDay()]}, ${d.day} ${MONTHS[d.month - 1]} ${d.year} (${old.day} ${MONTHS[old.month - 1]}${oldYear}, stil vechi)`
}

export function buildDayPost(d: CalendarDate, rows: SaintRow[]): DayPost {
  const check = new Date(d.year, d.month - 1, d.day)
  if (check.getMonth() !== d.month - 1 || check.getDate() !== d.day) throw new Error('Dată invalidă')

  const { feasts, fasts } = feastsAndFasts(d)
  const url = dayUrl(d)
  const head = [
    dateLine(d),
    ...feasts.map(f => (f.passion ? f.name : `${f.great ? 'Sărbătoare mare' : 'Sărbătoare'}: ${f.name}`)),
    ...fasts,
  ].map(l => cleanRo(l).replace(' — ', ' – ')).join('\n')
  const tail = `Calendarul zilei: ${url}`
  const { names, note } = selectSaints(rows, feasts.map(f => f.name))

  // Numele foarte lungi nu se taie la mijloc: se omit și rămân acoperite de „și alții”.
  const usable = names.filter(n => n.length <= MAX_NAME)
  let shown = usable.slice(0, names.length > 4 ? 3 : 4)
  const compose = () => {
    if (!shown.length) return `${head}\n\n${tail}`
    const list = shown.map(n => `• ${n}`).join('\n') + (shown.length < names.length ? '\nși alții' : '')
    return `${head}\n\nSfinții zilei:\n${list}\n\n${tail}`
  }
  while (compose().length > MAX_LENGTH && shown.length) shown = shown.slice(0, -1)
  return { text: compose(), url, note: note ?? (shown.length ? null : 'sfinți omiși: nume prea lungi'), saints: shown }
}

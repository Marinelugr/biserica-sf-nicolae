// Cele 20 de programe din foile tipărite ale parohiei. Conținutul se păstrează întocmai:
// `source` e textul din foaie; `label` e forma afișată (abrevieri dezvoltate, diacritice ș/ț/î/ă).
import { expandAbbreviations } from './labels'
import type { ItemKind, ProgramGroup } from './meta'

export interface SeedItem {
  kind: ItemKind
  label: string
  frequency?: string
  rotates: boolean
  note?: string
  /** Textul din foaie, pentru documentare și teste */
  source: string
}

export interface SeedProgram {
  slug: string
  title: string
  group: ProgramGroup
  items: SeedItem[]
}

/** „Ac. ...”: acatist, intră în rotație. */
const ac = (source: string): SeedItem => ({ kind: 'ACATIST', label: expandAbbreviations(source), rotates: true, source })
const paraclis: SeedItem = { kind: 'PARACLIS', label: 'Paraclisul Maicii Domnului', rotates: false, source: 'Paraclisul Maicii Domnului' }
const canon: SeedItem = { kind: 'CANON', label: 'Canon către Îngerul Păzitor', rotates: false, source: 'Canon către Îngerul Păzitor' }
const imparate: SeedItem = { kind: 'RUGACIUNE_ZILNICA', label: 'Împărate Ceresc', frequency: 'de 7 ori/zi', rotates: false, source: 'De 7 ori/zi Împărate Ceresc' }
const post = (source: string): SeedItem => ({ kind: 'POST', label: 'Post', frequency: 'miercuri și vineri', rotates: false, source })
const item = (kind: ItemKind, label: string, source: string, frequency?: string, note?: string): SeedItem =>
  ({ kind, label, rotates: false, source, ...(frequency ? { frequency } : {}), ...(note ? { note } : {}) })
const uleiMaslu = item('PRACTICA', 'Ulei de la Sfântul Maslu în mâncare', 'Ulei de la Sf. Maslu în mâncare')
const spovedit = item('TAINA', 'Spovedit și împărtășit', 'Spovedit și împărtășit')

const SPIRIDON = 'Ac. Sf. Spiridon'
const ARH = 'Ac. Sf. Arh. Mihail și Gavriil'
const MINA = 'Ac. Sf. M. Mc. Mina'
const STELIAN = 'Ac. Sf. Stelian'
const ACOP = 'Ac. Acoperământul Maicii Domnului'
const BUNA_VESTIRE = 'Ac. Bunei Vestiri'
const IOAN = 'Ac. Sf. Ioan Botezătorul'
const PANTELIMON = 'Ac. Sf. Pantelimon'

export const SEED_PROGRAMS: SeedProgram[] = [
  { slug: 'spor', title: 'Spor', group: 'MUNCA_BANI', items: [
    paraclis, ac(SPIRIDON),
    { ...canon, label: 'Canon de rugăciune către Îngerul Păzitor', source: 'Canon de rugăciune către Îngerul Păzitor' },
    imparate, post('Miercuri și Vineri post'),
  ] },
  { slug: 'luminarea-mintii', title: 'Luminarea minții', group: 'COPII', items: [
    ac(SPIRIDON), paraclis, canon, ac(STELIAN), imparate,
  ] },
  { slug: 'vicii', title: 'Vicii (beție, fumat ș.a.)', group: 'DUHOVNICESC', items: [
    paraclis, ac(ARH), ac(MINA),
    item('PSALTIRE', 'Psaltirea în 40 zile', 'Psaltirea în 40 zile'),
    canon,
    item('PSALM', 'Psalmii 37, 67, 72', 'Psalmii 37, 67, 72 – zilnic', 'zilnic'),
  ] },
  { slug: 'oprirea-datoriilor', title: 'Oprirea datoriilor', group: 'MUNCA_BANI', items: [
    paraclis, ac(SPIRIDON), canon, imparate,
  ] },
  { slug: 'multumire', title: 'Mulțumire', group: 'DUHOVNICESC', items: [
    ac(ACOP), canon, paraclis, imparate,
  ] },
  { slug: 'proces-paguba', title: 'Proces / Pagubă', group: 'MUNCA_BANI', items: [
    ac(MINA), ac(ARH), paraclis,
    item('PSALTIRE', 'O Psaltire în 40 zile', 'O Psaltire în 40 zile (una–două catisme/zi)', 'una–două catisme/zi'),
  ] },
  { slug: 'invatatura-copii', title: 'Învățătură copii', group: 'COPII', items: [
    ac(STELIAN), ac(SPIRIDON), paraclis, imparate,
  ] },
  { slug: 'intregirea-familiei', title: 'Întregirea familiei', group: 'FAMILIE', items: [
    ac(ARH), ac(MINA), imparate,
    item('PSALTIRE', 'Psaltirea de 2 ori', 'Psaltirea de 2 ori (1 catismă/zi)', '1 catismă/zi'),
    post('Miercuri și Vineri – post'),
  ] },
  { slug: 'tranzactie', title: 'Tranzacție', group: 'MUNCA_BANI', items: [
    ac(MINA), ac(BUNA_VESTIRE), ac(SPIRIDON), imparate,
  ] },
  { slug: 'casatorie', title: 'Căsătorie', group: 'FAMILIE', items: [
    ac('Ac. Sf. Nicolae'), ac(SPIRIDON), paraclis, imparate,
  ] },
  { slug: 'serviciu', title: 'Serviciu', group: 'MUNCA_BANI', items: [
    ac(SPIRIDON), ac(MINA), ac(BUNA_VESTIRE), paraclis, imparate,
  ] },
  { slug: 'copil-sanatos-copil-linistit', title: 'Copil sănătos / Copil liniștit', group: 'COPII', items: [
    ac(STELIAN), ac(SPIRIDON), ac(IOAN), canon, ac(ACOP), paraclis,
    item('PSALM', 'Psalmii 37 și 67', 'Psalmii 37 și 67 – zilnic', 'zilnic'),
    imparate,
  ] },
  { slug: 'vindecare-operatie', title: 'Vindecare / Op.', group: 'SANATATE', items: [
    ac(ACOP), ac(ARH), ac(IOAN), ac(PANTELIMON),
    item('PSALM', 'Psalmii 37 și 67', 'Psalmii 37 și 67 seara', 'seara'),
    imparate,
    item('TAINA', 'Sfântul Maslu', 'De 7 ori la Sf. Maslu', 'de 7 ori'),
    uleiMaslu, spovedit,
  ] },
  { slug: 'zamislire-nastere-usoara', title: 'Zămislire / Naștere ușoară', group: 'FAMILIE', items: [
    ac('Ac. Sf. Ioachim și Ana'), ac(IOAN), ac(ARH), ac(STELIAN),
    item('PRACTICA', 'Aghiazmă zămislire', 'Aghiazmă (agheazmă) zămislire', undefined, 'În foaie: „Agheazmă zămislire”.'),
    spovedit,
    item('PRACTICA', 'Sfântul Maslu, ulei în mâncare', 'Sfântul Maslu, ulei în mâncare'),
  ] },
  { slug: 'sanatate', title: 'Sănătate', group: 'SANATATE', items: [
    ac(ACOP), ac(PANTELIMON), ac(IOAN), uleiMaslu, spovedit,
  ] },
  { slug: 'ferire-de-rele', title: 'Ferire de rele / Lucruri necurate', group: 'DUHOVNICESC', items: [
    ac(ACOP), ac(MINA), ac(ARH), canon,
    item('PSALM', 'Psalmii 37 și 67', 'Psalmii 37 și 67 – zilnic', 'zilnic'),
    imparate, post('Miercuri și Vineri post'), uleiMaslu,
    item('PRACTICA', 'Anafură și aghiazmă', 'Anafură și aghiazmă dimineața', 'dimineața'),
  ] },
  { slug: 'intelegere-copii', title: 'Înțelegere copii', group: 'COPII', items: [
    ac(STELIAN), ac(ACOP), canon, ac(ARH), imparate, paraclis,
  ] },
  { slug: 'examen', title: 'Examen', group: 'COPII', items: [
    ac(SPIRIDON), paraclis, canon,
  ] },
  { slug: 'liniste-in-casa', title: 'Liniște / Liniște în casă', group: 'FAMILIE', items: [
    ac(ACOP), canon, ac(ARH), item('PSALM', 'Psalmul 72', 'Psalmul 72'),
  ] },
  { slug: 'grabnic-ajutor', title: 'Grabnic ajutor', group: 'DUHOVNICESC', items: [
    ac(BUNA_VESTIRE), canon, imparate,
  ] },
]

/** Numărul de elemente pe program, după foi (verificat de teste și de seed). */
export const EXPECTED_ITEM_COUNTS: Record<string, number> = {
  spor: 5, 'luminarea-mintii': 5, vicii: 6, 'oprirea-datoriilor': 4, multumire: 4, 'proces-paguba': 4,
  'invatatura-copii': 4, 'intregirea-familiei': 5, tranzactie: 4, casatorie: 4, serviciu: 5,
  'copil-sanatos-copil-linistit': 8, 'vindecare-operatie': 9, 'zamislire-nastere-usoara': 7, sanatate: 5,
  'ferire-de-rele': 9, 'intelegere-copii': 6, examen: 3, 'liniste-in-casa': 4, 'grabnic-ajutor': 3,
}

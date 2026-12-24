#!/usr/bin/env node
/**
 * Proba E2E „Programe de rugăciune” (docs/programe-rugaciune.md). Bază PGlite temporară (schema de pe main + SQL-ul nou),
 * seed-ul real rulat de 2 ori, build de producție (`next start`), Chromium (desktop și iPhone).
 *
 * Se rulează dintr-o copie a proiectului FĂRĂ fișiere .env, după `next build`:
 *   OLD_SCHEMA_SQL=<schema de pe main.sql> NEW_SCHEMA_SQL=backups/programe-rugaciune-schema-2026-12-24.sql \
 *   PLAYWRIGHT_MODULE=/cale/playwright/index.mjs SHOTS=/cale/capturi node e2e/programe-rugaciune.e2e.mjs
 */
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import bcrypt from 'bcryptjs'
import { PGlite } from '@electric-sql/pglite'
import { PGLiteSocketServer } from '@electric-sql/pglite-socket'

const { OLD_SCHEMA_SQL, NEW_SCHEMA_SQL, PLAYWRIGHT_MODULE } = process.env
if (!OLD_SCHEMA_SQL || !NEW_SCHEMA_SQL || !PLAYWRIGHT_MODULE) throw new Error('Lipsesc OLD_SCHEMA_SQL, NEW_SCHEMA_SQL sau PLAYWRIGHT_MODULE.')
if (fs.existsSync('.env') || fs.existsSync('.env.local')) throw new Error('Rulează dintr-o copie fără .env: scriptul nu trebuie să poată ajunge la o bază reală.')
const { chromium } = await import(pathToFileURL(PLAYWRIGHT_MODULE).href)

const DB_PORT = 54334
const WEB_PORT = 3464
const BASE = `http://localhost:${WEB_PORT}`
const API = `http://127.0.0.1:${WEB_PORT}`
const SHOTS = process.env.SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), 'capturi-'))
const DB_URL = `postgresql://postgres:postgres@127.0.0.1:${DB_PORT}/postgres?sslmode=disable&connection_limit=1`
const ADMIN = { email: 'admin@exemplu.md', password: 'parola-de-proba' }
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'

// Datele din foi (verificate și de testele unitare)
const EXPECTED = {
  spor: 5, 'luminarea-mintii': 5, vicii: 6, 'oprirea-datoriilor': 4, multumire: 4, 'proces-paguba': 4,
  'invatatura-copii': 4, 'intregirea-familiei': 5, tranzactie: 4, casatorie: 4, serviciu: 5,
  'copil-sanatos-copil-linistit': 8, 'vindecare-operatie': 9, 'zamislire-nastere-usoara': 7, sanatate: 5,
  'ferire-de-rele': 9, 'intelegere-copii': 6, examen: 3, 'liniste-in-casa': 4, 'grabnic-ajutor': 3,
}
// Titlurile reale din biblioteca de pe producție (2026-12-24), ca potrivirea automată să fie probată pe date reale.
const LIBRARY = [
  ['ACATIST', 'acatistul-de-multumire-slava-lui-dumnezeu-pentru-toate', 'Acatistul de mulţumire „Slavă lui Dumnezeu pentru toate!”'],
  ['ACATIST', 'acatistul-intrarii-in-biserica-a-maicii-domnului', 'Acatistul Intrării în Biserică (Templu) a Maicii Domnului'],
  ['ACATIST', 'acatistul-maicii-domnului-bucuria-tuturor-celor-necajiti', 'Acatistul Maicii Domnului Bucuria tuturor celor necăjiți'],
  ['ACATIST', 'acatistul-maicii-domnului-grabnic-ajutatoare', 'Acatistul Maicii Domnului Grabnic Ajutătoare'],
  ['ACATIST', 'acatistul-maicii-domnului-potirul-nesecat', 'Acatistul Maicii Domnului Potirul Nesecat'],
  ['ACATIST', 'acatistul-sfantului-ierarh-nicolae-arhiepiscopul-de-mira-lichia', 'Acatistul Sfântului Ierarh Nicolae, Arhiepiscopul de Mira-Lichia'],
  ['ACATIST', 'acatistul-sfantului-ierarh-spiridon-episcopul-trimitundei', 'Acatistul Sfântului Ierarh Spiridon, Episcopul Trimitundei'],
  ['ACATIST', 'acatistul-sfantului-ioan-botezatorul', 'Acatistul Sfântului Prooroc Ioan, Botezătorul și Înaintemergătorul Domnului'],
  ['ACATIST', 'acatistul-sfantului-stelian-ocrotitorul-copiilor', 'Acatistul Sfântului Stelian, ocrotitorul copiilor'],
  ['ACATIST', 'acatistul-sfintei-cuvioase-parascheva-de-la-iasi', 'Acatistul Sfintei Cuvioase Parascheva de la Iași'],
  ['ACATIST', 'acatistul-sfintei-treimi', 'Acatistul Sfintei Treimi'],
  ['ACATIST', 'rugaciunea-catre-pantelimon', 'Rugăciunea Preasfinţitului Eremei (Schimnicul) către Sfântul Mare Mucenic Pantelimon (vindecătorul de boli)'],
  ['RUGACIUNE', 'luni', 'Luni'],
  ['ALTELE', 'prohodul-maicii-domnului', 'Prohodul Maicii Domnului'],
]
const EXPECTED_LINKED = 19

const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? '  ✓' : '  ✗'} ${name}${detail ? ` — ${detail}` : ''}`) }
const step = name => console.log(`\n▸ ${name}`)
const sleep = ms => new Promise(r => setTimeout(r, ms))
const run = promisify(execFile)

// ─── Baza: schema de pe main + SQL-ul nou ──────────────────────────────────

step('Migrare pe o copie a schemei curente')
const pg = new PGlite()
await pg.waitReady
await pg.exec(fs.readFileSync(OLD_SCHEMA_SQL, 'utf8'))
const q = async (sql, ...p) => (await pg.query(sql, p)).rows
await pg.query(`INSERT INTO "User"(id, email, password, role, name) VALUES ('u1',$1,$2,'admin','Admin')`, [ADMIN.email, await bcrypt.hash(ADMIN.password, 4)])
for (const [i, [type, slug, title]] of LIBRARY.entries()) {
  await pg.query(`INSERT INTO "LibraryBook"(id, slug, "titleRo", type, "contentRo", ordine) VALUES ($1,$2,$3,$4,$5,$6)`, [`b${i}`, slug, title, type, `<p>Textul: ${title}</p>`, i])
}
await pg.exec(`INSERT INTO "Article"(id, slug, "titleRo", "contentRo", published, "publishedAt") VALUES ('a0','existent','Articol existent','<p>vechi</p>', true, now() - interval '2 days')`)
const tablesBefore = Number((await q(`SELECT count(*)::int n FROM information_schema.tables WHERE table_schema='public'`))[0].n)
const newSql = fs.readFileSync(NEW_SCHEMA_SQL, 'utf8')
await pg.exec(newSql)
const statements = newSql.split('\n').filter(l => !l.startsWith('--')).join('\n').split(';').map(s => s.trim().replace(/\s+/g, ' ')).filter(Boolean)
const allowed = s => /^(BEGIN|COMMIT)$/.test(s)
  || /^CREATE TYPE "(PrayerProgramGroup|PrayerItemKind)" AS ENUM/.test(s)
  || /^CREATE TABLE "(PrayerProgram|PrayerProgramItem)" \(/.test(s)
  || /^CREATE (UNIQUE )?INDEX "[^"]+" ON "(PrayerProgram|PrayerProgramItem)"/.test(s)
  || /^ALTER TABLE "PrayerProgramItem" ADD CONSTRAINT "[^"]+" FOREIGN KEY/.test(s)
check('SQL: doar tipuri, tabele, indexuri și chei noi (PrayerProgram*)', statements.every(allowed), `${statements.length} instrucțiuni`)
check('SQL: fără DROP / UPDATE / DELETE / ALTER pe tabele existente', !/\b(DROP|UPDATE|DELETE)\b/i.test(newSql.replace(/ON (DELETE|UPDATE) (CASCADE|SET NULL)/g, '')) && !/ALTER TABLE "(?!PrayerProgramItem")/.test(newSql))
const tablesAfter = Number((await q(`SELECT count(*)::int n FROM information_schema.tables WHERE table_schema='public'`))[0].n)
check('SQL: două tabele noi, datele existente rămân', tablesAfter === tablesBefore + 2 && (await q(`SELECT count(*)::int n FROM "LibraryBook"`))[0].n === LIBRARY.length)

const server = new PGLiteSocketServer({ db: pg, port: DB_PORT, host: '127.0.0.1', maxConnections: 30 })
await server.start()
const env = {
  ...process.env, DATABASE_URL: DB_URL, DIRECT_URL: DB_URL, AUTH_SECRET: 'secret-de-proba-e2e', NEXTAUTH_SECRET: 'secret-de-proba-e2e',
  NEXTAUTH_URL: BASE, AUTH_URL: BASE, AUTH_TRUST_HOST: 'true', NODE_ENV: 'production', PORT: String(WEB_PORT), HOSTNAME: '0.0.0.0',
  NEXT_PUBLIC_SITE_URL: BASE, WEBAUTHN_ORIGIN: BASE, WEBAUTHN_RP_ID: 'localhost',
}
const diff = await run('node_modules/.bin/prisma', ['migrate', 'diff', '--from-config-datasource', '--to-schema', 'prisma/schema.prisma', '--script'], { env, encoding: 'utf8' })
const diffSql = diff.stdout.split('\n').filter(l => l.trim() && !l.startsWith('--')).join('\n')
check('prisma migrate diff: baza migrată = schema.prisma (fără drift)', diffSql === '', diffSql.slice(0, 200))

// ─── Seed: rulat de 2 ori ─────────────────────────────────────────────────

step('Seed idempotent (scriptul real, de 2 ori)')
const seed = async (...args) => (await run('node_modules/.bin/ts-node', ['--compiler-options', '{"module":"CommonJS"}', 'scripts/seed-programe-rugaciune.ts', ...args], { env, encoding: 'utf8' })).stdout
const counts = async () => ({
  programs: (await q(`SELECT count(*)::int n FROM "PrayerProgram"`))[0].n,
  items: (await q(`SELECT count(*)::int n FROM "PrayerProgramItem"`))[0].n,
  linked: (await q(`SELECT count(*)::int n FROM "PrayerProgramItem" WHERE "linkedContentId" IS NOT NULL`))[0].n,
  per: Object.fromEntries((await q(`SELECT p.slug, count(i.*)::int n FROM "PrayerProgram" p LEFT JOIN "PrayerProgramItem" i ON i."programId"=p.id GROUP BY 1`)).map(r => [r.slug, r.n])),
})
const dry = await seed('--dry-run')
check('--dry-run nu scrie nimic', (await counts()).programs === 0 && /Legate automat: 19 din 69/.test(dry), dry.split('\n').find(l => l.startsWith('Legate')))
const out1 = await seed()
const c1 = await counts()
check('prima rulare: 20 de programe, 104 elemente', c1.programs === 20 && c1.items === 104, out1.split('\n')[0])
check('numărul de elemente pe program = foile', JSON.stringify(Object.fromEntries(Object.entries(c1.per).sort())) === JSON.stringify(Object.fromEntries(Object.entries(EXPECTED).sort())))
check(`legare automată: ${EXPECTED_LINKED} elemente`, c1.linked === EXPECTED_LINKED, String(c1.linked))
const linkedTitles = await q(`SELECT DISTINCT b.slug FROM "PrayerProgramItem" i JOIN "LibraryBook" b ON b.id=i."linkedContentId" ORDER BY 1`)
check('legăturile duc la acatistele potrivite (Spiridon, Stelian, Nicolae, Ioan Botezătorul)', JSON.stringify(linkedTitles.map(r => r.slug)) === JSON.stringify([
  'acatistul-sfantului-ierarh-nicolae-arhiepiscopul-de-mira-lichia', 'acatistul-sfantului-ierarh-spiridon-episcopul-trimitundei',
  'acatistul-sfantului-ioan-botezatorul', 'acatistul-sfantului-stelian-ocrotitorul-copiilor']))
check('rugăciunea către Sf. Pantelimon NU e legată ca acatist', (await q(`SELECT count(*)::int n FROM "PrayerProgramItem" WHERE "linkedContentId"='b11'`))[0].n === 0)
// o modificare din admin nu trebuie suprascrisă de a doua rulare
await pg.exec(`UPDATE "PrayerProgram" SET intro='Cu binecuvântarea duhovnicului.' WHERE slug='examen'`)
const ids1 = (await q(`SELECT id FROM "PrayerProgramItem" ORDER BY id`)).map(r => r.id).join()
const out2 = await seed()
const c2 = await counts()
check('a doua rulare: tot 20 de programe și 104 elemente (fără dubluri)', c2.programs === 20 && c2.items === 104 && JSON.stringify(c2.per) === JSON.stringify(c1.per), out2.split('\n')[0])
check('a doua rulare: aceleași elemente, modificările din admin rămân', (await q(`SELECT id FROM "PrayerProgramItem" ORDER BY id`)).map(r => r.id).join() === ids1
  && (await q(`SELECT intro FROM "PrayerProgram" WHERE slug='examen'`))[0].intro === 'Cu binecuvântarea duhovnicului.')
check('etichete complete (fără „Ac.”/„Sf.”) și rotație doar la acatiste',
  (await q(`SELECT count(*)::int n FROM "PrayerProgramItem" WHERE label ~ '(Ac|Sf|Mc|Arh)\\.' OR (rotates <> (kind='ACATIST'))`))[0].n === 0)
check('toate programele: 40 de zile, câte un acatist pe zi, publicate', (await q(`SELECT count(*)::int n FROM "PrayerProgram" WHERE "durationDays"=40 AND "acatistRotation" AND published`))[0].n === 20)

// ─── Server ───────────────────────────────────────────────────────────────

const NODE_OPTIONS = `${process.env.NODE_OPTIONS ?? ''} --require ${path.resolve('e2e/pwa-mobil/pg-single-connection.cjs')}`.trim()
const web = spawn('node_modules/.bin/next', ['start', '-p', String(WEB_PORT), '-H', '0.0.0.0'], { env: { ...env, NODE_OPTIONS }, stdio: ['ignore', 'pipe', 'pipe'] })
const serverLog = []
web.stdout.on('data', d => serverLog.push(String(d)))
web.stderr.on('data', d => serverLog.push(String(d)))
for (let i = 0; i < 120; i++) {
  try { if ((await fetch(`${API}/api/health`)).status < 500) break } catch { /* încă pornește */ }
  await sleep(500)
}

let browser
const consoleErrors = []
let ipSeq = 0
async function newContext({ mobile = false, timezoneId } = {}) {
  return browser.newContext({
    ...(mobile
      ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, userAgent: IPHONE_UA }
      : { viewport: { width: 1360, height: 900 } }),
    ...(timezoneId ? { timezoneId } : {}),
    locale: 'ro-RO',
    extraHTTPHeaders: { 'x-forwarded-for': `198.51.100.${++ipSeq}` },
  })
}
async function newPage(context) {
  const page = await context.newPage()
  page.on('console', m => { if (m.type() === 'error') consoleErrors.push(`${page.url()}: ${m.text()}`) })
  page.on('pageerror', e => consoleErrors.push(`${page.url()}: ${e.message}`))
  return page
}
const go = async (page, url) => {
  const r = await page.goto(url, { waitUntil: 'load' })
  await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {})
  return r
}
const shot = (page, name, full = false) => page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: full }).catch(() => {})
// Adresele absolute din pagini folosesc NEXT_PUBLIC_SITE_URL de la build: le aducem pe serverul local (nicio cerere în afară).
const local = u => { const x = new URL(u); return `${BASE}${x.pathname}${x.search}` }
const ldOf = async (page, type) => (await page.locator('script[type="application/ld+json"]').allTextContents()).map(t => JSON.parse(t)).find(d => d['@type'] === type)
let SITE = ''
const noHorizontalOverflow = page => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)
const ymdAgo = (page, days) => page.evaluate(d => { const t = new Date(); t.setDate(t.getDate() - d); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}` }, days)

try {
  browser = await chromium.launch()

  // ─── 1. Lista ─────────────────────────────────────────────────────────────
  step('Lista publică: grupe, căutare, SEO')
  const desk = await newContext()
  const p = await newPage(desk)
  const r0 = await go(p, `${BASE}/programe-de-rugaciune`)
  check('/programe-de-rugaciune → 200', r0.status() === 200)
  check('20 de carduri', await p.getByTestId('pp-card').count() === 20)
  check('5 grupe (h2)', await p.locator('.pp-group h2').count() === 5)
  check('titlul paginii și descrierea unice', (await p.title()).includes('Programe de rugăciune') && !!(await p.locator('meta[name="description"]').getAttribute('content')))
  const ldList = await ldOf(p, 'CollectionPage')
  check('schema.org: CollectionPage + ItemList cu 20 de elemente', ldList['@type'] === 'CollectionPage' && ldList.mainEntity.itemListElement.length === 20)
  const canonical = await p.locator('link[rel="canonical"]').getAttribute('href')
  SITE = new URL(canonical).origin
  check('link canonic absolut către /programe-de-rugaciune', new URL(canonical).pathname === '/programe-de-rugaciune' && SITE.startsWith('https://'), canonical)
  await shot(p, '01-lista-desktop', true)

  await p.getByLabel('Caută un program').fill('examen')
  await p.waitForFunction(() => document.querySelectorAll('[data-testid="pp-card"]').length === 1)
  check('căutare „examen” → 1 program', (await p.getByTestId('pp-card').count()) === 1 && (await p.getByTestId('pp-card').textContent()).includes('Examen'))
  await p.getByLabel('Caută un program').fill('spiridon')
  await sleep(300)
  check('căutare după rugăciune („spiridon”, fără diacritice) → 9 programe', (await p.getByTestId('pp-card').count()) === 9, String(await p.getByTestId('pp-card').count()))
  await p.getByLabel('Caută un program').fill('sănătate')
  await sleep(300)
  check('căutare „sănătate” găsește grupa (Vindecare / Op., Sănătate)', (await p.getByTestId('pp-card').count()) === 2)
  await p.getByLabel('Caută un program').fill('xyzxyz')
  await sleep(300)
  check('căutare fără rezultat → mesaj + „Arată toate”', await p.getByText('Niciun program nu se potrivește').isVisible())
  await p.getByRole('button', { name: 'Arată toate programele' }).click()
  await p.getByRole('button', { name: /Copii/ }).click()
  await sleep(200)
  check('filtru pe grupă „Copii” → 5 programe', (await p.getByTestId('pp-card').count()) === 5)
  await p.getByRole('button', { name: 'Toate' }).click()

  check('meniul principal: link „Rugăciuni”', (await p.locator('header nav a[href="/programe-de-rugaciune"]').count()) >= 1)
  check('subsol: „Programe de rugăciune”', (await p.locator('footer a[href="/programe-de-rugaciune"]').count()) === 1)
  await p.locator('header nav a[href="/programe-de-rugaciune"]').first().click().catch(() => {})

  // ─── 2. Pagina unui program + link-urile către bibliotecă ───────────────
  step('Pagina programului, link-uri către bibliotecă, OG')
  const r1 = await go(p, `${BASE}/programe-de-rugaciune/serviciu`)
  check('/programe-de-rugaciune/serviciu → 200', r1.status() === 200)
  check('mențiunea „Se citește câte un acatist pe zi. 40 de zile”', (await p.getByTestId('pp-notice').textContent()) === 'Se citește câte un acatist pe zi. 40 de zile')
  const labels = await p.locator('.pp-item-label').allTextContents()
  check('lista: 5 rugăciuni în ordinea foii, abrevieri dezvoltate', JSON.stringify(labels) === JSON.stringify([
    'Acatistul Sfântului Spiridon', 'Acatistul Sfântului Mare Mucenic Mina', 'Acatistul Bunei Vestiri', 'Paraclisul Maicii Domnului', 'Împărate Ceresc']), labels.join(' | '))
  check('frecvența lângă rugăciune („de 7 ori/zi”)', (await p.locator('.pp-freq').allTextContents()).includes('de 7 ori/zi'))
  const ld = await ldOf(p, 'WebPage')
  check('schema.org: WebPage + ItemList (5) + BreadcrumbList', ld['@type'] === 'WebPage' && ld.mainEntity.numberOfItems === 5 && ld.breadcrumb.itemListElement.length === 3)
  const og = await p.locator('meta[property="og:image"]').getAttribute('content')
  const ogRes = await p.request.get(local(og))
  check('imagine OG per program → PNG 1200×630', ogRes.status() === 200 && ogRes.headers()['content-type'] === 'image/png', og)
  fs.writeFileSync(path.join(SHOTS, '02-og-serviciu.png'), await ogRes.body())
  const ogLong = await p.request.get(`${BASE}/og/programe-de-rugaciune/copil-sanatos-copil-linistit.png`)
  fs.writeFileSync(path.join(SHOTS, '02-og-titlu-lung.png'), await ogLong.body())
  check('OG pentru program inexistent → 404', (await p.request.get(`${BASE}/og/programe-de-rugaciune/nu-exista.png`)).status() === 404)
  check('program inexistent → 404', (await p.request.get(`${BASE}/programe-de-rugaciune/nu-exista`)).status() === 404)
  const share = await p.getByTestId('pp-actions').locator('a').evaluateAll(as => as.map(a => a.getAttribute('href')))
  check('trimitere: Viber, WhatsApp, Telegram', share.some(h => h.startsWith('viber://forward?text=')) && share.some(h => h.startsWith('https://wa.me/')) && share.some(h => h.startsWith('https://t.me/share/url')))
  await desk.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE })
  await p.getByRole('button', { name: 'Copiază linkul' }).click()
  await p.getByText('Linkul a fost copiat').waitFor({ timeout: 3000 })
  check('„Copiază linkul” copiază adresa programului', (await p.evaluate(() => navigator.clipboard.readText())) === `${SITE}/programe-de-rugaciune/serviciu`)

  // toate link-urile spre bibliotecă, din toate programele, răspund 200
  const hrefs = new Set()
  for (const slug of Object.keys(EXPECTED)) {
    const html = await (await fetch(`${API}/programe-de-rugaciune/${slug}`)).text()
    for (const m of html.matchAll(/href="(\/carti\/[^"]+)"/g)) hrefs.add(m[1])
  }
  const statuses = []
  for (const h of hrefs) statuses.push((await fetch(`${API}${h}`)).status)
  check(`link-urile către bibliotecă nu dau 404 (${hrefs.size} texte distincte)`, hrefs.size === 4 && statuses.every(s => s === 200), statuses.join(','))
  await p.locator('.pp-link').first().click()
  await p.waitForURL(/\/carti\/acatistul-sfantului-ierarh-spiridon/, { timeout: 15000 })
  check('click pe acatist → textul din bibliotecă', (await p.locator('h1').first().textContent()).includes('Spiridon'))

  // ─── 3. Urmărirea personală ───────────────────────────────────────────────
  step('Urmărire: Începe → bifare → reîncărcare → zile ratate → Reia')
  await go(p, `${BASE}/programe-de-rugaciune/serviciu`)
  check('înainte de start: butonul „Începe programul”', await p.getByRole('button', { name: 'Începe programul' }).isVisible())
  await p.getByRole('button', { name: 'Începe programul' }).click()
  check('ziua 1 din 40', (await p.getByTestId('pp-day').textContent()) === 'Ziua 1 din 40')
  check('acatistul de azi = primul din listă (Spiridon), cu link', (await p.getByTestId('pp-acatist').textContent()).includes('Acatistul Sfântului Spiridon') && await p.getByTestId('pp-acatist').locator('a').count() === 1)
  const todayChecks = await p.locator('.pp-check').allTextContents()
  check('lista de azi: acatistul zilei + paraclisul + Împărate Ceresc (fără celelalte acatiste)', todayChecks.length === 3 && !todayChecks.some(t => t.includes('Mina')), todayChecks.join(' | '))
  await p.getByLabel('Acatistul Sfântului Spiridon').check()
  await p.reload({ waitUntil: 'load' })
  await p.getByTestId('pp-day').waitFor()
  check('după reîncărcare: bifa rămâne', await p.getByLabel('Acatistul Sfântului Spiridon').isChecked())
  const stored = JSON.parse(await p.evaluate(() => localStorage.getItem('pm-program:serviciu')))
  check('localStorage: doar data de start și bifele (nimic personal)', Object.keys(stored).sort().join() === 'checks,start,v' && Object.keys(stored.checks).join() === '1')
  // nicio cerere la server cu starea
  check('progresul nu se trimite la server (fără cookie / API)', !(await p.evaluate(() => document.cookie)).includes('pm-program'))

  // ziua 12: start acum 11 zile, bife în zilele 1 și 3
  const start12 = await ymdAgo(p, 11)
  await p.evaluate(([s]) => localStorage.setItem('pm-program:serviciu', JSON.stringify({ v: 1, start: s, checks: { 1: ['x'], 3: ['y'] } })), [start12])
  await p.reload({ waitUntil: 'load' })
  await p.getByTestId('pp-day').waitFor()
  check('sărit peste zile: „Ziua 12 din 40”', (await p.getByTestId('pp-day').textContent()) === 'Ziua 12 din 40')
  check('acatistul zilei 12 = al 3-lea din rotație (Bunei Vestiri)', (await p.getByTestId('pp-acatist').textContent()).includes('Acatistul Bunei Vestiri'))
  const missed = await p.getByTestId('pp-missed').textContent()
  check('zilele ratate, arătate fără reproș', missed.startsWith('Zile fără bife: 2, 4, 5, 6, 7, 8, 9, 10 și 11.') && missed.includes('Poți bifa o zi trecută'), missed)
  check('bara de progres: 12/40', (await p.getByRole('progressbar').getAttribute('aria-valuenow')) === '12')
  await p.getByRole('button', { name: 'Ziua 5: fără bife' }).click()
  check('o zi trecută se poate selecta (ziua 5 → acatistul zilei 5 = Mina)', (await p.getByTestId('pp-acatist').textContent()).includes('Mina'))
  await p.getByLabel('Acatistul Sfântului Mare Mucenic Mina').check()
  check('bifă pe ziua 5 → ziua 5 nu mai e ratată', !(await p.getByTestId('pp-missed').textContent()).includes(' 5,'))
  await p.getByRole('button', { name: 'Înapoi la ziua de azi' }).click()
  await shot(p, '03-urmarire-ziua-12', true)

  // după 40 de zile
  await p.evaluate(([s]) => localStorage.setItem('pm-program:serviciu', JSON.stringify({ v: 1, start: s, checks: {} })), [await ymdAgo(p, 45)])
  await p.reload({ waitUntil: 'load' })
  await p.getByTestId('pp-day').waitFor()
  check('după 40 de zile: „Cele 40 de zile s-au încheiat”', (await p.getByTestId('pp-day').textContent()) === 'Cele 40 de zile s-au încheiat')
  // stare stricată
  await p.evaluate(() => localStorage.setItem('pm-program:serviciu', '{stricat'))
  await p.reload({ waitUntil: 'load' })
  check('stare stricată în localStorage → din nou „Începe programul”, fără eroare', await p.getByRole('button', { name: 'Începe programul' }).isVisible())
  await p.getByRole('button', { name: 'Începe programul' }).click()
  await p.getByLabel('Paraclisul Maicii Domnului').check()
  await p.getByRole('button', { name: 'Reia de la capăt' }).click()
  await p.getByRole('button', { name: 'Da, reia de azi' }).click()
  check('„Reia de la capăt” → ziua 1, fără bife', (await p.getByTestId('pp-day').textContent()) === 'Ziua 1 din 40' && !(await p.getByLabel('Paraclisul Maicii Domnului').isChecked()))

  // fus orar: data de start e cea locală a vizitatorului
  const tz = await newContext({ timezoneId: 'Pacific/Kiritimati' })
  const tp = await newPage(tz)
  await go(tp, `${BASE}/programe-de-rugaciune/examen`)
  await tp.getByRole('button', { name: 'Începe programul' }).click()
  const tzStart = JSON.parse(await tp.evaluate(() => localStorage.getItem('pm-program:examen'))).start
  const expectTz = new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Kiritimati', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  check('fus orar UTC+14: ziua de start = data locală a vizitatorului', tzStart === expectTz, `${tzStart} / ${expectTz}`)
  check('nota de început din admin apare pe pagină', (await tp.locator('.pp-intro').textContent()) === 'Cu binecuvântarea duhovnicului.')
  await tz.close()

  // ─── 4. Tipărire ──────────────────────────────────────────────────────────
  step('Foaia de tipărit')
  await go(p, `${BASE}/programe-de-rugaciune/vindecare-operatie`)
  check('pe ecran, foaia de tipărit e ascunsă', !(await p.getByTestId('pp-print-sheet').isVisible()))
  await p.emulateMedia({ media: 'print' })
  const printState = await p.evaluate(() => ({
    sheet: getComputedStyle(document.querySelector('.pp-print')).display,
    others: [...document.body.children].filter(e => !e.classList.contains('pp-print')).map(e => getComputedStyle(e).display),
    bg: getComputedStyle(document.body).backgroundColor,
    items: document.querySelectorAll('.pp-print li').length,
    notice: document.querySelector('.pp-print-notice')?.textContent,
    h1: getComputedStyle(document.querySelector('.pp-print-title')).fontSize,
  }))
  check('CSS print: doar foaia (titlu mare, 9 buline, mențiunea), restul ascuns, fundal alb',
    printState.sheet === 'block' && printState.others.every(d => d === 'none') && printState.items === 9 && printState.notice === 'Se citește câte un acatist pe zi. 40 de zile' && printState.bg === 'rgb(255, 255, 255)' && parseFloat(printState.h1) >= 40,
    JSON.stringify(printState))
  await shot(p, '04-tiparire', true)
  const pdf = await p.pdf({ format: 'A4', printBackground: true })
  fs.writeFileSync(path.join(SHOTS, '04-vindecare.pdf'), pdf)
  const pages = (pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) ?? []).length
  check('PDF: o singură pagină A4 pentru programul cu 9 rugăciuni', pages === 1, `${pages} pagini`)
  await p.emulateMedia({ media: 'screen' })
  check('butonul „Tipărește / Descarcă PDF” există', await p.getByTestId('pp-print').isVisible())

  // ─── 5. Mobil + accesibilitate ────────────────────────────────────────────
  step('Telefon (390 px) și accesibilitate')
  const mob = await newContext({ mobile: true })
  const mp = await newPage(mob)
  await go(mp, `${BASE}/programe-de-rugaciune`)
  check('lista pe telefon: fără scroll orizontal', await noHorizontalOverflow(mp))
  const longTitle = await mp.getByTestId('pp-card').filter({ hasText: 'Ferire de rele' }).locator('h3').evaluate(e => ({ sw: e.scrollWidth, cw: e.clientWidth, lines: Math.round(e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight)) }))
  check('titlu lung („Ferire de rele / Lucruri necurate”) se rupe pe rânduri, nu se taie', longTitle.sw <= longTitle.cw + 1 && longTitle.lines >= 1, JSON.stringify(longTitle))
  await shot(mp, '05-lista-telefon', true)
  await go(mp, `${BASE}/programe-de-rugaciune/vindecare-operatie`)
  check('program cu 9 elemente pe telefon: fără scroll orizontal', await noHorizontalOverflow(mp))
  await mp.getByRole('button', { name: 'Începe programul' }).tap()
  check('pe telefon: „Începe” prin atingere', (await mp.getByTestId('pp-day').textContent()) === 'Ziua 1 din 40')
  check('grila de zile încape pe ecran', await noHorizontalOverflow(mp))
  await shot(mp, '05-program-telefon', true)
  await go(mp, `${BASE}/programe-de-rugaciune/copil-sanatos-copil-linistit`)
  check('titlu lung pe pagina programului: fără scroll orizontal', await noHorizontalOverflow(mp))
  await shot(mp, '05-titlu-lung-telefon')

  // tastatură
  await go(p, `${BASE}/programe-de-rugaciune/grabnic-ajutor`)
  await p.getByRole('button', { name: 'Începe programul' }).focus()
  await p.keyboard.press('Enter')
  await p.getByTestId('pp-day').waitFor()
  const firstCheck = p.locator('.pp-check input').first()
  await firstCheck.focus()
  await p.keyboard.press('Space')
  check('tastatură: Enter pornește programul, Space bifează', await firstCheck.isChecked())
  // etichete și nume accesibile
  const a11y = await p.evaluate(() => {
    const unlabeled = [...document.querySelectorAll('input, select, textarea')].filter(el => el.type !== 'hidden' && !el.labels?.length && !el.getAttribute('aria-label'))
    const nameless = [...document.querySelectorAll('button, a[href]')].filter(el => !(el.textContent.trim() || el.getAttribute('aria-label')))
    return { unlabeled: unlabeled.length, nameless: nameless.length, h1: document.querySelectorAll('h1').length, lang: document.documentElement.lang }
  })
  check('etichete: fiecare câmp are etichetă, fiecare buton/link are nume; un singur h1; lang=ro', a11y.unlabeled === 0 && a11y.nameless === 0 && a11y.h1 === 1 && a11y.lang === 'ro', JSON.stringify(a11y))
  // contrast (WCAG): textul nostru pe cel mai deschis fundal de card
  const contrast = await p.evaluate(() => {
    const lum = c => { const [r, g, b] = c.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05) }
    const BG = 'rgb(23, 41, 95)' // #17295f, capătul deschis al gradientului de card
    const sel = ['.pp-item-label', '.pp-item-meta', '.pp-freq', '.pp-rot', '.pp-notice', '.mute', '.pp-check', '.pp-day[data-state="missed"]', '.pp-day[data-state="today"]']
    return Object.fromEntries(sel.map(s => { const el = document.querySelector(s); return [s, el ? Math.round(ratio(getComputedStyle(el).color, BG) * 10) / 10 : null] }))
  })
  const low = Object.entries(contrast).filter(([, v]) => v !== null && v < 4.5)
  check('contrast text ≥ 4,5:1 (pe fundalul cel mai deschis)', low.length === 0, JSON.stringify(contrast))
  await go(p, `${BASE}/programe-de-rugaciune`)
  const listContrast = await p.evaluate(() => {
    const lum = c => { const [r, g, b] = c.match(/\d+(\.\d+)?/g).slice(0, 3).map(Number).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
    const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05) }
    return ['.pp-card-group', '.pp-card-meta', '.pp-card-desc', '.pp-card-title'].map(s => Math.round(ratio(getComputedStyle(document.querySelector(s)).color, 'rgb(23, 41, 95)') * 10) / 10)
  })
  check('contrast pe carduri ≥ 4,5:1', listContrast.every(v => v >= 4.5), listContrast.join(', '))
  await p.keyboard.press('Tab')
  let reachedCard = false
  for (let i = 0; i < 60 && !reachedCard; i++) {
    await p.keyboard.press('Tab')
    reachedCard = await p.evaluate(() => document.activeElement?.getAttribute('data-testid') === 'pp-card')
  }
  check('tastatură: cardurile se ating cu Tab', reachedCard)
  await p.keyboard.press('Enter')
  await p.waitForURL(/\/programe-de-rugaciune\/[a-z-]+$/, { timeout: 10000 })
  check('tastatură: Enter pe card deschide programul', true)

  // ─── 6. Sitemap, căutarea site-ului ──────────────────────────────────────
  step('Sitemap și căutarea site-ului')
  const sm = await (await fetch(`${API}/sitemap.xml`)).text()
  check('sitemap: lista + 20 de programe', sm.includes(`${SITE}/programe-de-rugaciune</loc>`) && Object.keys(EXPECTED).every(s => sm.includes(`${SITE}/programe-de-rugaciune/${s}</loc>`)))
  const cs = await (await fetch(`${API}/cautare?q=examen`)).text()
  check('căutarea site-ului găsește programul „Examen”', cs.includes('href="/programe-de-rugaciune/examen"'))

  // ─── 7. Admin: fără sesiune ───────────────────────────────────────────────
  step('Admin: neautentificat → refuzat')
  const anon = await newContext()
  const ap = await newPage(anon)
  await go(ap, `${BASE}/admin/programe-rugaciune`)
  check('/admin/programe-rugaciune fără sesiune → login', new URL(ap.url()).pathname === '/admin/login')
  const AR = ap.request
  const firstId = (await q(`SELECT id FROM "PrayerProgram" ORDER BY "order" LIMIT 1`))[0].id
  const firstItem = (await q(`SELECT id FROM "PrayerProgramItem" LIMIT 1`))[0].id
  const unauth = [
    await AR.get(`${BASE}/api/admin/programe-rugaciune`), await AR.post(`${BASE}/api/admin/programe-rugaciune`, { data: { title: 'X', group: 'COPII' } }),
    await AR.patch(`${BASE}/api/admin/programe-rugaciune/${firstId}`, { data: { published: false } }), await AR.delete(`${BASE}/api/admin/programe-rugaciune/${firstId}`),
    await AR.post(`${BASE}/api/admin/programe-rugaciune/${firstId}/items`, { data: { kind: 'POST', label: 'x' } }),
    await AR.post(`${BASE}/api/admin/programe-rugaciune/${firstId}/reorder`, { data: { ids: [] } }),
    await AR.patch(`${BASE}/api/admin/programe-rugaciune/items/${firstItem}`, { data: { label: 'x' } }), await AR.delete(`${BASE}/api/admin/programe-rugaciune/items/${firstItem}`),
    await AR.get(`${BASE}/api/admin/programe-rugaciune/books?q=a`),
  ].map(r => r.status())
  check('toate cele 9 rute API fără sesiune → 401', unauth.every(s => s === 401), unauth.join(','))
  check('nimic nu s-a schimbat după cererile neautentificate', (await counts()).items === 104 && (await q(`SELECT count(*)::int n FROM "PrayerProgram" WHERE published`))[0].n === 20)
  await anon.close()

  // ─── 8. Admin: CRUD ───────────────────────────────────────────────────────
  step('Admin: creare, elemente, reordonare, legare, publicare')
  const adm = await newContext()
  const dp = await newPage(adm)
  await go(dp, `${BASE}/admin/login?next=/admin/programe-rugaciune`)
  await dp.locator('input[type="email"]').fill(ADMIN.email)
  await dp.locator('input[type="password"]').fill(ADMIN.password)
  await dp.getByRole('button', { name: 'Intră în cont' }).click()
  await dp.waitForURL(u => u.pathname === '/admin/programe-rugaciune', { timeout: 20000 })
  await dp.getByTestId('admin-programs').locator('li').first().waitFor()
  check('login → înapoi la /admin/programe-rugaciune; 20 de programe', await dp.getByTestId('admin-programs').locator('li').count() === 20)
  check('„De legat”: 50 de elemente', (await dp.getByTestId('de-legat').locator('summary').textContent()).includes('De legat: 50'))
  check('link în meniul adminului', await dp.locator('a[href="/admin/programe-rugaciune"]').count() >= 1)

  await dp.getByLabel('Titlu').fill('Program de probă / titlu foarte lung pentru telefon')
  await dp.getByLabel('Grupa').selectOption('SANATATE')
  await dp.getByRole('button', { name: 'Creează și adaugă rugăciuni' }).click()
  await dp.waitForURL(/\/admin\/programe-rugaciune\/[^/]+$/, { timeout: 15000 })
  const newId = dp.url().split('/').pop()
  const created = (await q(`SELECT slug, published, "durationDays" FROM "PrayerProgram" WHERE id=$1`, newId))[0]
  check('program creat (nepublicat, 40 de zile, slug din titlu)', created?.slug === 'program-de-proba-titlu-foarte-lung-pentru-telefon' && created.published === false && created.durationDays === 40)
  check('program nepublicat → 404 public', (await fetch(`${API}/programe-de-rugaciune/${created.slug}`)).status === 404)
  check('slug duplicat → 409', (await dp.request.post(`${BASE}/api/admin/programe-rugaciune`, { data: { title: 'Spor', group: 'COPII' } })).status() === 409)
  check('date invalide → 400', (await dp.request.post(`${BASE}/api/admin/programe-rugaciune`, { data: { title: '', group: 'X' } })).status() === 400)

  const addItem = async (kind, label, frequency) => {
    const n = await dp.getByTestId('admin-item').count()
    await dp.getByRole('button', { name: '＋ Adaugă rugăciune' }).click()
    await dp.locator('select[name="kind"]').last().selectOption(kind)
    await dp.locator('input[name="label"]').last().fill(label)
    if (frequency) await dp.locator('input[name="frequency"]').last().fill(frequency)
    await dp.getByRole('button', { name: 'Adaugă', exact: true }).click()
    await dp.waitForFunction(n => document.querySelectorAll('[data-testid="admin-item"]').length === n + 1, n, { timeout: 10000 })
  }
  await addItem('ACATIST', 'Acatistul Sfântului Spiridon')
  await addItem('ACATIST', 'Acatistul Sfântului Stelian')
  await addItem('POST', 'Post', 'miercuri și vineri')
  const order = async () => (await q(`SELECT label FROM "PrayerProgramItem" WHERE "programId"=$1 ORDER BY "order"`, newId)).map(r => r.label)
  check('3 elemente adăugate, în ordine', JSON.stringify(await order()) === JSON.stringify(['Acatistul Sfântului Spiridon', 'Acatistul Sfântului Stelian', 'Post']))
  check('acatistele adăugate intră implicit în rotație', (await q(`SELECT count(*)::int n FROM "PrayerProgramItem" WHERE "programId"=$1 AND rotates`, newId))[0].n === 2)

  await dp.getByRole('button', { name: 'Mută „Post” mai sus' }).click()
  await dp.getByText('Ordinea a fost salvată.').waitFor({ timeout: 10000 })
  check('reordonare cu butoane (↑)', JSON.stringify(await order()) === JSON.stringify(['Acatistul Sfântului Spiridon', 'Post', 'Acatistul Sfântului Stelian']))
  // drag-and-drop: ultimul element deasupra primului
  const handles = dp.getByRole('button', { name: /^Mută „.*” \(trage/ })
  const from = await handles.nth(2).boundingBox()
  const to = await handles.nth(0).boundingBox()
  await dp.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await dp.mouse.down()
  for (let i = 1; i <= 12; i++) await dp.mouse.move(from.x + from.width / 2, from.y + (to.y - from.y - 10) * i / 12 + from.height / 2, { steps: 2 })
  await dp.mouse.up()
  await dp.getByText('Ordinea a fost salvată.').waitFor({ timeout: 10000 })
  await sleep(500)
  check('reordonare prin drag-and-drop', JSON.stringify(await order()) === JSON.stringify(['Acatistul Sfântului Stelian', 'Acatistul Sfântului Spiridon', 'Post']), (await order()).join(' | '))
  check('reordonare cu listă greșită → 409', (await dp.request.post(`${BASE}/api/admin/programe-rugaciune/${newId}/reorder`, { data: { ids: [firstItem] } })).status() === 409)

  // legare: Stelian prin sugestia automată
  const stelianRow = dp.getByTestId('admin-item').filter({ hasText: 'Acatistul Sfântului Stelian' })
  check('element nou fără text → „De legat”', await stelianRow.getByTestId('item-unlinked').isVisible())
  await stelianRow.getByRole('button', { name: 'Leagă la bibliotecă' }).click()
  await stelianRow.getByTestId('book-picker').getByRole('button', { name: /Stelian/ }).click()
  await dp.getByText('Textul din bibliotecă a fost legat.').waitFor({ timeout: 10000 })
  check('legare la articol (sugestie automată)', (await q(`SELECT b.slug FROM "PrayerProgramItem" i JOIN "LibraryBook" b ON b.id=i."linkedContentId" WHERE i."programId"=$1 AND i.label LIKE '%Stelian%'`, newId))[0]?.slug === 'acatistul-sfantului-stelian-ocrotitorul-copiilor')
  // legare prin căutare
  const spRow = dp.getByTestId('admin-item').filter({ hasText: 'Acatistul Sfântului Spiridon' })
  await spRow.getByRole('button', { name: 'Leagă la bibliotecă' }).click()
  await spRow.getByLabel('Caută textul în bibliotecă').fill('Trimitundei')
  await spRow.getByRole('button', { name: 'Caută', exact: true }).click()
  await spRow.getByTestId('book-picker').getByRole('button', { name: /Spiridon/ }).click()
  await spRow.getByText(/🔗 Acatistul Sfântului Ierarh Spiridon/).waitFor({ timeout: 10000 })
  check('legare prin căutare în bibliotecă', (await q(`SELECT count(*)::int n FROM "PrayerProgramItem" WHERE "programId"=$1 AND "linkedContentId" IS NOT NULL`, newId))[0].n === 2)
  check('legare la un text inexistent → 400', (await dp.request.patch(`${BASE}/api/admin/programe-rugaciune/items/${firstItem}`, { data: { linkedContentId: 'nu-exista' } })).status() === 400)

  // editare element
  const postRow = dp.getByTestId('admin-item').filter({ hasText: 'Post' })
  await postRow.getByRole('button', { name: 'Editează' }).click()
  await postRow.locator('input[name="frequency"]').fill('miercuri și vineri, tot anul')
  await postRow.getByRole('button', { name: 'Salvează elementul' }).click()
  await dp.getByText('Elementul a fost salvat.').waitFor({ timeout: 10000 })
  check('editare element', (await q(`SELECT frequency FROM "PrayerProgramItem" WHERE "programId"=$1 AND kind='POST'`, newId))[0].frequency === 'miercuri și vineri, tot anul')

  // publicare din editor
  await dp.getByLabel('Notă de început (opțional; ex. „cu binecuvântarea duhovnicului”)').fill('Cu binecuvântarea duhovnicului.')
  await dp.getByLabel('Publicat pe site').check()
  await dp.getByRole('button', { name: 'Salvează programul' }).click()
  await dp.getByText('Programul a fost salvat.').waitFor({ timeout: 10000 })
  const pub = await go(p, `${BASE}/programe-de-rugaciune/${created.slug}`)
  check('publicat → pagina publică apare imediat (cache invalidat)', pub.status() === 200)
  check('pe pagina publică: ordinea din admin și link-urile', JSON.stringify(await p.locator('.pp-item-label').allTextContents()) === JSON.stringify(['Acatistul Sfântului Stelian', 'Acatistul Sfântului Spiridon', 'Post']) && await p.locator('.pp-link').count() === 2)
  check('rotația urmează ordinea din admin (ziua 1 = Stelian)', await (async () => { await p.getByRole('button', { name: 'Începe programul' }).click(); return (await p.getByTestId('pp-acatist').textContent()).includes('Stelian') })())
  await go(p, `${BASE}/programe-de-rugaciune`)
  check('lista publică are acum 21 de programe', await p.getByTestId('pp-card').count() === 21)
  await shot(p, '06-lista-cu-program-nou', true)

  // depublicare din listă
  await go(dp, `${BASE}/admin/programe-rugaciune`)
  await dp.getByRole('button', { name: 'Depublică „Program de probă / titlu foarte lung pentru telefon”' }).click()
  await dp.getByText(/nu mai e public/).waitFor({ timeout: 10000 })
  check('depublicat → 404 public, lista revine la 20', (await fetch(`${API}/programe-de-rugaciune/${created.slug}`)).status === 404
    && (await (await fetch(`${API}/programe-de-rugaciune`)).text()).match(/data-testid="pp-card"/g)?.length === 20)
  await dp.getByRole('button', { name: 'Publică „Program de probă / titlu foarte lung pentru telefon”' }).click()
  await dp.getByText(/” e public\./).waitFor({ timeout: 10000 })
  check('republicat din listă', (await fetch(`${API}/programe-de-rugaciune/${created.slug}`)).status === 200)

  // „De legat” din listă duce la element
  await go(dp, `${BASE}/admin/programe-rugaciune`)
  await dp.getByTestId('de-legat').locator('summary').click()
  await dp.getByTestId('de-legat').getByRole('link', { name: 'Alege textul →' }).first().click()
  await dp.waitForURL(/#item-/, { timeout: 10000 })
  check('„De legat” → editorul programului, la element', /\/admin\/programe-rugaciune\/[^/#]+#item-/.test(dp.url()))
  await shot(dp, '07-admin-editor')

  // ștergere element + program
  await go(dp, `${BASE}/admin/programe-rugaciune/${newId}`)
  const delRow = dp.getByTestId('admin-item').filter({ hasText: 'Post' })
  await delRow.getByRole('button', { name: 'Șterge' }).click()
  await delRow.getByRole('button', { name: 'Da, șterge' }).click()
  await dp.getByText('Elementul a fost șters.').waitFor({ timeout: 10000 })
  check('ștergere element', (await order()).length === 2)
  await dp.getByRole('button', { name: 'Șterge programul' }).click()
  await dp.getByRole('button', { name: 'Da, șterge programul' }).click()
  await dp.waitForURL(u => u.pathname === '/admin/programe-rugaciune', { timeout: 10000 })
  check('ștergere program (cu elementele lui); cărțile legate rămân', (await q(`SELECT count(*)::int n FROM "PrayerProgram" WHERE id=$1`, newId))[0].n === 0
    && (await q(`SELECT count(*)::int n FROM "PrayerProgramItem" WHERE "programId"=$1`, newId))[0].n === 0 && (await q(`SELECT count(*)::int n FROM "LibraryBook"`))[0].n === LIBRARY.length)

  // admin pe telefon
  const madm = await newContext({ mobile: true })
  await madm.addCookies(await adm.cookies())
  const mdp = await newPage(madm)
  await go(mdp, `${BASE}/admin/programe-rugaciune/${firstId}`)
  await mdp.getByTestId('admin-items').waitFor()
  check('admin pe telefon: fără scroll orizontal', await noHorizontalOverflow(mdp))
  const before = (await q(`SELECT label FROM "PrayerProgramItem" WHERE "programId"=$1 ORDER BY "order"`, firstId)).map(r => r.label)
  await mdp.getByRole('button', { name: `Mută „${before[1]}” mai jos` }).tap()
  await mdp.getByText('Ordinea a fost salvată.').waitFor({ timeout: 10000 })
  const after = (await q(`SELECT label FROM "PrayerProgramItem" WHERE "programId"=$1 ORDER BY "order"`, firstId)).map(r => r.label)
  check('reordonare pe telefon (atingere pe ↓)', after[2] === before[1] && after[1] === before[2])
  await shot(mdp, '08-admin-telefon', true)
  await mdp.getByRole('button', { name: `Mută „${before[1]}” mai sus` }).tap()
  await mdp.getByText('Ordinea a fost salvată.').waitFor({ timeout: 10000 })

  // ─── 9. Regresie ──────────────────────────────────────────────────────────
  step('Regresie: restul site-ului și adminul')
  for (const path_ of ['/', '/carti', '/stiri', '/stiri/existent', '/biblie', '/calendar', '/cautare?q=acatist', '/contact', '/carti/acatistul-sfintei-treimi']) {
    const s = (await fetch(`${API}${path_}`)).status
    check(`${path_} → 200`, s === 200, String(s))
  }
  for (const path_ of ['/admin', '/admin/carti', '/admin/stiri', '/admin/mobil']) {
    const r = await go(dp, `${BASE}${path_}`)
    check(`admin ${path_} → 200 (logat)`, r.status() === 200 && new URL(dp.url()).pathname === path_)
  }
  check('GET /api/admin/carti merge ca înainte', (await dp.request.get(`${BASE}/api/admin/carti`)).status() === 200)
  check('OG Biblie (modulul comun de fonturi) → PNG', (await fetch(`${API}/og/biblie/ro/ioan/3.png`)).headers.get('content-type') === 'image/png')

  step('Final')
  const logText = serverLog.join('')
  check('logurile serverului fără erori [programe-rugaciune]', !/\[programe-rugaciune\]/.test(logText), logText.match(/\[programe-rugaciune\][^\n]*/)?.[0])
  const relevant = consoleErrors.filter(e => !/favicon|status of 4(0[0-9]|1[0-9]|29)|Failed to load resource/.test(e))
  check('fără erori în consolă', relevant.length === 0, relevant.slice(0, 5).join(' | '))
} catch (err) {
  check(`oprit: ${err.message.split('\n')[0]}`, false)
  console.log(err.stack?.split('\n').slice(0, 8).join('\n'))
  for (const [i, ctx] of browser?.contexts().entries() ?? []) for (const [j, pg_] of ctx.pages().entries()) await pg_.screenshot({ path: path.join(SHOTS, `eroare-${i}-${j}.png`) }).catch(() => {})
  console.log('consolă:', consoleErrors.slice(-6).join(' | '))
  console.log(serverLog.slice(-20).join('').slice(-2500))
} finally {
  await browser?.close()
  web.kill()
  await server.stop()
  await pg.close()
}

const failed = results.filter(r => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} verificări trecute. Capturi: ${SHOTS}`)
assert.equal(failed.length, 0)
process.exit(0)

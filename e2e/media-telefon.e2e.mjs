#!/usr/bin/env node
/**
 * Proba E2E „Adaugă de pe telefon” (docs/media-telefon.md). Bază PGlite temporară, Storage imitat în memorie,
 * build de producție (`next start`), Chromium cu două contexte: „calculator” (admin) și „telefon” (mobil, fără cookie-uri).
 *
 * Se rulează dintr-o copie a proiectului FĂRĂ fișiere .env, după `next build`:
 *   OLD_SCHEMA_SQL=<schema de pe main.sql> NEW_SCHEMA_SQL=backups/media-telefon-schema-2026-12-21.sql \
 *   PLAYWRIGHT_MODULE=/cale/playwright/index.mjs SHOTS=/cale/capturi node e2e/media-telefon.e2e.mjs
 */
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import bcrypt from 'bcryptjs'
import sharp from 'sharp'
import { PGlite } from '@electric-sql/pglite'
import { PGLiteSocketServer } from '@electric-sql/pglite-socket'
import { startMockStorage } from './media-telefon/mock-storage.mjs'

const { OLD_SCHEMA_SQL, NEW_SCHEMA_SQL, PLAYWRIGHT_MODULE } = process.env
if (!OLD_SCHEMA_SQL || !NEW_SCHEMA_SQL || !PLAYWRIGHT_MODULE) throw new Error('Lipsesc OLD_SCHEMA_SQL, NEW_SCHEMA_SQL sau PLAYWRIGHT_MODULE.')
if (fs.existsSync('.env') || fs.existsSync('.env.local')) throw new Error('Rulează dintr-o copie fără .env: scriptul nu trebuie să poată ajunge la o bază sau o stocare reală.')
const { chromium } = await import(pathToFileURL(PLAYWRIGHT_MODULE).href)

const DB_PORT = 54331
const WEB_PORT = 3461
const STORAGE_PORT = 54399
const BASE = `http://127.0.0.1:${WEB_PORT}`
const SHOTS = process.env.SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), 'capturi-'))
const DB_URL = `postgresql://postgres:postgres@127.0.0.1:${DB_PORT}/postgres?sslmode=disable&connection_limit=1`
const ADMIN = { email: 'admin@exemplu.md', password: 'parola-de-proba' }
const SERVICE_KEY = 'cheie-service-role-de-proba'
const CRON_SECRET = 'secret-cron-de-proba'

const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? '  ✓' : '  ✗'} ${name}${detail ? ` — ${detail}` : ''}`) }
const step = name => console.log(`\n▸ ${name}`)

// ─── Baza: schema de pe main + SQL-ul nou ──────────────────────────────────

step('Migrare pe o copie a schemei curente')
const pg = new PGlite()
await pg.waitReady
await pg.exec(fs.readFileSync(OLD_SCHEMA_SQL, 'utf8'))
const before = Number((await pg.query(`SELECT count(*)::int n FROM information_schema.tables WHERE table_schema='public'`)).rows[0].n)
await pg.exec(`INSERT INTO "Article"(id, slug, "titleRo", "contentRo") VALUES ('a0','existent','Articol existent','<p>vechi</p>')`)
const newSql = fs.readFileSync(NEW_SCHEMA_SQL, 'utf8')
await pg.exec(newSql)
const statements = newSql.split('\n').filter(l => !l.startsWith('--')).join('\n').split(';').map(s => s.trim()).filter(Boolean)
const allowed = s => /^(BEGIN|COMMIT)$/.test(s) || /^CREATE TABLE "(MediaPairing|MediaInboxItem)"/.test(s)
  || /^CREATE (UNIQUE )?INDEX "[^"]+" ON "(MediaPairing|MediaInboxItem)"/.test(s)
  || /^ALTER TABLE "MediaInboxItem" ADD CONSTRAINT "MediaInboxItem_pairingId_fkey" FOREIGN KEY \("pairingId"\) REFERENCES "MediaPairing"\("id"\)/.test(s)
check('SQL: doar CREATE TABLE, indexuri și cheia spre MediaPairing', statements.every(allowed), `${statements.length} instrucțiuni`)
check('SQL: fără DROP/ALTER pe tabele existente', !/\bDROP\b/i.test(newSql) && !/ALTER TABLE "(?!MediaInboxItem)/.test(newSql))
const after = Number((await pg.query(`SELECT count(*)::int n FROM information_schema.tables WHERE table_schema='public'`)).rows[0].n)
check('SQL: exact 2 tabele noi, datele existente rămân', after === before + 2 && (await pg.query(`SELECT 1 FROM "Article" WHERE id='a0'`)).rows.length === 1)

const hash = await bcrypt.hash(ADMIN.password, 4)
await pg.query(`INSERT INTO "User"(id, email, password, role, name) VALUES ('u1',$1,$2,'admin','Admin')`, [ADMIN.email, hash])

const server = new PGLiteSocketServer({ db: pg, port: DB_PORT, host: '127.0.0.1', maxConnections: 30 })
await server.start()
const storage = await startMockStorage({ port: STORAGE_PORT, key: SERVICE_KEY })

const env = {
  ...process.env, DATABASE_URL: DB_URL, DIRECT_URL: DB_URL, AUTH_SECRET: 'secret-de-proba-e2e', NEXTAUTH_SECRET: 'secret-de-proba-e2e',
  NEXTAUTH_URL: BASE, AUTH_URL: BASE, AUTH_TRUST_HOST: 'true', NODE_ENV: 'production', PORT: String(WEB_PORT), HOSTNAME: '0.0.0.0',
  SUPABASE_URL: storage.url, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY, CRON_SECRET,
  MEDIA_ORIGINALS_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'originale-')), // altfel ar scrie în ~/parohie-originale
}

const diff = await promisify(execFile)('node_modules/.bin/prisma', ['migrate', 'diff', '--from-config-datasource', '--to-schema', 'prisma/schema.prisma', '--script'], { env, encoding: 'utf8' })
const diffSql = diff.stdout.split('\n').filter(l => l.trim() && !l.startsWith('--')).join('\n')
check('prisma migrate diff: baza migrată = schema.prisma (fără drift)', diffSql === '', diffSql.slice(0, 200))

// ─── Fișiere de probă ──────────────────────────────────────────────────────

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'media-telefon-'))
const MARKER = 'MARKER-EXIF-DE-PROBA'
async function jpeg(name, color, { width = 1600, height = 1200, exif = true } = {}) {
  let img = sharp({ create: { width, height, channels: 3, background: color } }).jpeg({ quality: 92 })
  // GPS + un marcaj în EXIF: nu trebuie să ajungă în fișierele salvate.
  if (exif) img = img.withExif({ IFD0: { ImageDescription: MARKER, Make: 'TelefonDeProba' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '47/1 14/1 49/1', GPSLongitudeRef: 'E', GPSLongitude: '28/1 55/1 42/1' } })
  const file = path.join(DIR, name)
  fs.writeFileSync(file, await img.toBuffer())
  return file
}
const photoA = await jpeg('IMG_0001 Părintele.jpg', '#a33')
const photoB = await jpeg('IMG_0002.jpg', '#3a3')
const photoC = await jpeg('IMG_0003.jpg', '#33a')
const photoD = await jpeg('IMG_0004.jpg', '#aa3')
const desktopPhoto = await jpeg('de-pe-calculator.jpg', '#777', { exif: false })
const tinyExif = fs.readFileSync(await jpeg('mic.jpg', '#fff', { width: 16, height: 16 }))
check('fișierele de probă au EXIF cu GPS', (await sharp(photoA).metadata()).exif?.includes(Buffer.from(MARKER)) === true)
// MP4 sintetic (antet ftyp isom + umplutură): suficient pentru verificarea după octeți.
const videoFile = path.join(DIR, 'VID_0001.mp4')
fs.writeFileSync(videoFile, Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.from([0, 0, 2, 0]), Buffer.from('isommp41'), Buffer.alloc(200_000, 7)]))
const exeFile = path.join(DIR, 'poza.jpg')
fs.writeFileSync(exeFile, Buffer.concat([Buffer.from('MZ'), Buffer.from([0x90, 0, 3, 0, 0, 0, 4, 0]), Buffer.alloc(4000, 0)]))

// ─── Serverul ──────────────────────────────────────────────────────────────

const web = spawn('node_modules/.bin/next', ['start', '-p', String(WEB_PORT), '-H', '0.0.0.0'], { env, stdio: ['ignore', 'pipe', 'pipe'] })
const serverLog = []
web.stdout.on('data', d => serverLog.push(String(d)))
web.stderr.on('data', d => serverLog.push(String(d)))
for (let i = 0; i < 120; i++) {
  try { if ((await fetch(`${BASE}/api/health`)).status < 500) break } catch { /* încă pornește */ }
  await new Promise(r => setTimeout(r, 500))
}

let browser
const consoleErrors = []
const statuses = [] // toate răspunsurile /api/media/* și /api/admin/media/* (pentru „fără 500”)
const tokensSeen = new Set()
let ipSeq = 0

async function newContext({ mobile = false } = {}) {
  const context = await browser.newContext(mobile
    ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, extraHTTPHeaders: { 'x-forwarded-for': `203.0.113.${++ipSeq}` } }
    : { viewport: { width: 1360, height: 900 } })
  context.on('response', r => { if (/\/api\/(admin\/)?media\//.test(r.url())) statuses.push({ url: r.url(), status: r.status() }) })
  context.on('requestfailed', r => r.failure()?.errorText !== 'net::ERR_ABORTED' && consoleErrors.push(`requestfailed ${r.method()} ${r.url().replace(/\/m\/[^/]+|pairing\/[^/]+/, '…')}: ${r.failure()?.errorText}`))
  return context
}
async function newPage(context) {
  const page = await context.newPage()
  page.on('console', m => { if (m.type() === 'error') consoleErrors.push(`${page.url()}: ${m.text()}`) })
  page.on('pageerror', e => consoleErrors.push(`${page.url()}: ${e.message}`))
  return page
}
const go = async (page, url) => {
  await page.goto(url, { waitUntil: 'load' })
  await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {})
}
async function login(page) {
  await go(page, `${BASE}/admin/login`)
  await page.locator('input[type="email"]').fill(ADMIN.email)
  await page.locator('input[type="password"]').fill(ADMIN.password)
  await page.getByRole('button', { name: 'Intră în cont' }).click()
  await page.waitForURL(u => !u.pathname.includes('/login'), { timeout: 20000 })
}
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: false }).catch(() => {})
const picker = (page, label) => page.locator(`[data-media-picker="${label}"]`).first()
const panel = page => page.getByTestId('media-panel')
const q = async (sql, ...p) => (await pg.query(sql, p)).rows
const STORAGE_PUBLIC = `${storage.url}/storage/v1/object/public/images/`

/** Deschide „📱 De pe telefon” în pickerul dat și întoarce URL-ul pentru telefon. */
async function openPhonePanel(page, label) {
  await picker(page, label).getByRole('button', { name: '📱 De pe telefon' }).click()
  const input = panel(page).getByTestId('pairing-url')
  await input.waitFor({ timeout: 15000 })
  const url = await input.inputValue()
  tokensSeen.add(url.split('/m/')[1])
  return url
}

/** „Telefonul”: deschide linkul și trimite fișierele; întoarce pagina. */
async function phoneSends(url, files, { context } = {}) {
  const ctx = context ?? await newContext({ mobile: true })
  const phone = await newPage(ctx)
  await go(phone, url)
  await phone.getByTestId('phone-gallery-input').setInputFiles(files)
  await waitDone(phone)
  return phone
}

/** Așteaptă „Gata” pe telefon; la eșec arată starea fiecărui fișier. */
async function waitDone(phone, text = 'Gata — vezi pe calculator ✓') {
  try {
    await phone.getByText(text).waitFor({ timeout: 30000 })
  } catch (err) {
    console.log('    telefon:', JSON.stringify(await phone.locator('li, [role="alert"]').allInnerTexts()))
    throw err
  }
}

const waitItems = (page, n) => page.waitForFunction(k => document.querySelectorAll('[data-testid="media-panel"] [data-testid="inbox-item"][data-status="pending"]').length >= k, n, { timeout: 15000 })

try {
  browser = await chromium.launch()
  const desk = await newContext()
  const admin = await newPage(desk)
  await login(admin)

  // ─── 1. Regresie: încărcare de pe calculator ─────────────────────────────
  step('Regresie: încărcarea de pe calculator, prin componenta comună')
  await go(admin, `${BASE}/admin/stiri/nou`)
  await picker(admin, 'Folosește ca copertă').getByTestId('media-picker-file').setInputFiles(desktopPhoto)
  const coverInput = admin.locator('input[placeholder="https://..."]').first()
  await admin.waitForFunction(() => document.querySelector('input[placeholder="https://..."]')?.value.includes('/admin/'), null, { timeout: 20000 })
  check('copertă de pe calculator: adresa din Storage în câmp', (await coverInput.inputValue()).startsWith(`${STORAGE_PUBLIC}admin/`))
  await picker(admin, 'Adaugă în galerie').getByTestId('media-picker-file').setInputFiles([photoB, photoC])
  await admin.waitForFunction(() => document.querySelectorAll('.mg-item').length === 2, null, { timeout: 30000 })
  check('galerie de pe calculator (2 poze, cu miniaturi): în așteptare', [...storage.objects.keys()].filter(k => k.startsWith('images/thumbnails/')).length === 3) // a treia: a copertei (acum miniatura o face serverul)

  // ─── 2. Copertă de pe telefon (articol nou) ──────────────────────────────
  step('Articol nou: copertă de pe telefon (poză + video)')
  const url1 = await openPhonePanel(admin, 'Folosește ca copertă')
  check('URL de împerechere: /m/<token de 43 caractere>', /\/m\/[A-Za-z0-9_-]{43}$/.test(url1), url1.replace(/\/m\/.*/, '/m/…'))
  check('codul QR e desenat (SVG, în browser)', await panel(admin).locator('.mp-qr svg').count() === 1)
  check('cronometru de expirare afișat', /^\d+:\d\d$/.test(await panel(admin).getByTestId('pairing-timer').innerText()))
  const pair1 = (await q(`SELECT "tokenHash", "expiresAt", "createdAt" FROM "MediaPairing" ORDER BY "createdAt" DESC LIMIT 1`))[0]
  const token1 = url1.split('/m/')[1]
  check('în bază: doar hash-ul tokenului', pair1.tokenHash.length === 64 && pair1.tokenHash !== token1 && !(await q(`SELECT 1 FROM "MediaPairing" WHERE "tokenHash" = $1`, token1)).length)
  const ttlMin = (new Date(pair1.expiresAt) - new Date(pair1.createdAt)) / 60000
  check('TTL 30 min', Math.round(ttlMin) === 30, `${ttlMin.toFixed(1)} min`)

  const phoneCtx = await newContext({ mobile: true })
  const phone = await newPage(phoneCtx)
  const res1 = await phone.goto(url1)
  check('/m: noindex în antet și în meta', (res1.headers()['x-robots-tag'] ?? '').includes('noindex') && await phone.locator('meta[name="robots"][content*="noindex"]').count() >= 1)
  check('/m: Referrer-Policy no-referrer', res1.headers()['referrer-policy'] === 'no-referrer')
  const html1 = await res1.text()
  check('/m: fără header/footer/linkuri, fără JSON-LD', await phone.locator('a').count() === 0 && !html1.includes('application/ld+json') && !/\/admin|Parohia|biserica/i.test(html1))
  check('/m: două butoane mari', await phone.getByRole('button', { name: '📷 Fă o poză / filmează' }).isVisible() && await phone.getByRole('button', { name: '🖼️ Alege din galerie' }).isVisible())
  await shot(phone, '01-telefon-gol')
  await phone.getByTestId('phone-gallery-input').setInputFiles([photoA, videoFile])
  await waitDone(phone)
  await shot(phone, '02-telefon-gata')
  check('telefon: 2 fișiere „Trimis ✓”', await phone.locator('li[data-status="done"]').count() === 2)

  await waitItems(admin, 2)
  await shot(admin, '03-calculator-miniaturi')
  check('calculator: miniaturile apar live (polling)', await panel(admin).locator('[data-testid="inbox-item"][data-kind="image"] img').count() === 1)
  check('calculator: video-ul nu poate fi copertă (mesaj clar)', await panel(admin).getByText('Video-ul se poate insera doar în text').count() === 1)
  await panel(admin).locator('[data-testid="inbox-item"][data-kind="image"]').getByRole('button', { name: 'Folosește ca copertă' }).click()
  await panel(admin).waitFor({ state: 'detached', timeout: 15000 })
  const cover = await coverInput.inputValue()
  check('copertă de pe telefon: mutată în biblioteca normală (admin/…-telefon-…)', new RegExp(`^${STORAGE_PUBLIC}admin/\\d+-telefon-[0-9a-f]{12}\\.webp$`).test(cover), cover.replace(storage.url, ''))
  const storedCover = storage.objects.get(cover.replace(`${storage.url}/storage/v1/object/public/`, ''))
  const coverMeta = await sharp(storedCover.body).metadata()
  check('poza salvată: fără EXIF/GPS, redimensionată, WebP', !coverMeta.exif && !storedCover.body.includes(Buffer.from(MARKER)) && coverMeta.format === 'webp' && Math.max(coverMeta.width, coverMeta.height) <= 2000)
  // Upload-ul obișnuit de pe calculator păstrează numele în cale (comportament existent); cel de pe telefon, nu.
  const phoneKeys = [...storage.objects.keys()].filter(k => k.startsWith('images/inbox/') || k.includes('-telefon-'))
  check('numele original nu apare în căile fișierelor de pe telefon', phoneKeys.length > 0 && !phoneKeys.some(k => /IMG_|Părintele|VID_/.test(k)), `${phoneKeys.length} fișiere`)
  check('inbox: elementul folosit are status „used”', (await q(`SELECT status FROM "MediaInboxItem" WHERE mime LIKE 'image/%' ORDER BY "createdAt" LIMIT 1`))[0].status === 'used')

  // ─── 3. Galerie de pe telefon (articol nou, mod „în așteptare”) ──────────
  step('Articol nou: galerie de pe telefon')
  const url2 = await openPhonePanel(admin, 'Adaugă în galerie')
  await phoneSends(url2, [photoB, photoC], { context: phoneCtx })
  await waitItems(admin, 2)
  await panel(admin).getByRole('button', { name: /Adaugă în galerie — toate \(2\)/ }).click()
  await admin.waitForFunction(() => document.querySelectorAll('.mg-item').length === 4, null, { timeout: 15000 })
  check('galerie: 2 poze de pe telefon adăugate (4 în total)', await admin.locator('.mg-item').count() === 4)
  await panel(admin).getByRole('button', { name: 'Închide' }).click()

  // ─── 4. Inline în editor: poză și video ──────────────────────────────────
  step('Articol nou: poză și video inline în editor')
  await admin.locator('.ProseMirror').click()
  await admin.keyboard.type('Text de probă.')
  await admin.getByRole('button', { name: '🖼️ Poză / video' }).click()
  const url3 = await openPhonePanel(admin, 'Inserează')
  await phoneSends(url3, [photoD, videoFile], { context: phoneCtx })
  await waitItems(admin, 2)
  await panel(admin).getByRole('button', { name: /Inserează — toate \(2\)/ }).click()
  await admin.waitForFunction(() => document.querySelector('.ProseMirror img') && document.querySelector('.ProseMirror video'), null, { timeout: 15000 })
  const editorHtml = await admin.locator('.ProseMirror').innerHTML()
  check('editor: <img> din biblioteca normală', new RegExp(`<img[^>]+src="${STORAGE_PUBLIC}admin/`).test(editorHtml))
  check('editor: <video controls> din video/', new RegExp(`<video[^>]+src="${STORAGE_PUBLIC}video/\\d+-telefon-[0-9a-f]{12}\\.mp4"`).test(editorHtml) && /<video[^>]+controls/.test(editorHtml))
  await panel(admin).getByRole('button', { name: 'Închide' }).click()
  await admin.locator('input[placeholder="Titlul articolului"]').fill('Articol cu media de pe telefon')
  await admin.getByRole('button', { name: 'Salvează articolul' }).click()
  await admin.waitForURL(/\/admin\/stiri\/(?!nou$)[^/]+$/, { timeout: 20000 })
  const articleId = admin.url().split('/').pop()
  const art = (await q(`SELECT "imageUrl", "contentRo" FROM "Article" WHERE id = $1`, articleId))[0]
  check('articol salvat: coperta de pe telefon', art?.imageUrl === cover)
  check('articol salvat: <img> și <video> în conținut', /<img[^>]+\/admin\//.test(art?.contentRo ?? '') && /<video[^>]+\/video\//.test(art?.contentRo ?? ''))
  const media = await q(`SELECT url FROM "MediaItem" WHERE "entityType"='article' AND "entityId"=$1`, articleId)
  check('articol salvat: galerie 4 poze (2 calculator + 2 telefon)', media.length === 4 && media.filter(m => m.url.includes('-telefon-')).length === 2)
  await shot(admin, '04-articol-editare')

  // ─── 5. Știre existentă (editare): galerie salvată imediat ───────────────
  step('Știre existentă: galerie de pe telefon (atașare imediată)')
  const url4 = await openPhonePanel(admin, 'Adaugă în galerie')
  await phoneSends(url4, [photoA], { context: phoneCtx })
  await waitItems(admin, 1)
  await panel(admin).getByRole('button', { name: 'Adaugă în galerie' }).first().click()
  await admin.waitForFunction(() => document.querySelectorAll('.mg-item').length === 5, null, { timeout: 15000 })
  check('știre: poza de pe telefon legată imediat (MediaItem = 5)', (await q(`SELECT count(*)::int n FROM "MediaItem" WHERE "entityId"=$1`, articleId))[0].n === 5)
  await panel(admin).getByRole('button', { name: 'Închide' }).click()

  // ─── 6. Rugăciune (carte de tip „Rugăciune”) ─────────────────────────────
  step('Rugăciune nouă (Bibliotecă, tipul „Rugăciune”): copertă de pe telefon')
  await go(admin, `${BASE}/admin/carti`)
  await admin.getByRole('button', { name: '+ Carte nouă' }).click()
  await admin.locator('input[placeholder="Titlul cărții"]').fill('Rugăciune de probă')
  await admin.locator('select:has(option[value="RUGACIUNE"])').selectOption('RUGACIUNE')
  const url5 = await openPhonePanel(admin, 'Folosește ca copertă')
  await phoneSends(url5, [photoB], { context: phoneCtx })
  await waitItems(admin, 1)
  await panel(admin).getByRole('button', { name: 'Folosește ca copertă' }).click()
  await panel(admin).waitFor({ state: 'detached', timeout: 15000 })
  await admin.getByRole('button', { name: 'Salvează', exact: true }).click()
  await admin.waitForTimeout(1500)
  const prayer = (await q(`SELECT type, "imageUrl" FROM "LibraryBook" WHERE "titleRo"='Rugăciune de probă'`))[0]
  check('rugăciune salvată cu coperta de pe telefon', prayer?.type === 'RUGACIUNE' && /-telefon-/.test(prayer?.imageUrl ?? ''))

  // ─── 7. Mesajul Părintelui: fotografia ───────────────────────────────────
  step('Mesajul Părintelui: fotografia de pe telefon')
  await go(admin, `${BASE}/admin/mesaj-parinte`)
  const url6 = await openPhonePanel(admin, 'Folosește ca fotografie')
  await phoneSends(url6, [photoC], { context: phoneCtx })
  await waitItems(admin, 1)
  await panel(admin).getByRole('button', { name: 'Folosește ca fotografie' }).click()
  await panel(admin).waitFor({ state: 'detached', timeout: 15000 })
  await admin.locator('.ProseMirror').click()
  await admin.keyboard.type('Mesaj de probă.')
  await admin.getByRole('button', { name: /💾 Salvează/ }).first().click()
  await admin.getByText('Date salvate cu succes ✓').waitFor({ timeout: 15000 })
  const msg = (await q(`SELECT "photoUrl" FROM "PriestMessage" LIMIT 1`))[0]
  check('mesajul Părintelui salvat cu fotografia de pe telefon', /-telefon-/.test(msg?.photoUrl ?? ''))

  // ─── 8. /admin/telefon (admin logat pe telefon) → „Din bibliotecă” ────────
  step('Fallback: /admin/telefon pe telefon, apoi „Din bibliotecă” pe calculator')
  const mobAdminCtx = await newContext({ mobile: true })
  const mobAdmin = await newPage(mobAdminCtx)
  await login(mobAdmin)
  await go(mobAdmin, `${BASE}/admin/telefon`)
  await mobAdmin.getByTestId('phone-gallery-input').setInputFiles([photoD])
  await waitDone(mobAdmin, /Gata ✓/)
  await shot(mobAdmin, '05-admin-telefon')
  check('/admin/telefon: fișier în inbox fără sesiune', (await q(`SELECT count(*)::int n FROM "MediaInboxItem" WHERE "pairingId" IS NULL AND status='pending'`))[0].n === 1)
  await go(admin, `${BASE}/admin/sfinti`)
  await admin.getByRole('button', { name: '+ Sfânt nou' }).click()
  const iconPicker = picker(admin, 'Folosește ca icoană')
  await iconPicker.waitFor({ timeout: 10000 })
  await iconPicker.getByRole('button', { name: '🗂 Din bibliotecă' }).click()
  await panel(admin).locator('[data-testid="inbox-item"][data-status="pending"]').first().waitFor({ timeout: 10000 })
  check('„Din bibliotecă” → „Încărcate de pe telefon”: fișierul de pe /admin/telefon e vizibil', await panel(admin).getByText('Încărcate de pe telefon').count() === 1)
  await panel(admin).getByRole('button', { name: 'Folosește ca icoană' }).first().click()
  await panel(admin).waitFor({ state: 'detached', timeout: 15000 })
  check('sfânt: icoana din bibliotecă în câmp (versiune fără semn)', /\/images\/admin\//.test(await admin.locator('input[placeholder="https://..."]').last().inputValue()))
  await mobAdminCtx.close()

  // ─── 9. Expirare / revocare în interfață ─────────────────────────────────
  step('Expirare și revocare, cu fișierele deja primite păstrate')
  await go(admin, `${BASE}/admin/stiri/nou`)
  const url7 = await openPhonePanel(admin, 'Folosește ca copertă')
  const phone7 = await phoneSends(url7, [photoA], { context: phoneCtx })
  await waitItems(admin, 1)
  await pg.query(`UPDATE "MediaPairing" SET "expiresAt" = (now() AT TIME ZONE 'UTC') - interval '1 minute' WHERE "tokenHash" = (SELECT "tokenHash" FROM "MediaPairing" ORDER BY "createdAt" DESC LIMIT 1)`)
  await panel(admin).getByText('Codul a expirat. Fișierele primite deja rămân mai jos.').waitFor({ timeout: 10000 })
  check('calculator: mesaj de expirare + element păstrat', await panel(admin).locator('[data-testid="inbox-item"]').count() === 1 && await panel(admin).getByRole('button', { name: 'Generează cod nou' }).count() === 1)
  await phone7.getByTestId('phone-gallery-input').setInputFiles([photoB])
  await phone7.getByText('Codul a expirat', { exact: false }).first().waitFor({ timeout: 15000 })
  check('telefon: mesaj clar la cod expirat', await phone7.getByRole('alert').count() >= 1)
  await shot(phone7, '06-telefon-expirat')
  await panel(admin).getByRole('button', { name: 'Generează cod nou' }).click()
  const url8 = await panel(admin).getByTestId('pairing-url').inputValue()
  tokensSeen.add(url8.split('/m/')[1])
  check('cod nou: alt token, elementul vechi rămâne în listă', url8 !== url7 && await panel(admin).locator('[data-testid="inbox-item"]').count() === 1)
  await panel(admin).getByRole('button', { name: 'Revocă codul' }).click()
  await panel(admin).getByText(/revocat/).waitFor()
  const revokedRes = await fetch(`${BASE}/api/media/pairing/${url8.split('/m/')[1]}/upload`, { method: 'POST', body: (() => { const f = new FormData(); f.append('file', new Blob([tinyExif], { type: 'image/jpeg' }), 'a.jpg'); return f })(), headers: { 'x-forwarded-for': '198.51.100.1' } })
  check('token revocat → 410', revokedRes.status === 410)
  const phonePage8 = await newPage(phoneCtx)
  await go(phonePage8, url8)
  check('/m cu token revocat: mesaj prietenos', await phonePage8.getByText('Codul a fost anulat.').count() === 1)
  await go(phonePage8, `${BASE}/m/${'x'.repeat(43)}`)
  check('/m cu token inventat: mesaj prietenos + instrucțiune', await phonePage8.getByText('Codul nu este valid.').count() === 1 && await phonePage8.getByText(/scanează codul QR nou/).count() === 1)
  await shot(phonePage8, '07-telefon-invalid')

  // ─── 10. Teste negative pe API (fără 500) ────────────────────────────────
  step('Negative pe API')
  let ipN = 0
  const send = (token, bytes, name = 'poza.jpg', ip) => {
    const f = new FormData()
    f.append('file', new Blob([bytes], { type: 'image/jpeg' }), name)
    return fetch(`${BASE}/api/media/pairing/${token}/upload`, { method: 'POST', body: f, headers: { 'x-forwarded-for': ip ?? `198.51.100.${10 + (++ipN % 200)}` } })
  }
  const adminCookie = (await desk.cookies()).map(c => `${c.name}=${c.value}`).join('; ')
  const newToken = async () => {
    const r = await fetch(`${BASE}/api/admin/media/pairing`, { method: 'POST', headers: { cookie: adminCookie } })
    const b = await r.json()
    const t = b.url.split('/m/')[1]
    tokensSeen.add(t)
    return { token: t, id: b.id }
  }
  const neg = []
  const record = (name, res, expected) => { neg.push(res.status); check(`${name} → ${expected}`, res.status === expected, `primit ${res.status}`) }

  record('token inventat', await send('A'.repeat(43), tinyExif), 404)
  record('token cu formă greșită', await send('abc', tinyExif), 404)
  const exp = await newToken()
  await pg.query(`UPDATE "MediaPairing" SET "expiresAt" = (now() AT TIME ZONE 'UTC') - interval '1 second' WHERE id = $1`, [exp.id])
  record('token expirat', await send(exp.token, tinyExif), 410)
  const noTok = await fetch(`${BASE}/api/media/pairing//upload`, { method: 'POST', body: new FormData() })
  if (noTok.status === 500) console.log('    //upload:', (await noTok.text()).slice(0, 300), serverLog.slice(-5).join('').slice(-800))
  record('upload fără token (cale goală)', noTok, 404)
  const f2 = new FormData(); f2.append('file', new Blob([tinyExif], { type: 'image/jpeg' }), 'a.jpg')
  record('upload fără token (/api/media/pairing/upload)', await fetch(`${BASE}/api/media/pairing/upload`, { method: 'POST', body: f2 }), 404)
  record('upload /admin/telefon fără login', await fetch(`${BASE}/api/admin/media/phone/upload`, { method: 'POST', body: new FormData() }), 401)
  record('creare sesiune fără login', await fetch(`${BASE}/api/admin/media/pairing`, { method: 'POST' }), 401)
  record('listare inbox fără login', await fetch(`${BASE}/api/admin/media/inbox`), 401)
  const live = await newToken()
  record('.exe redenumit .jpg', await send(live.token, fs.readFileSync(exeFile), 'poza.jpg'), 415)
  const huge = Buffer.alloc(26 * 1024 * 1024, 1); huge.set([0xff, 0xd8, 0xff, 0xe0])
  record('poză peste 25 MB', await send(live.token, huge, 'mare.jpg'), 413)
  const bigVideo = await fetch(`${BASE}/api/media/pairing/${live.token}/video`, { method: 'POST', body: JSON.stringify({ action: 'start', size: 300 * 1024 * 1024, type: 'video/mp4' }), headers: { 'x-forwarded-for': '198.51.100.250' } })
  record('video peste limită (300 MB, Free = 50 MB)', bigVideo, 413)
  check('video peste limită: mesaj cu limita reală', /50 MB/.test((await bigVideo.json()).error))
  // Video „mincinos”: URL semnat cerut ca mp4, dar fișierul trimis e un .exe → refuzat la verificare, șters din Storage.
  const sv = await (await fetch(`${BASE}/api/media/pairing/${live.token}/video`, { method: 'POST', body: JSON.stringify({ action: 'start', size: 4010, type: 'video/mp4', name: 'v.mp4' }), headers: { 'x-forwarded-for': '198.51.100.251' } })).json()
  await fetch(sv.signedUrl, { method: 'PUT', body: fs.readFileSync(exeFile), headers: { 'content-type': 'video/mp4', 'x-upsert': 'false' } })
  const fake = await fetch(`${BASE}/api/media/pairing/${live.token}/video`, { method: 'POST', body: JSON.stringify({ action: 'complete', itemId: sv.itemId }), headers: { 'x-forwarded-for': '198.51.100.251' } })
  record('video cu conținut .exe (verificat după octeți)', fake, 415)
  check('video respins: șters din Storage', ![...storage.objects.keys()].some(k => k.endsWith(new URL(sv.signedUrl).pathname.split('/').pop())))

  // 30 de fișiere acceptate, al 31-lea refuzat (slotul .exe/video respins s-a eliberat)
  let okCount = 0
  for (let i = 0; i < 30; i++) if ((await send(live.token, tinyExif, `f${i}.jpg`)).status === 201) okCount++
  check('30 de fișiere acceptate într-o sesiune', okCount === 30, `${okCount}`)
  record('al 31-lea fișier', await send(live.token, tinyExif, 'f31.jpg'), 429)
  const tiny = [...storage.objects.entries()].filter(([k]) => k.startsWith('images/inbox/') && !k.includes('-thumb') && /\.(webp|jpg|png)$/.test(k))
  const metas = await Promise.all(tiny.map(([, o]) => sharp(o.body).metadata()))
  check('poze trimise direct pe API (cu EXIF/GPS): salvate fără EXIF', metas.length > 0 && metas.every(m => !m.exif) && tiny.every(([, o]) => !o.body.includes(Buffer.from(MARKER))), `${metas.length} fișiere`)

  // Rate limit pe IP
  const rl = await newToken()
  let last = 0
  for (let i = 0; i < 62; i++) last = (await send(rl.token, Buffer.from('x'), 'x.jpg', '192.0.2.99')).status
  record('rate limit pe IP (62 de cereri/minut)', { status: last }, 429)
  check('niciun răspuns 500 la API-urile media', !neg.includes(500) && !statuses.some(s => s.status >= 500), statuses.filter(s => s.status >= 500).map(s => s.status).join(','))

  // ─── 11. Curățarea (cron) ────────────────────────────────────────────────
  step('Curățare (cron)')
  record('curățare fără secret', await fetch(`${BASE}/api/cron/media-cleanup`), 401)
  record('curățare cu secret greșit', await fetch(`${BASE}/api/cron/media-cleanup`, { headers: { authorization: 'Bearer gresit' } }), 401)
  const old = (await q(`SELECT id, "storagePath" FROM "MediaInboxItem" WHERE status='pending' AND "pairingId" IS NOT NULL LIMIT 3`))
  await pg.query(`UPDATE "MediaInboxItem" SET "createdAt" = (now() AT TIME ZONE 'UTC') - interval '25 hours' WHERE id = ANY($1)`, [old.map(o => o.id)])
  const usedBefore = (await q(`SELECT count(*)::int n FROM "MediaInboxItem" WHERE status='used'`))[0].n
  const cl = await fetch(`${BASE}/api/cron/media-cleanup`, { headers: { authorization: `Bearer ${CRON_SECRET}` } })
  const clBody = await cl.json()
  check('curățare: 200, elementele de peste 24 h expirate', cl.status === 200 && clBody.itemsExpired === 3, JSON.stringify(clBody))
  check('curățare: fișierele lor șterse din Storage', old.every(o => !storage.objects.has(`images/${o.storagePath}`)))
  check('curățare: fișierele folosite (în conținut) neatinse', (await q(`SELECT count(*)::int n FROM "MediaInboxItem" WHERE status='used'`))[0].n === usedBefore && storage.objects.has(cover.replace(`${storage.url}/storage/v1/object/public/`, '')))

  // ─── 12. Securitate: loguri, cheia de serviciu, /m ───────────────────────
  step('Securitate')
  const logText = serverLog.join('')
  check(`tokenul brut nu apare în logurile serverului (${tokensSeen.size} tokenuri)`, [...tokensSeen].every(t => t && !logText.includes(t)))
  check('cheia de serviciu nu pleacă din browser (cererile din browser spre Storage n-au cheia)', storage.log.filter(l => l.origin).every(l => !l.withKey))
  check('din browser spre Storage: doar PUT pe URL semnat și GET public', storage.log.filter(l => l.origin).every(l => (l.method === 'PUT' && l.path.includes('/upload/sign/')) || (l.method === 'GET' && l.path.includes('/object/public/')) || l.method === 'OPTIONS'))
  const robots = await (await fetch(`${BASE}/robots.txt`)).text()
  check('robots.txt: Disallow /m/', /Disallow: \/m\//.test(robots))
  const home = await (await fetch(`${BASE}/`)).text()
  check('pagina principală are încă header-ul public (layout normal)', home.includes('application/ld+json'))
  const spoof = await (await fetch(`${BASE}/`, { headers: { 'x-pm-bare': '1' } })).text()
  check('antetul intern x-pm-bare nu poate fi trimis din afară', spoof.includes('application/ld+json'))

  const relevantErrors = consoleErrors.filter(e => !/favicon|status of 4(0[0-9]|1[0-9]|29)|Failed to load resource/.test(e))
  check('fără erori în consolă (în afara răspunsurilor 4xx așteptate)', relevantErrors.length === 0, relevantErrors.slice(0, 5).join(' | '))
} catch (err) {
  check(`oprit: ${err.message.split('\n')[0]}`, false)
  console.log(err.stack?.split('\n').slice(0, 6).join('\n'))
  for (const [i, ctx] of browser?.contexts().entries() ?? []) for (const [j, pg2] of ctx.pages().entries()) await pg2.screenshot({ path: path.join(SHOTS, `eroare-${i}-${j}.png`) }).catch(() => {})
  console.log('storage:', JSON.stringify(storage.log.slice(-8)))
  console.log('api:', JSON.stringify(statuses.filter(x => !x.url.includes('/items')).slice(-8)))
  console.log('consolă:', consoleErrors.slice(-6).join(' | '))
  console.log('inbox:', JSON.stringify((await pg.query(`SELECT mime, status, size FROM "MediaInboxItem" ORDER BY "createdAt"`)).rows))
  console.log(serverLog.slice(-20).join('').slice(-2500))
} finally {
  await browser?.close()
  web.kill()
  await storage.close()
  await server.stop()
  await pg.close()
}

const failed = results.filter(r => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} verificări trecute. Capturi: ${SHOTS}`)
assert.equal(failed.length, 0)
process.exit(0)

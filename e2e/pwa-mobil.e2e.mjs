#!/usr/bin/env node
/**
 * Proba E2E „Postează de pe telefon” (docs/pwa-mobil.md). Bază PGlite temporară (schema de pe main + SQL-ul nou),
 * Storage imitat, build de producție (`next start`), Chromium pe viewport de iPhone cu autentificator WebAuthn virtual.
 *
 * Se rulează dintr-o copie a proiectului FĂRĂ fișiere .env, după `next build`:
 *   OLD_SCHEMA_SQL=<schema de pe main.sql> NEW_SCHEMA_SQL=backups/pwa-mobil-schema-2026-12-23.sql \
 *   PLAYWRIGHT_MODULE=/cale/playwright/index.mjs SHOTS=/cale/capturi node e2e/pwa-mobil.e2e.mjs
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
if (fs.existsSync('.env') || fs.existsSync('.env.local')) throw new Error('Rulează dintr-o copie fără .env: scriptul nu trebuie să poată ajunge la o bază reală.')
const { chromium } = await import(pathToFileURL(PLAYWRIGHT_MODULE).href)

const DB_PORT = 54333
const WEB_PORT = 3463
const STORAGE_PORT = 54399
const BASE = `http://localhost:${WEB_PORT}`
const API = `http://127.0.0.1:${WEB_PORT}`
const SHOTS = process.env.SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), 'capturi-'))
const DB_URL = `postgresql://postgres:postgres@127.0.0.1:${DB_PORT}/postgres?sslmode=disable&connection_limit=1`
const ADMIN = { email: 'admin@exemplu.md', password: 'parola-de-proba' }
const SERVICE_KEY = 'cheie-service-role-de-proba'
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'

const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? '  ✓' : '  ✗'} ${name}${detail ? ` — ${detail}` : ''}`) }
const step = name => console.log(`\n▸ ${name}`)
const sleep = ms => new Promise(r => setTimeout(r, ms))

// ─── Baza: schema de pe main + SQL-ul nou ──────────────────────────────────

step('Migrare pe o copie a schemei curente')
const pg = new PGlite()
await pg.waitReady
await pg.exec(fs.readFileSync(OLD_SCHEMA_SQL, 'utf8'))
const hash = await bcrypt.hash(ADMIN.password, 4)
await pg.query(`INSERT INTO "User"(id, email, password, role, name) VALUES ('u1',$1,$2,'admin','Admin')`, [ADMIN.email, hash])
await pg.exec(`INSERT INTO "Article"(id, slug, "titleRo", "contentRo", published, "publishedAt") VALUES ('a0','existent','Articol existent','<p>vechi <a href="https://exemplu.md">link</a></p>', true, now() - interval '2 days')`)
await pg.exec(`INSERT INTO "MediaItem"(id, url, "entityType", "entityId", "order") VALUES ('mi0','https://x/y.jpg','article','a0',0)`)
const before = Number((await pg.query(`SELECT count(*)::int n FROM information_schema.tables WHERE table_schema='public'`)).rows[0].n)
const newSql = fs.readFileSync(NEW_SCHEMA_SQL, 'utf8')
await pg.exec(newSql)
const statements = newSql.split('\n').filter(l => !l.startsWith('--')).join('\n').split(';').map(s => s.trim()).filter(Boolean)
const allowed = s => /^(BEGIN|COMMIT)$/.test(s) || /^CREATE TABLE "MobileDraft"/.test(s)
  || /^CREATE (UNIQUE )?INDEX "[^"]+" ON "MobileDraft"/.test(s)
  || /^ALTER TABLE "MediaItem" ADD COLUMN\s+"height" INTEGER,\s*ADD COLUMN\s+"width" INTEGER$/.test(s)
check('SQL: doar tabelul MobileDraft, indexurile lui și 2 coloane opționale în MediaItem', statements.every(allowed), `${statements.length} instrucțiuni`)
check('SQL: fără DROP / UPDATE / DELETE', !/\b(DROP|UPDATE|DELETE)\b/i.test(newSql))
const after = Number((await pg.query(`SELECT count(*)::int n FROM information_schema.tables WHERE table_schema='public'`)).rows[0].n)
check('SQL: un tabel nou, datele existente rămân', after === before + 1
  && (await pg.query(`SELECT width FROM "MediaItem" WHERE id='mi0'`)).rows[0].width === null
  && (await pg.query(`SELECT 1 FROM "Article" WHERE id='a0'`)).rows.length === 1)
// Storage-ul real ține obiectele în storage.objects (aceeași bază): 880 MB ocupați din 1 GB → avertisment
await pg.exec(`CREATE SCHEMA storage; CREATE TABLE storage.objects(bucket_id text, name text, metadata jsonb);
  INSERT INTO storage.objects VALUES ('images','vechi/a.jpg','{"size": 922746880}')`)

const server = new PGLiteSocketServer({ db: pg, port: DB_PORT, host: '127.0.0.1', maxConnections: 30 })
await server.start()
const storage = await startMockStorage({ port: STORAGE_PORT, key: SERVICE_KEY })

const env = {
  ...process.env, DATABASE_URL: DB_URL, DIRECT_URL: DB_URL, AUTH_SECRET: 'secret-de-proba-e2e', NEXTAUTH_SECRET: 'secret-de-proba-e2e',
  NEXTAUTH_URL: BASE, AUTH_URL: BASE, AUTH_TRUST_HOST: 'true', NODE_ENV: 'production', PORT: String(WEB_PORT), HOSTNAME: '0.0.0.0',
  SUPABASE_URL: storage.url, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY, CRON_SECRET: 'secret-cron',
  MEDIA_ORIGINALS_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'originale-')), // altfel ar scrie în ~/parohie-originale
  WEBAUTHN_ORIGIN: BASE, WEBAUTHN_RP_ID: 'localhost',
}
const diff = await promisify(execFile)('node_modules/.bin/prisma', ['migrate', 'diff', '--from-config-datasource', '--to-schema', 'prisma/schema.prisma', '--script'], { env, encoding: 'utf8' })
const diffSql = diff.stdout.split('\n').filter(l => l.trim() && !l.startsWith('--')).join('\n')
check('prisma migrate diff: baza migrată = schema.prisma (fără drift)', diffSql === '', diffSql.slice(0, 200))

const NODE_OPTIONS = `${process.env.NODE_OPTIONS ?? ''} --require ${path.resolve('e2e/pwa-mobil/pg-single-connection.cjs')}`.trim()
const web = spawn('node_modules/.bin/next', ['start', '-p', String(WEB_PORT), '-H', '0.0.0.0'], { env: { ...env, NODE_OPTIONS }, stdio: ['ignore', 'pipe', 'pipe'] })
const serverLog = []
web.stdout.on('data', d => serverLog.push(String(d)))
web.stderr.on('data', d => serverLog.push(String(d)))
for (let i = 0; i < 120; i++) {
  try { if ((await fetch(`${API}/api/health`)).status < 500) break } catch { /* încă pornește */ }
  await sleep(500)
}

// ─── Poze de probă: 60 de JPEG cu orientări 1/3/6/8 și date amestecate ─────

const FIX = fs.mkdtempSync(path.join(os.tmpdir(), 'poze-'))
const ORIENTS = [1, 3, 6, 8]
const photos = []
for (let i = 0; i < 60; i++) {
  const orientation = ORIENTS[i % 4]
  // dată „amestecată”: ordinea selecției nu e ordinea cronologică
  const minute = (i * 37) % 60
  const hour = 8 + ((i * 7) % 10)
  const date = `2026:12:${String(20 + (i % 3)).padStart(2, '0')} ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}`
  const buf = await sharp({ create: { width: 360, height: 240, channels: 3, background: { r: (i * 41) % 255, g: (i * 83) % 255, b: (i * 131) % 255 } } })
    .composite([{ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="360" height="240"><rect x="0" y="0" width="120" height="40" fill="#fff"/><text x="8" y="30" font-size="26">${i}</text></svg>`) }])
    .jpeg({ quality: 80 }).withMetadata({ orientation }).withExifMerge({ IFD2: { DateTimeOriginal: date } }).toBuffer()
  const name = `IMG_${String(1000 + i)}.jpg`
  fs.writeFileSync(path.join(FIX, name), buf)
  photos.push({ name, orientation, date, file: path.join(FIX, name) })
}
const expectedOrder = [...photos].sort((a, b) => a.date.localeCompare(b.date) || 0).map(p => p.name)
const portrait = new Map(photos.map(p => [p.name, p.orientation === 6 || p.orientation === 8]))
const junk = path.join(FIX, 'rau.jpg')
fs.writeFileSync(junk, Buffer.from('MZ nu e o poză, doar text cu extensia .jpg'.repeat(20)))

let browser
const consoleErrors = []
const apiStatuses = []
const q = async (sql, ...p) => (await pg.query(sql, p)).rows
let ipSeq = 0

async function newContext({ mobile = true } = {}) {
  const context = await browser.newContext(mobile
    ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, userAgent: IPHONE_UA, extraHTTPHeaders: { 'x-forwarded-for': `198.51.100.${++ipSeq}` } }
    : { viewport: { width: 1360, height: 900 }, extraHTTPHeaders: { 'x-forwarded-for': `198.51.100.${++ipSeq}` } })
  context.on('response', r => { if (/\/api\/admin\/(mobil|media)/.test(r.url())) apiStatuses.push({ url: r.url(), status: r.status() }) })
  return context
}
async function newPage(context) {
  const page = await context.newPage()
  page.on('console', m => { if (m.type() === 'error') consoleErrors.push(`${page.url()}: ${m.text()}`) })
  page.on('pageerror', e => consoleErrors.push(`${page.url()}: ${e.message}`))
  return page
}
async function addVirtualAuthenticator(page) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  })
  return cdp
}
const go = async (page, url) => {
  await page.goto(url, { waitUntil: 'load' })
  await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {})
}
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) }).catch(() => {})
const photoNames = page => page.getByTestId('photo').evaluateAll(els => els.map(e => e.querySelector('.m-sub')?.textContent?.replace(/^\d+\.\s*(★ Copertă · )?/, '') ?? ''))
async function waitUploads(page, n, timeout = 180_000) {
  await page.waitForFunction(n => {
    const rows = [...document.querySelectorAll('[data-testid="photo"]')]
    return rows.length === n && rows.every(r => r.getAttribute('data-status') === 'done')
  }, n, { timeout })
}
async function newDraft(page, type) {
  await go(page, `${BASE}/admin/mobil`)
  await page.getByTestId(`new-${type}`).click()
  await page.waitForURL(/\/admin\/mobil\/nou\?ciorna=/, { timeout: 15000 })
  await page.getByTestId('title').waitFor()
  return new URL(page.url()).searchParams.get('ciorna')
}
async function publishNow(page) {
  await page.getByTestId('publish-now').click()
  await page.getByTestId('confirm-publish').click()
}
async function typeTitleText(page, title, text) {
  await page.getByTestId('title').fill(title)
  await page.getByTestId('text').fill(text)
  await page.getByTestId('text').blur()
}

try {
  browser = await chromium.launch()

  // ─── 1. Negative fără sesiune ─────────────────────────────────────────────
  step('Negative: fără sesiune')
  const anon = await newContext()
  const ap = await newPage(anon)
  await go(ap, `${BASE}/admin/mobil`)
  const lu = new URL(ap.url())
  check('/admin/mobil fără sesiune → login (cu revenire la /admin/mobil)', lu.pathname === '/admin/login' && lu.searchParams.get('next') === '/admin/mobil', ap.url())
  for (const [m, u, body] of [['GET', '/api/admin/mobil/posts'], ['GET', '/api/admin/mobil/drafts'], ['GET', '/api/admin/mobil/drafts/abcdefgh12'], ['PUT', '/api/admin/mobil/drafts/abcdefgh12', '{}'],
    ['DELETE', '/api/admin/mobil/drafts/abcdefgh12'], ['POST', '/api/admin/mobil/publish', '{}'], ['POST', '/api/admin/mobil/unpublish', '{}'], ['POST', '/api/admin/mobil/edit', '{}'],
    ['POST', '/api/admin/mobil/rotate', '{}'], ['GET', '/api/admin/mobil/storage'], ['POST', '/api/admin/media/phone/upload', '{}']]) {
    const r = await fetch(`${API}${u}`, { method: m, body, headers: body ? { 'content-type': 'application/json' } : {} })
    check(`${m} ${u} fără sesiune → 401`, r.status === 401, `HTTP ${r.status}`)
  }

  // ─── 2. Manifest, iconițe, meta iOS ───────────────────────────────────────
  step('PWA: manifest, iconițe, meta iOS, noindex')
  const mres = await fetch(`${API}/admin/manifest.webmanifest`)
  const manifest = await mres.json()
  check('manifest servit public (200) ca JSON de manifest', mres.status === 200 && /manifest\+json|application\/json/.test(mres.headers.get('content-type') ?? ''), mres.headers.get('content-type'))
  check('manifest: nume, start_url, scope, standalone, culori', manifest.name === 'Părintele Marin – Admin' && manifest.start_url === '/admin/mobil' && manifest.scope === '/admin/' && manifest.display === 'standalone' && manifest.theme_color === '#0D0905' && manifest.background_color === '#0D0905')
  for (const icon of manifest.icons) {
    const r = await fetch(`${API}${icon.src}`)
    const meta = await sharp(Buffer.from(await r.arrayBuffer())).metadata()
    check(`iconiță ${icon.src} (${icon.purpose}) ${icon.sizes}`, r.status === 200 && `${meta.width}x${meta.height}` === icon.sizes)
  }
  check('apple-touch-icon 180×180', (await fetch(`${API}/admin/icons/apple-touch-icon.png`)).status === 200)
  const swRes = await fetch(`${API}/admin/sw-mobil.js`)
  check('service worker servit public, ca JavaScript', swRes.status === 200 && /javascript/.test(swRes.headers.get('content-type') ?? ''))

  // ─── 3. Telefon: login cu parola, activare Face ID, delogare, login cu passkey ───
  step('Telefon: passkey virtual (Face ID) și login direct în /admin/mobil')
  const phone = await newContext()
  await phone.addInitScript(() => {
    if (window.PublicKeyCredential) window.PublicKeyCredential.isConditionalMediationAvailable = async () => false
  })
  const pp = await newPage(phone)
  await addVirtualAuthenticator(pp)
  await go(pp, `${BASE}/admin/login`)
  await pp.locator('input[type="email"]').fill(ADMIN.email)
  await pp.locator('input[type="password"]').fill(ADMIN.password)
  await pp.getByRole('button', { name: 'Intră în cont' }).click()
  await pp.waitForURL(u => !u.pathname.includes('/login'), { timeout: 20000 })
  const offer = pp.getByTestId('passkey-offer')
  await offer.waitFor({ timeout: 10000 })
  await offer.getByRole('button', { name: 'Activează' }).click()
  await offer.getByText('Gata ✓').waitFor({ timeout: 15000 })
  check('passkey înregistrat', (await q(`SELECT 1 FROM "Passkey"`)).length === 1)
  await go(pp, `${BASE}/admin`)
  await pp.getByRole('button', { name: 'Deconectare' }).first().click()
  await pp.waitForURL(u => u.pathname.includes('/admin/login'), { timeout: 20000 })
  await go(pp, `${BASE}/admin/mobil`)
  check('delogat: /admin/mobil → login', new URL(pp.url()).pathname === '/admin/login')
  await pp.getByTestId('passkey-login').click()
  await pp.waitForURL(u => u.pathname === '/admin/mobil', { timeout: 20000 })
  check('login cu passkey (Face ID) → direct în /admin/mobil', new URL(pp.url()).pathname === '/admin/mobil')
  const sess = await (await pp.request.get(`${BASE}/api/auth/session`)).json()
  check('sesiune pornită cu passkey', sess?.authMethod === 'passkey', sess?.authMethod)
  await pp.getByTestId('new-stire').waitFor()
  const homeHtml = await pp.content()
  check('/admin/mobil: noindex', /<meta name="robots" content="noindex, nofollow/.test(homeHtml))
  check('/admin/mobil: link manifest, apple-touch-icon, meta iOS, theme-color', /rel="manifest" href="\/admin\/manifest.webmanifest"/.test(homeHtml) && /rel="apple-touch-icon" href="\/admin\/icons\/apple-touch-icon.png"/.test(homeHtml)
    && /name="(apple-mobile-web-app-capable|mobile-web-app-capable)" content="yes"/.test(homeHtml) && /name="apple-mobile-web-app-status-bar-style" content="black-translucent"/.test(homeHtml) && /name="theme-color" content="#0D0905"/.test(homeHtml))
  await shot(pp, '01-acasa')

  // instalabil (în locul categoriei PWA din Lighthouse, scoasă în Lighthouse 12): aceleași verificări din Chrome
  const sw = await pp.evaluate(async () => { const r = await navigator.serviceWorker.ready; return { scope: r.scope, active: !!r.active } })
  check('service worker activ, scope /admin/', sw.active && sw.scope === `${BASE}/admin/`, sw.scope)
  const cdp = await phone.newCDPSession(pp)
  const inst = await cdp.send('Page.getInstallabilityErrors')
  check('Chrome: fără erori de instalabilitate', inst.installabilityErrors.length === 0, JSON.stringify(inst.installabilityErrors))
  const am = await cdp.send('Page.getAppManifest')
  check('Chrome: manifestul se citește fără erori', am.errors.length === 0 && am.url.endsWith('/admin/manifest.webmanifest'), JSON.stringify(am.errors))
  await pp.reload({ waitUntil: 'load' })
  check('după reîncărcare pagina e controlată de service worker', await pp.evaluate(() => !!navigator.serviceWorker.controller))
  const st = await (await pp.request.get(`${BASE}/api/admin/mobil/storage`)).json()
  check('spațiu Storage citit din storage.objects, avertisment la ≥80%', st.usage?.warn === true && Math.round(st.usage.ratio * 100) === 86, JSON.stringify(st.usage))
  await pp.getByTestId('storage-usage').first().waitFor({ timeout: 10000 })
  check('avertismentul de spațiu apare în pagină', /aproape plin/.test(await pp.getByTestId('storage-usage').first().innerText()))
  await go(pp, `${BASE}/admin/mobil/instaleaza`)
  check('pagina „Instalează aplicația”: iPhone și Android', await pp.getByRole('heading', { name: 'iPhone (Safari)' }).isVisible() && await pp.getByRole('heading', { name: 'Android (Chrome)' }).isVisible())
  await shot(pp, '02-instaleaza')

  // ─── 4. Știre cu 60 de poze → publicare → apare public ───────────────────
  step('Știre cu 60 de poze (EXIF 1/3/6/8, date amestecate): ordine, orientare, reordonare, rotire, copertă')
  const c1 = await newDraft(pp, 'stire')
  await typeTitleText(pp, 'Hramul bisericii 2026', '## Slujba\n\nAu participat **mulți** credincioși.\n\n- Liturghie\n- Procesiune')
  await pp.getByTestId('next').click()
  // coadă: cel mult 3 încărcări simultan; cererile 5 și 6 eșuează (503) → se reiau singure
  let inflight = 0, maxInflight = 0, nUp = 0
  await pp.route('**/api/admin/media/phone/upload', async route => {
    const n = ++nUp
    if (n === 5 || n === 6) return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Serverul e ocupat. Încearcă din nou.' }) })
    inflight++; maxInflight = Math.max(maxInflight, inflight)
    try { const resp = await route.fetch(); await route.fulfill({ response: resp }) } finally { inflight-- }
  })
  // selecția: ordinea fișierelor e cea din disc (IMG_1000…IMG_1059), nu cea cronologică
  const t0 = Date.now()
  await pp.getByTestId('file-input').setInputFiles(photos.map(p => p.file))
  await pp.getByTestId('photo').nth(59).waitFor({ timeout: 30000 })
  const listMs = Date.now() - t0
  check('60 de poze apar în listă imediat (înainte de încărcare)', listMs < 15000, `${listMs} ms`)
  await pp.getByTestId('global-progress').waitFor({ timeout: 10000 }).catch(() => {})
  check('progres global afișat', await pp.getByTestId('global-progress').isVisible().catch(() => false))
  // UI neblocat în timpul încărcării: schimb pasul, scriu în titlu
  const t1 = Date.now()
  await pp.getByTestId('step-1').click()
  await pp.getByTestId('title').fill('Hramul bisericii 2026 – Sf. Nicolae')
  const uiMs = Date.now() - t1
  check('UI rămâne utilizabil în timpul încărcării (schimbare pas + scriere)', uiMs < 3000, `${uiMs} ms`)
  await pp.getByTestId('step-2').click()
  await waitUploads(pp, 60)
  check('eșec temporar (503) la 2 poze: reluate automat, fără intervenție', nUp >= 62, `${nUp} cereri pentru 60 de poze`)
  check('coadă: cel mult 3 încărcări în paralel', maxInflight === 3, `maxim simultan: ${maxInflight}`)
  await pp.unroute('**/api/admin/media/phone/upload')
  const upMs = Date.now() - t0
  check('toate cele 60 de poze încărcate', true, `${(upMs / 1000).toFixed(1)} s de la selecție`)
  await shot(pp, '03-poze-60')
  const order1 = await photoNames(pp)
  check('ordine după EXIF DateTimeOriginal', JSON.stringify(order1) === JSON.stringify(expectedOrder), order1.slice(0, 4).join(','))
  const dims = await pp.getByTestId('photo').evaluateAll(els => els.map(e => [e.querySelector('.m-sub').textContent.replace(/^\d+\.\s*(★ Copertă · )?/, ''), Number(e.dataset.w), Number(e.dataset.h)]))
  const orientOk = dims.every(([n, w, h]) => (portrait.get(n) ? h > w : w > h))
  check('orientare corectată (6/8 → portret, 1/3 → peisaj)', orientOk, JSON.stringify(dims.filter(([n, w, h]) => (portrait.get(n) ? h <= w : w <= h)).slice(0, 3)))
  // paralelism: maximum 3 cereri de upload simultan
  const up = storage.log.filter(l => l.method === 'POST' && /\/object\/images\/inbox\//.test(l.path)).length
  check('fiecare poză încărcată o singură dată (fără dubluri)', up >= 60 && up <= 120, `${up} obiecte (poză + miniatură)`)

  // reordonare: butoane sus/jos
  await pp.getByTestId('photo').nth(0).getByTestId('down').click()
  let o = await photoNames(pp)
  check('buton ↓ mută poza 1 pe locul 2', o[0] === expectedOrder[1] && o[1] === expectedOrder[0])
  await pp.getByTestId('photo').nth(1).getByTestId('up').click()
  o = await photoNames(pp)
  check('buton ↑ o readuce', o[0] === expectedOrder[0])
  // reordonare prin tragere (touch/pointer) de mâner
  // în mijlocul ecranului: lângă margini, lista se derulează singură în timpul tragerii
  await pp.getByTestId('photo').nth(2).evaluate(e => e.scrollIntoView({ block: 'center' }))
  const h0 = await pp.getByTestId('photo').nth(0).getByTestId('drag-handle').boundingBox()
  const r3 = await pp.getByTestId('photo').nth(3).boundingBox()
  await pp.mouse.move(h0.x + h0.width / 2, h0.y + h0.height / 2)
  await pp.mouse.down()
  for (let i = 1; i <= 8; i++) { await pp.mouse.move(h0.x + h0.width / 2, h0.y + h0.height / 2 + ((r3.y + r3.height / 2) - (h0.y + h0.height / 2)) * i / 8); await sleep(30) }
  await pp.mouse.up()
  o = await photoNames(pp)
  check('tragere: poza 1 ajunge pe locul 4', o[3] === expectedOrder[0] && o[0] === expectedOrder[1], o.slice(0, 4).join(','))
  // ștergere dintr-o atingere
  const removed = o[5]
  await pp.getByTestId('photo').nth(5).getByTestId('remove').click()
  o = await photoNames(pp)
  check('ștergere dintr-o atingere (60 → 59)', o.length === 59 && !o.includes(removed))
  // rotire 90°: fișier nou, dimensiuni inversate
  const rotRow = pp.getByTestId('photo').nth(2)
  const [rw, rh] = [Number(await rotRow.getAttribute('data-w')), Number(await rotRow.getAttribute('data-h'))]
  const rotName = o[2]
  await rotRow.getByTestId('rotate').click()
  await pp.waitForFunction(([w, h]) => { const r = document.querySelectorAll('[data-testid="photo"]')[2]; return Number(r.dataset.w) === h && Number(r.dataset.h) === w }, [rw, rh], { timeout: 20000 })
  check('rotire 90°: dimensiunile se inversează', true, `${rw}×${rh} → ${rh}×${rw}`)
  // copertă: implicit prima, apoi aleasă dintr-o atingere
  check('copertă implicită: prima poză', (await pp.getByTestId('photo').nth(0).getByTestId('cover').getAttribute('aria-pressed')) === 'true')
  const coverName = o[7]
  await pp.getByTestId('photo').nth(7).getByTestId('cover').click()
  check('copertă aleasă dintr-o atingere', (await pp.getByTestId('photo').nth(7).getByTestId('cover').getAttribute('aria-pressed')) === 'true' && (await pp.getByTestId('photo').nth(0).getByTestId('cover').getAttribute('aria-pressed')) === 'false')
  const finalOrder = await photoNames(pp)
  await sleep(800) // salvarea locală (IndexedDB) are o întârziere de 300 ms
  const finalUrls = await pp.evaluate(async id => {
    const db = await new Promise(r => { const q = indexedDB.open('pm-mobil'); q.onsuccess = () => r(q.result) })
    const d = await new Promise(r => { const q = db.transaction('drafts').objectStore('drafts').get(id); q.onsuccess = () => r(q.result) })
    return d.doc.payload.photos.map(p => ({ url: p.url, name: p.name, w: p.width, h: p.height }))
  }, c1)

  await pp.getByTestId('next').click()
  await pp.getByTestId('preview').waitFor()
  check('previzualizare: titlu, text formatat, galerie justificată', (await pp.getByTestId('preview').locator('h2', { hasText: 'Slujba' }).count()) === 1
    && (await pp.getByTestId('preview').locator('strong', { hasText: 'mulți' }).count()) === 1 && (await pp.getByTestId('preview').getByTestId('public-gallery').locator('button').count()) === 59)
  await shot(pp, '04-previzualizare')
  await publishNow(pp)
  await pp.getByTestId('publish-result').waitFor({ timeout: 30000 })
  check('Publică acum → „Publicat pe site”', (await pp.getByTestId('publish-result').getAttribute('data-status')) === 'publicat')
  const art = (await q(`SELECT id, slug, "titleRo", "contentRo", published, "publishedAt", "imageUrl", category FROM "Article" WHERE "titleRo" LIKE 'Hramul%'`))[0]
  check('articol în bază: publicat, slug din titlu, categorie Evenimente', art?.published && art.publishedAt && art.slug === 'hramul-bisericii-2026-sf-nicolae' && art.category === 'Evenimente', art?.slug)
  check('conținut HTML: titlu, îngroșat, listă', art.contentRo === '<h2>Slujba</h2><p>Au participat <strong>mulți</strong> credincioși.</p><ul><li>Liturghie</li><li>Procesiune</li></ul>')
  const mis = await q(`SELECT url, width, height, "order" FROM "MediaItem" WHERE "entityType"='article' AND "entityId"=$1 ORDER BY "order"`, art.id)
  check('galerie: 59 de poze, în ordinea aleasă, cu dimensiuni', mis.length === 59 && mis.every((m, i) => m.url === finalUrls[i].url && m.width === finalUrls[i].w && m.height === finalUrls[i].h))
  check('coperta = poza aleasă', art.imageUrl === finalUrls[finalOrder.indexOf(coverName)].url)
  const rotated = finalUrls[finalOrder.indexOf(rotName)]
  const rotObj = storage.objects.get(rotated.url.split('/object/public/')[1])
  const rotMeta = rotObj ? await sharp(rotObj.body).metadata() : null
  check('rotirea a rescris fișierul (WebP nou, fără EXIF, orientare aplicată)', !!rotMeta && rotMeta.width === rotated.w && rotMeta.height === rotated.h && !rotMeta.exif && rotMeta.format === 'webp')
  const anyObj = storage.objects.get(finalUrls[0].url.split('/object/public/')[1])
  check('pozele publicate nu mai au EXIF (GPS/dată eliminate)', !!anyObj && !(await sharp(anyObj.body).metadata()).exif)
  check('ciorna de pe server ștearsă după publicare', (await q(`SELECT 1 FROM "MobileDraft" WHERE "clientId"=$1`, c1)).length === 0)

  // pagina publică
  const pub = await newPage(await newContext())
  await go(pub, `${BASE}/stiri/${art.slug}`)
  check('apare public: /stiri/<slug> 200 cu titlul', (await pub.locator('h1', { hasText: 'Hramul bisericii 2026' }).count()) === 1)
  const gal = pub.getByTestId('public-gallery')
  check('galeria publică: 59 de poze, lazy loading', (await gal.locator('button.pg-item').count()) === 59 && (await gal.locator('img[loading="lazy"]').count()) === 59)
  await gal.scrollIntoViewIfNeeded()
  for (let y = 0; y < 8; y++) { await pub.mouse.wheel(0, 900); await sleep(120) }
  await pub.waitForFunction(() => [...document.querySelectorAll('[data-testid="public-gallery"] img')].every(i => i.complete && i.naturalWidth > 0), null, { timeout: 20000 })
  const layout = await gal.evaluate(el => {
    const box = el.getBoundingClientRect()
    const items = [...el.querySelectorAll('button.pg-item')].map(b => { const r = b.getBoundingClientRect(); const img = b.querySelector('img'); return { top: Math.round(r.top), left: r.left, right: r.right, w: r.width, h: r.height, nat: img.naturalWidth / img.naturalHeight } })
    const rows = new Map()
    for (const it of items) { const k = [...rows.keys()].find(t => Math.abs(t - it.top) <= 3) ?? it.top; rows.set(k, [...(rows.get(k) ?? []), it]) }
    const list = [...rows.values()]
    const full = list.slice(0, -1).map(r => Math.abs(Math.max(...r.map(i => i.right)) - box.right) <= 2 && Math.abs(Math.min(...r.map(i => i.left)) - box.left) <= 2)
    const ratioErr = Math.max(...items.map(i => Math.abs(i.w / i.h - i.nat) / i.nat))
    return { rows: list.length, fullRows: full.every(Boolean), ratioErr }
  })
  check('rânduri justificate: fiecare rând (în afară de ultimul) umple toată lățimea', layout.fullRows, `${layout.rows} rânduri`)
  check('fără decupare: raportul fiecărei casete = raportul pozei (±2%)', layout.ratioErr < 0.02, `abatere maximă ${(layout.ratioErr * 100).toFixed(2)}%`)
  await gal.screenshot({ path: path.join(SHOTS, '05-galerie-publica.png') }).catch(() => {})
  await gal.locator('button.pg-item').nth(3).click()
  const lb = pub.getByRole('button', { name: 'Fotografie următoare' })
  await lb.waitFor()
  await lb.click()
  await sleep(300)
  check('lightbox: se deschide, merge înainte (5 / 59)', (await pub.getByText('5 / 59').count()) === 1)
  await pub.keyboard.press('Escape')
  const fps = await pub.evaluate(async () => {
    let frames = 0; const t = performance.now()
    await new Promise(r => { const f = () => { frames++; if (performance.now() - t < 1000) { window.scrollBy(0, 40); requestAnimationFrame(f) } else r() }; requestAnimationFrame(f) })
    return frames
  })
  check('galeria la 59 de poze: derulare fluidă (≥ 30 cadre/s)', fps >= 30, `${fps} cadre/s`)

  // ─── 5. Ciornă autosalvată și reluată ─────────────────────────────────────
  step('Ciornă autosalvată (5 s) și reluată, inclusiv de pe alt dispozitiv; text de 5.000 de cuvinte')
  const c2 = await newDraft(pp, 'articol')
  const longText = Array.from({ length: 500 }, (_, i) => `Paragraful ${i + 1} are exact zece cuvinte de probă pentru editor.`).join('\n\n')
  await pp.getByTestId('title').fill('Cuvânt la Nașterea Domnului')
  const tl = Date.now()
  await pp.getByTestId('text').fill(longText)
  await pp.getByTestId('text').press('End')
  await pp.keyboard.type(' Amin.')
  const typeMs = Date.now() - tl
  check('editor: 5.000 de cuvinte, tastarea rămâne rapidă', typeMs < 4000, `${typeMs} ms`)
  const tSave = Date.now()
  let savedMs = null
  while (Date.now() - tSave < 15000) {
    const r = await pp.request.get(`${BASE}/api/admin/mobil/drafts/${c2}`)
    if (r.ok() && (await r.json())?.payload?.text?.endsWith('Amin.')) { savedMs = Date.now() - tSave; break }
    await sleep(250)
  }
  check('autosalvare: ciorna ajunge pe server', savedMs !== null && savedMs <= 6500, `${savedMs} ms după ultima tastă`)
  const srv = (await q(`SELECT title, payload, rev FROM "MobileDraft" WHERE "clientId"=$1`, c2))[0]
  check('pe server: titlul și textul întreg (5.001 cuvinte)', srv?.title === 'Cuvânt la Nașterea Domnului' && srv.payload.text.trim().split(/\s+/).length === 5001, srv && `${srv.payload.text.trim().split(/\s+/).length} cuvinte`)
  await go(pp, `${BASE}/admin/mobil`)
  await pp.getByTestId('drafts').waitFor()
  check('ciorna apare în „Ciorne”', (await pp.getByTestId('drafts').getByText('Cuvânt la Nașterea Domnului').count()) === 1)
  await pp.getByTestId('drafts').locator('li', { hasText: 'Cuvânt la Nașterea' }).getByTestId('resume-draft').click()
  await pp.getByTestId('text').waitFor()
  check('reluare din telefon: textul e cel lăsat', (await pp.getByTestId('text').inputValue()).endsWith('editor. Amin.'))
  // ultima frază tastată chiar înainte de închiderea aplicației nu se pierde
  await pp.getByTestId('text').evaluate(el => { el.focus(); el.setSelectionRange(el.value.length, el.value.length) })
  await pp.keyboard.type(' Ultima frază.')
  await go(pp, `${BASE}/admin/mobil`)
  await pp.getByTestId('drafts').locator('li', { hasText: 'Cuvânt la Nașterea' }).getByTestId('resume-draft').click()
  await pp.getByTestId('text').waitFor()
  check('închidere imediat după tastare: textul rămâne (IndexedDB)', (await pp.getByTestId('text').inputValue()).endsWith('Amin. Ultima frază.'))
  for (let i = 0; i < 40 && !(await q(`SELECT payload FROM "MobileDraft" WHERE "clientId"=$1`, c2))[0]?.payload.text.endsWith('Ultima frază.'); i++) await sleep(250)
  // alt telefon (fără IndexedDB-ul primului): aceeași sesiune, ciorna vine de pe server
  const other = await newContext()
  await other.addCookies(await phone.cookies())
  const op = await newPage(other)
  await go(op, `${BASE}/admin/mobil`)
  await op.getByTestId('drafts').getByText('Cuvânt la Nașterea Domnului').waitFor({ timeout: 15000 })
  await op.getByTestId('drafts').locator('li', { hasText: 'Cuvânt la Nașterea' }).getByTestId('resume-draft').click()
  await op.getByTestId('text').waitFor({ timeout: 15000 })
  check('reluare de pe alt dispozitiv: titlu și text din baza de date', (await op.getByTestId('title').inputValue()) === 'Cuvânt la Nașterea Domnului' && (await op.getByTestId('text').inputValue()).endsWith('Ultima frază.'))
  // o versiune veche nu o suprascrie pe una nouă
  const stale = await pp.request.put(`${BASE}/api/admin/mobil/drafts/${c2}`, { headers: { origin: BASE }, data: { type: 'articol', title: 'VECHI', payload: { text: 'x' }, rev: 1 } })
  check('ciornă veche (rev mai mic) nu suprascrie una nouă', (await stale.json()).saved === false && (await q(`SELECT title FROM "MobileDraft" WHERE "clientId"=$1`, c2))[0].title === 'Cuvânt la Nașterea Domnului')
  await other.close()
  await pp.getByTestId('next').click() // pozele (fără)
  await pp.getByTestId('next').click()
  await publishNow(pp)
  await pp.getByTestId('publish-result').waitFor({ timeout: 30000 })
  const longArt = (await q(`SELECT "contentRo" FROM "Article" WHERE "titleRo"='Cuvânt la Nașterea Domnului'`))[0]
  check('articol lung publicat: 500 de paragrafe', (longArt?.contentRo.match(/<p>/g) ?? []).length === 500)

  // ─── 6. Programare ────────────────────────────────────────────────────────
  step('Programare')
  await newDraft(pp, 'stire')
  await typeTitleText(pp, 'Program de Bobotează', 'Slujba începe la ora 8.')
  await pp.getByTestId('next').click()
  await pp.getByTestId('next').click()
  await pp.getByTestId('schedule').click()
  const when = '2030-01-06T08:00'
  await pp.getByTestId('schedule-at').fill(when)
  await pp.getByTestId('confirm-schedule').click()
  await pp.getByTestId('publish-result').waitFor({ timeout: 30000 })
  check('Programează → „Programat”', (await pp.getByTestId('publish-result').getAttribute('data-status')) === 'programat')
  const sch = (await q(`SELECT slug, published, "scheduledFor"::text AS at FROM "Article" WHERE "titleRo"='Program de Bobotează'`))[0]
  check('în bază: published + scheduledFor = 06.01.2030 08:00 ora Chișinăului (06:00 UTC)', sch?.published && sch.at === '2030-01-06 06:00:00', sch?.at)
  check('programat: încă nu apare public (404)', (await fetch(`${API}/stiri/${sch.slug}`)).status === 404)
  const past = await pp.request.post(`${BASE}/api/admin/mobil/publish`, { headers: { origin: BASE }, data: { action: 'schedule', draft: { clientId: 'mPastXXXXXX1', type: 'stire', title: 'Trecut', payload: { text: 'x', scheduleAt: '2020-01-01T10:00' }, rev: 1 } } })
  check('programare în trecut → 400 cu mesaj în română', past.status() === 400 && /viitor/.test((await past.json()).error))

  // ─── 7. Listă + depublicare + editare rapidă ──────────────────────────────
  step('Ultimele postări: stare, depublicare, editare rapidă')
  await go(pp, `${BASE}/admin/mobil`)
  await pp.getByTestId('posts').waitFor()
  const statuses = await pp.getByTestId('post').evaluateAll(els => els.map(e => [e.querySelector('.m-title').textContent, e.dataset.status]))
  check('listă: maxim 10, cu stări publicat / programat', statuses.length <= 10 && statuses.some(([t, s]) => t === 'Program de Bobotează' && s === 'programat') && statuses.some(([t, s]) => t.startsWith('Hramul') && s === 'publicat'), JSON.stringify(statuses.slice(0, 4)))
  const hramRow = pp.getByTestId('post').filter({ hasText: 'Hramul bisericii' })
  await hramRow.getByTestId('unpublish').click()
  await hramRow.getByRole('button', { name: 'Sigur depublici?' }).click()
  await pp.waitForFunction(() => [...document.querySelectorAll('[data-testid="post"]')].some(e => e.textContent.includes('Hramul') && e.dataset.status === 'ciorna'), null, { timeout: 15000 })
  check('depublicare: starea devine „Ciornă”', true)
  check('depublicat: pagina publică dă 404', (await fetch(`${API}/stiri/${art.slug}`)).status === 404)
  check('depublicat: galeria rămâne în bază', (await q(`SELECT count(*)::int n FROM "MediaItem" WHERE "entityId"=$1`, art.id))[0].n === 59)
  // editare rapidă a unui articol de pe calculator (cu link): textul rămâne neatins
  await pp.getByTestId('post').filter({ hasText: 'Articol existent' }).getByTestId('edit-post').click()
  await pp.waitForURL(/\/admin\/mobil\/nou\?ciorna=/)
  await pp.getByTestId('title').waitFor()
  check('editare rapidă: articol cu formatare de pe calculator → textul blocat', (await pp.getByTestId('text').count()) === 0 && (await pp.getByText('formatare de pe calculator').count()) >= 1)
  await pp.getByTestId('title').fill('Articol existent (editat de pe telefon)')
  await pp.getByTestId('next').click()
  await pp.getByTestId('next').click()
  await publishNow(pp)
  await pp.getByTestId('publish-result').waitFor({ timeout: 30000 })
  const a0 = (await q(`SELECT slug, "titleRo", "contentRo" FROM "Article" WHERE id='a0'`))[0]
  check('editare rapidă: titlu nou, același slug, textul și linkul păstrate', a0.titleRo === 'Articol existent (editat de pe telefon)' && a0.slug === 'existent' && a0.contentRo.includes('<a href="https://exemplu.md">'))
  check('editare rapidă: galeria existentă (adresă veche) păstrată', (await q(`SELECT url FROM "MediaItem" WHERE "entityId"='a0'`)).map(r => r.url).join() === 'https://x/y.jpg')

  // ─── 8. Offline ───────────────────────────────────────────────────────────
  step('Offline: scrii fără internet, revine rețeaua, totul se trimite')
  const c3 = await newDraft(pp, 'stire')
  await phone.setOffline(true)
  await typeTitleText(pp, 'Scris fără internet', 'Primul paragraf scris offline.\n\nAl doilea paragraf.')
  await pp.getByTestId('next').click()
  await pp.getByTestId('file-input').setInputFiles(photos.slice(0, 3).map(p => p.file))
  await pp.getByTestId('photo').nth(2).waitFor()
  await pp.waitForFunction(() => document.querySelector('[data-testid="sync-chip"]')?.dataset.state === 'offline', null, { timeout: 10000 })
  check('indicator: „Fără internet – salvat în telefon”', /Fără internet/.test(await pp.getByTestId('sync-chip').innerText()))
  await pp.getByTestId('next').click()
  await publishNow(pp)
  await pp.getByTestId('pending-action').waitFor()
  check('Publică offline → „se va publica automat când revine conexiunea”', /când revine conexiunea/.test(await pp.getByTestId('pending-action').innerText()))
  await shot(pp, '06-offline')
  // închizi aplicația și o redeschizi tot fără internet: scheletul vine din service worker, ciorna din IndexedDB
  await pp.reload({ waitUntil: 'load' })
  await pp.getByTestId('step-1').click({ timeout: 15000 })
  check('reîncărcare offline: pagina se deschide (service worker), textul e păstrat', (await pp.getByTestId('text').inputValue()) === 'Primul paragraf scris offline.\n\nAl doilea paragraf.')
  await pp.getByTestId('step-2').click()
  check('reîncărcare offline: cele 3 poze sunt încă în telefon', (await pp.getByTestId('photo').count()) === 3)
  check('nimic trimis cât timp e offline', (await q(`SELECT 1 FROM "Article" WHERE "titleRo"='Scris fără internet'`)).length === 0)
  await phone.setOffline(false)
  await pp.waitForFunction(() => !!document.querySelector('[data-testid="publish-result"]'), null, { timeout: 60000 })
  const off = (await q(`SELECT id, "contentRo", published FROM "Article" WHERE "titleRo"='Scris fără internet'`))[0]
  check('revine rețeaua: se publică singur, fără pierderi de text', off?.published && off.contentRo === '<p>Primul paragraf scris offline.</p><p>Al doilea paragraf.</p>')
  check('revine rețeaua: toate cele 3 poze încărcate și legate', (await q(`SELECT count(*)::int n FROM "MediaItem" WHERE "entityId"=$1`, off.id))[0].n === 3)
  const left = await pp.evaluate(async () => { const db = await new Promise(r => { const q = indexedDB.open('pm-mobil'); q.onsuccess = () => r(q.result) }); return new Promise(r => { const q = db.transaction('blobs').objectStore('blobs').count(); q.onsuccess = () => r(q.result) }) })
  check('IndexedDB curățat după trimitere (0 poze rămase)', left === 0, String(left))
  void c3

  // ─── 9. Limite și fișiere invalide ───────────────────────────────────────
  step('Limita de 100 de poze, .jpg invalid')
  const c4 = await newDraft(pp, 'stire')
  await phone.setOffline(true)
  await pp.getByTestId('next').click()
  const many = Array.from({ length: 101 }, (_, i) => ({ name: `p${i}.jpg`, mimeType: 'image/jpeg', buffer: fs.readFileSync(photos[i % 60].file) }))
  await pp.getByTestId('file-input').setInputFiles(many)
  await pp.getByTestId('editor-message').waitFor()
  check('101 poze → se păstrează 100, mesaj în română', (await pp.getByTestId('photo').count()) === 100 && /cel mult 100 de poze/.test(await pp.getByTestId('editor-message').innerText()))
  await pp.getByTestId('file-input').setInputFiles([photos[0].file])
  check('a 101-a poză refuzată', /cel mult 100/.test(await pp.getByTestId('editor-message').innerText()) && (await pp.getByTestId('photo').count()) === 100)
  await go(pp, `${BASE}/admin/mobil`).catch(() => {})
  await phone.setOffline(false)
  await pp.reload({ waitUntil: 'load' })
  await pp.getByTestId('drafts').locator('li').first().waitFor()
  for (let i = 0; i < 5 && await pp.getByTestId('drafts').locator('li').count(); i++) {
    const row = pp.getByTestId('drafts').locator('li').first()
    await row.getByRole('button', { name: 'Șterge' }).click()
    await row.getByRole('button', { name: 'Sigur ștergi?' }).click()
    await sleep(400)
  }
  void c4
  const bad = new FormData()
  bad.append('file', new Blob([fs.readFileSync(junk)], { type: 'image/jpeg' }), 'rau.jpg')
  const badRes = await pp.request.post(`${BASE}/api/admin/media/phone/upload`, { headers: { origin: BASE }, multipart: { file: { name: 'rau.jpg', mimeType: 'image/jpeg', buffer: fs.readFileSync(junk) } } })
  check('API: .jpg care nu e imagine → 415 cu mesaj în română', badRes.status() === 415 && /Tip de fișier neacceptat/.test((await badRes.json()).error))
  await newDraft(pp, 'stire')
  await pp.getByTestId('next').click()
  await pp.getByTestId('file-input').setInputFiles([junk])
  await pp.waitForFunction(() => document.querySelector('[data-testid="photo"]')?.dataset.status === 'error', null, { timeout: 20000 })
  check('UI: .jpg invalid → marcat cu eroare + „Reîncearcă”', (await pp.getByTestId('retry').count()) === 1)
  await pp.getByTestId('photo').first().getByTestId('remove').click()
  const rot = await pp.request.post(`${BASE}/api/admin/mobil/rotate`, { headers: { origin: BASE }, data: { url: 'https://evil.example/x.jpg' } })
  check('rotire: adresă din afara Storage-ului → 400', rot.status() === 400)
  const pubBad = await pp.request.post(`${BASE}/api/admin/mobil/publish`, { headers: { origin: BASE }, data: { action: 'publish', draft: { clientId: 'mBadUrlXXXX1', type: 'stire', title: 'X', payload: { text: 'x', photos: [{ id: 'p', url: 'https://evil.example/a.jpg' }] }, rev: 1 } } })
  check('publicare cu poză din afara Storage-ului → 400', pubBad.status() === 400)
  const xss = await pp.request.post(`${BASE}/api/admin/mobil/publish`, { headers: { origin: BASE }, data: { action: 'publish', draft: { clientId: 'mXssXXXXXXX1', type: 'stire', title: 'Test <b>', payload: { text: '<img src=x onerror=alert(1)>' }, rev: 1 } } })
  const xa = (await q(`SELECT "contentRo" FROM "Article" WHERE id=$1`, (await xss.json()).id))[0]
  check('textul de pe telefon e scăpat (fără HTML injectat)', xa.contentRo === '<p>&lt;img src=x onerror=alert(1)&gt;</p>')

  // ─── 10. Service worker: nimic autentificat în cache ──────────────────────
  step('Service worker: cache doar pentru schelet și fișiere statice')
  const cached = await pp.evaluate(async () => {
    const out = []
    for (const k of await caches.keys()) for (const req of await (await caches.open(k)).keys()) out.push({ cache: k, url: req.url })
    const shell = await caches.match(`${location.origin}/m/aplicatie`)
    return { out, shellHtml: shell ? await shell.text() : '' }
  })
  const paths = cached.out.map(c => new URL(c.url).pathname)
  check('cache: niciun răspuns /api/', !paths.some(p => p.startsWith('/api/')), String(paths.filter(p => p.startsWith('/api/')).length))
  const publicOnly = p => ['/m/aplicatie', '/admin/offline.html', '/logo.png'].includes(p) || p.startsWith('/admin/icons/') || p.startsWith('/_next/static/')
  check('cache: doar fișiere publice (schelet, „Ești offline”, iconițe, /_next/static)', paths.length > 5 && paths.every(publicOnly), paths.filter(p => !publicOnly(p)).slice(0, 3).join(','))
  check('cache: alte pagini de admin nu sunt în cache', !paths.some(p => /^\/admin(\/(mobil|stiri|setari|login)|$)/.test(p)))
  check('scheletul din cache nu conține date (email, titluri de postări)', !!cached.shellHtml && !cached.shellHtml.includes(ADMIN.email) && !cached.shellHtml.includes('Hramul') && !cached.shellHtml.includes('Bobotează'))
  const apiHdr = await pp.request.get(`${BASE}/api/admin/mobil/posts`)
  check('răspunsurile API: Cache-Control no-store, private', /no-store/.test(apiHdr.headers()['cache-control'] ?? ''))

  // ─── 11. Regresie: admin pe calculator (rutele mutate pe serviciile comune) ───
  step('Regresie: admin de pe calculator')
  const desk = await newContext({ mobile: false })
  const dp = await newPage(desk)
  await go(dp, `${BASE}/admin/login`)
  await dp.locator('input[type="email"]').fill(ADMIN.email)
  await dp.locator('input[type="password"]').fill(ADMIN.password)
  await dp.getByRole('button', { name: 'Intră în cont' }).click()
  await dp.waitForURL(u => u.pathname === '/admin', { timeout: 20000 })
  check('login cu parola pe calculator → /admin (nu /admin/mobil)', new URL(dp.url()).pathname === '/admin')
  const R = dp.request
  const s1 = await R.post(`${BASE}/api/admin/stiri`, { data: { titleRo: 'De pe calculator', slug: 'de-pe-calculator', contentRo: '<p>x</p>', published: true, scheduledFor: '', seoKeywords: ' a , b ,a' } })
  const s1j = await s1.json()
  check('POST /api/admin/stiri → 201, cuvinte-cheie normalizate', s1.status() === 201 && s1j.slug === 'de-pe-calculator' && !!s1j.publishedAt, s1j.seoKeywords)
  check('POST /api/admin/stiri slug duplicat → 409', (await R.post(`${BASE}/api/admin/stiri`, { data: { titleRo: 'X', slug: 'de-pe-calculator' } })).status() === 409)
  check('POST /api/admin/stiri fără titlu → 400', (await R.post(`${BASE}/api/admin/stiri`, { data: { slug: 'y' } })).status() === 400)
  const s2 = await R.patch(`${BASE}/api/admin/stiri/${s1j.id}`, { data: { titleRo: 'De pe calculator 2', slug: 'de-pe-calculator', contentRo: '<p>y</p>', published: false } })
  check('PATCH /api/admin/stiri/[id] → 200, depublicat', s2.status() === 200 && (await s2.json()).published === false)
  const mOk = await R.post(`${BASE}/api/admin/media`, { data: { items: [{ url: `${storage.url}/storage/v1/object/public/images/admin/a.webp` }], entityType: 'article', entityId: s1j.id } })
  check('POST /api/admin/media (attachMany) → 201', mOk.status() === 201 && (await mOk.json()).count === 1)
  check('POST /api/admin/media cu adresă străină → 400', (await R.post(`${BASE}/api/admin/media`, { data: { items: [{ url: 'https://evil.example/a.jpg' }], entityType: 'article', entityId: s1j.id } })).status() === 400)
  check('POST /api/admin/media entityType necunoscut → 400', (await R.post(`${BASE}/api/admin/media`, { data: { items: [{ url: `${storage.url}/storage/v1/object/public/images/a.webp` }], entityType: 'user', entityId: 'x' } })).status() === 400)
  const b1 = await R.post(`${BASE}/api/admin/carti`, { data: { titleRo: 'Rugăciunea de dimineață', type: 'RUGACIUNE', contentRo: '<p>Doamne</p>' } })
  const b1j = await b1.json()
  const b2 = await R.post(`${BASE}/api/admin/carti`, { data: { titleRo: 'Rugăciunea de dimineață', type: 'RUGACIUNE' } })
  check('POST /api/admin/carti → 201, slug NFD; duplicat → slug cu sufix', b1.status() === 201 && b1j.slug === 'rugaciunea-de-dimineata' && (await b2.json()).slug.startsWith('rugaciunea-de-dimineata-'))
  check('PATCH /api/admin/carti/[id] → 200', (await R.patch(`${BASE}/api/admin/carti/${b1j.id}`, { data: { titleRo: 'Rugăciunea de dimineață', type: 'RUGACIUNE', contentRo: '<p>Doamne!</p>' } })).status() === 200)
  check('POST /api/admin/anunturi fără mesaj → 400; valid → 201', (await R.post(`${BASE}/api/admin/anunturi`, { data: { titlu: 'X' } })).status() === 400
    && (await R.post(`${BASE}/api/admin/anunturi`, { data: { titlu: 'Anunț', mesaj: 'Text', zileAfisare: 3 } })).status() === 201)
  for (const p of ['/admin', '/admin/stiri', '/admin/stiri/nou', '/admin/carti', '/admin/anunturi', '/admin/telefon', '/admin/setari']) {
    const r = await dp.goto(`${BASE}${p}`, { waitUntil: 'load' })
    check(`admin calculator: ${p} → 200`, r.status() === 200 && new URL(dp.url()).pathname === p)
  }
  // rugăciune și anunț de pe telefon
  await newDraft(pp, 'rugaciune')
  await typeTitleText(pp, 'Rugăciune pentru călători', 'Doamne Iisuse Hristoase…')
  await pp.getByTestId('next').click(); await pp.getByTestId('next').click()
  await publishNow(pp)
  await pp.getByTestId('publish-result').waitFor({ timeout: 30000 })
  const rb = (await q(`SELECT type, slug FROM "LibraryBook" WHERE "titleRo"='Rugăciune pentru călători'`))[0]
  check('rugăciune de pe telefon → Bibliotecă (RUGACIUNE), pagina publică 200', rb?.type === 'RUGACIUNE' && (await fetch(`${API}/carti/${rb.slug}`)).status === 200)
  await newDraft(pp, 'anunt')
  await typeTitleText(pp, 'Spovedanie sâmbătă', 'Sâmbătă de la ora 16.')
  await pp.getByTestId('next').click()
  await publishNow(pp)
  await pp.getByTestId('publish-result').waitFor({ timeout: 30000 })
  const an = (await q(`SELECT activ, "zileAfisare" FROM "Anunt" WHERE titlu='Spovedanie sâmbătă'`))[0]
  check('anunț de pe telefon → activ, 7 zile', an?.activ === true && an.zileAfisare === 7)

  // ─── 12. Final ────────────────────────────────────────────────────────────
  step('Securitate și curățenie')
  const server5xx = apiStatuses.filter(s => s.status >= 500 && !(s.status === 503 && s.url.endsWith('/phone/upload'))) // 503 = injectate de test
  check('niciun răspuns 5xx de la server la /api/admin/mobil și /api/admin/media', server5xx.length === 0, JSON.stringify(server5xx.slice(0, 3)))
  const logText = serverLog.join('')
  check('logurile serverului fără erori [mobil]', !/\[mobil\]/.test(logText), logText.match(/\[mobil\][^\n]*/)?.[0])
  const relevantErrors = consoleErrors.filter(e => !/favicon|status of 4(0[0-9]|1[0-9]|29)|Failed to load resource|ERR_INTERNET_DISCONNECTED|net::ERR_FAILED/.test(e))
  check('fără erori în consolă (în afara 4xx așteptate și a modului offline)', relevantErrors.length === 0, relevantErrors.slice(0, 5).join(' | '))
} catch (err) {
  check(`oprit: ${err.message.split('\n')[0]}`, false)
  console.log(err.stack?.split('\n').slice(0, 8).join('\n'))
  for (const [i, ctx] of browser?.contexts().entries() ?? []) for (const [j, p] of ctx.pages().entries()) await p.screenshot({ path: path.join(SHOTS, `eroare-${i}-${j}.png`) }).catch(() => {})
  console.log('api:', JSON.stringify(apiStatuses.slice(-10)))
  console.log('consolă:', consoleErrors.slice(-6).join(' | '))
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

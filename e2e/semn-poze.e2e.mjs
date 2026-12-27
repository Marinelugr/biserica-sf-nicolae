#!/usr/bin/env node
/**
 * Proba E2E „Semn pe poze” (docs/semn-poze.md). Bază PGlite temporară, Storage imitat, originale într-un folder temporar,
 * build de producție (`next start`). Un browser pe rulare; Chromium și WebKit pot rula în paralel (porturi diferite).
 *
 * Se rulează dintr-o copie a proiectului FĂRĂ fișiere .env, după `next build`:
 *   BROWSER=webkit OLD_SCHEMA_SQL=<schema de pe main.sql> NEW_SCHEMA_SQL=backups/semn-poze-schema-2026-12-27.sql \
 *   ROLLBACK_SQL=backups/semn-poze-schema-ROLLBACK-2026-12-27.sql \
 *   PLAYWRIGHT_MODULE=/cale/playwright/index.mjs SHOTS=/cale/capturi node e2e/semn-poze.e2e.mjs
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

const { OLD_SCHEMA_SQL, NEW_SCHEMA_SQL, ROLLBACK_SQL, PLAYWRIGHT_MODULE } = process.env
if (!OLD_SCHEMA_SQL || !NEW_SCHEMA_SQL || !ROLLBACK_SQL || !PLAYWRIGHT_MODULE) throw new Error('Lipsesc OLD_SCHEMA_SQL, NEW_SCHEMA_SQL, ROLLBACK_SQL sau PLAYWRIGHT_MODULE.')
if (fs.existsSync('.env') || fs.existsSync('.env.local')) throw new Error('Rulează dintr-o copie fără .env: scriptul nu trebuie să poată ajunge la o bază reală.')
const BROWSER = process.env.BROWSER === 'webkit' ? 'webkit' : 'chromium'
const playwright = await import(pathToFileURL(PLAYWRIGHT_MODULE).href)
const shift = BROWSER === 'webkit' ? 10 : 0
const DB_PORT = 54341 + shift
const WEB_PORT = 3471 + shift
const STORAGE_PORT = 54381 + shift
const BASE = `http://localhost:${WEB_PORT}`
const SHOTS = process.env.SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), 'capturi-'))
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'semn-poze-'))
const ORIGINALS = path.join(TMP, 'originale')
const DB_URL = `postgresql://postgres:postgres@127.0.0.1:${DB_PORT}/postgres?sslmode=disable&connection_limit=1`
const ADMIN = { email: 'admin@exemplu.md', password: 'parola-de-proba' }
const SERVICE_KEY = 'cheie-service-role-de-proba'
const N = 50

const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? '  ✓' : '  ✗'} ${name}${detail ? ` — ${detail}` : ''}`) }
const step = name => console.log(`\n▸ [${BROWSER}] ${name}`)
const sleep = ms => new Promise(r => setTimeout(r, ms))

step('Migrare și rollback pe o copie a schemei curente')
const pg = new PGlite()
await pg.waitReady
await pg.exec(fs.readFileSync(OLD_SCHEMA_SQL, 'utf8'))
const q = async (sql, ...p) => (await pg.query(sql, p)).rows
const columns = async () => JSON.stringify(await q(`SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema='public' ORDER BY 1,2`))
await pg.query(`INSERT INTO "User"(id, email, password, role, name) VALUES ('u1',$1,$2,'admin','Admin')`, [ADMIN.email, await bcrypt.hash(ADMIN.password, 4)])
await pg.exec(`INSERT INTO "MediaPairing"(id, "tokenHash", "createdByUserId", "expiresAt") VALUES ('p0', 'h0', 'u1', now())`)
const before = await columns()
const up = fs.readFileSync(NEW_SCHEMA_SQL, 'utf8')
check('SQL: fără DROP / UPDATE / DELETE', !/\b(DROP|UPDATE|DELETE)\b/i.test(up.replace(/^--.*$/gm, '')))
await pg.exec(up)
check('rândurile existente primesc colecția implicită', (await q(`SELECT collection FROM "MediaPairing" WHERE id='p0'`))[0].collection === 'content')
await pg.exec(fs.readFileSync(ROLLBACK_SQL, 'utf8'))
check('ROLLBACK: schema revine exact la cea dinainte', (await columns()) === before)
await pg.exec(up)

const server = new PGLiteSocketServer({ db: pg, port: DB_PORT, host: '127.0.0.1', maxConnections: 30 })
await server.start()
const storage = await startMockStorage({ port: STORAGE_PORT, key: SERVICE_KEY })
const env = {
  ...process.env, DATABASE_URL: DB_URL, DIRECT_URL: DB_URL, AUTH_SECRET: 'secret-de-proba-e2e', NEXTAUTH_SECRET: 'secret-de-proba-e2e',
  NEXTAUTH_URL: BASE, AUTH_URL: BASE, AUTH_TRUST_HOST: 'true', NODE_ENV: 'production', PORT: String(WEB_PORT), HOSTNAME: '0.0.0.0',
  SUPABASE_URL: storage.url, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY, CRON_SECRET: 'secret-cron', MEDIA_ORIGINALS_DIR: ORIGINALS,
}
const diff = await promisify(execFile)('node_modules/.bin/prisma', ['migrate', 'diff', '--from-config-datasource', '--to-schema', 'prisma/schema.prisma', '--script'], { env, encoding: 'utf8' })
const drift = diff.stdout.split('\n').filter(l => l.trim() && !l.startsWith('--')).join('\n')
check('prisma migrate diff: baza migrată = schema.prisma (fără drift)', drift === '', drift.slice(0, 200))

// ─── Poze de probă: 50, cu date amestecate și orientări EXIF diferite ──────
const FIX = path.join(TMP, 'poze')
fs.mkdirSync(FIX)
const photos = await Promise.all(Array.from({ length: N }, async (_, i) => {
  const orientation = [1, 6, 1, 3, 8][i % 5]
  const date = `2026:12:${String(6 + (i % 3)).padStart(2, '0')} ${String(8 + ((i * 7) % 10)).padStart(2, '0')}:${String((i * 37) % 60).padStart(2, '0')}:${String(i).padStart(2, '0')}`
  const file = path.join(FIX, `IMG_${1000 + i}.jpg`)
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="2000" height="1500"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${i * 47 % 360},45%,${25 + i % 4 * 18}%)"/><stop offset="1" stop-color="hsl(${i * 47 % 360},50%,20%)"/></linearGradient></defs><rect width="2000" height="1500" fill="url(#g)"/><circle cx="${300 + i * 25}" cy="700" r="260" fill="#ffffff55"/></svg>`
  await sharp(Buffer.from(svg)).jpeg({ quality: 88 }).withMetadata({ orientation })
    .withExifMerge({ IFD2: { DateTimeOriginal: date }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '47/1 14/1 49/1' } }).toFile(file)
  return { name: path.basename(file), file, date, portrait: orientation === 6 || orientation === 8 }
}))
const byDate = [...photos].sort((a, b) => a.date.localeCompare(b.date)).map(p => p.name)

const web = spawn('node_modules/.bin/next', ['start', '-p', String(WEB_PORT)], {
  env: { ...env, NODE_OPTIONS: `--require ${path.resolve('e2e/pwa-mobil/pg-single-connection.cjs')}` }, stdio: ['ignore', 'pipe', 'pipe'],
})
const serverLog = []
web.stdout.on('data', d => serverLog.push(String(d)))
web.stderr.on('data', d => serverLog.push(String(d)))
for (let i = 0; i < 120; i++) {
  try { if ((await fetch(`${BASE}/api/health`)).status < 500) break } catch { /* încă pornește */ }
  await sleep(300)
}

let browser
const consoleErrors = []
// WebKit raportează ca eroare pre-încărcările Next (_rsc) anulate la schimbarea paginii
const cancelledPrefetch = t => /_rsc=\S+ due to access control checks/.test(t)
const failedApi = []
let persistentContext
async function newPage(width, mobile = false, persistent = false) {
  const options = { viewport: { width, height: mobile ? 844 : 900 }, ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : {}) }
  // WebKit nu poate ține poze în IndexedDB într-o sesiune privată (cum e newContext); telefonul real are profil obișnuit
  const context = persistent ? await playwright[BROWSER].launchPersistentContext(path.join(TMP, 'profil'), options) : await browser.newContext(options)
  if (persistent) persistentContext = context
  // next/image acceptă doar *.supabase.co (https): pentru Storage-ul imitat, redimensionarea o face testul
  await context.route('**/_next/image?*', async route => {
    const u = new URL(route.request().url())
    const body = u.searchParams.get('url').startsWith(storage.url) ? object(u.searchParams.get('url')) : null
    if (!body) return route.continue()
    await route.fulfill({ contentType: 'image/webp', body: await sharp(body).resize({ width: Number(u.searchParams.get('w')), withoutEnlargement: true }).webp().toBuffer() })
  })
  const page = await context.newPage()
  page.on('console', m => { if (m.type() === 'error' && !cancelledPrefetch(m.text())) consoleErrors.push(`${page.url()}: ${m.text()}`) })
  page.on('pageerror', e => cancelledPrefetch(e.message) || consoleErrors.push(`${page.url()}: ${e.message}`))
  page.on('response', r => { if (/\/(api|foto|_next\/image)/.test(r.url()) && r.status() >= 400) failedApi.push(`${r.status()} ${r.url().replace(BASE, '')}`) })
  return page
}
const go = async (page, url) => { await page.goto(`${BASE}${url}`, { waitUntil: 'load' }); await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {}) }
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${BROWSER}-${name}.png`) }).catch(() => {})
async function login(page) {
  await go(page, '/admin/login')
  await page.locator('input[type="email"]').fill(ADMIN.email)
  await page.locator('input[type="password"]').fill(ADMIN.password)
  await page.getByRole('button', { name: 'Intră în cont' }).click()
  await page.waitForURL(u => !u.pathname.includes('/login'), { timeout: 20000 })
}
const picker = (page, label) => page.locator(`[data-media-picker="${label}"]`).first().getByTestId('media-picker-file')
const asset = async url => (await q(`SELECT * FROM "MediaAsset" WHERE "publicUrl"=$1`, url))[0]
const object = url => storage.objects.get(url.split('/object/public/')[1])?.body

/** Pentru fiecare poză din registru afișată în pagină: cât taie `object-fit: cover` jos și pe laterale (fracțiuni din poză). */
async function visibleCrops(page) {
  await page.evaluate(async () => { for (const i of document.images) i.loading = 'eager'; for (let y = 0; y < document.body.scrollHeight; y += 500) { window.scrollTo(0, y); await new Promise(r => setTimeout(r, 40)) } window.scrollTo(0, 0) })
  const pending = () => page.evaluate(() => [...document.images].filter(i => i.offsetWidth && !(i.complete && i.naturalWidth)).map(i => i.currentSrc || i.src))
  for (let i = 0; i < 60 && (await pending()).length; i++) await sleep(200)
  const stuck = await pending()
  if (stuck.length) throw new Error(`poze neîncărcate: ${stuck.slice(0, 3).join(' ')}`)
  await sleep(150) // galeria măsoară pozele fără dimensiuni
  return page.evaluate(() => [...document.images].filter(i => i.offsetWidth).flatMap(img => {
    const src = decodeURIComponent(img.currentSrc)
    const kind = /\/foto\/[^/]+\/(\w+)\.jpg/.exec(src)?.[1] ?? (/\/(admin|thumbnails)\//.test(src) ? 'poza' : null)
    if (!kind) return []
    let { offsetWidth: w, offsetHeight: h } = img
    const nat = img.naturalWidth / img.naturalHeight
    let side = 0, bottom = 0
    if (getComputedStyle(img).objectFit === 'cover') { if (w / h > nat) bottom = (1 - (nat / (w / h))) / 2; else side = (1 - (w / h) / nat) / 2 }
    // un părinte cu overflow ascuns poate tăia și el
    const r = img.getBoundingClientRect()
    for (let p = img.parentElement; p && p !== document.body; p = p.parentElement) if (getComputedStyle(p).overflow === 'hidden') bottom = Math.max(bottom, (r.bottom - p.getBoundingClientRect().bottom) / r.height)
    return [{ kind, w, bottom, side }]
  }))
}
async function checkPage(page, url, name, expectKinds) {
  await go(page, url)
  const crops = await visibleCrops(page)
  const bad = crops.filter(c => c.kind !== 'mini' && (c.bottom > 0.012 || c.side > 0.2))
  check(`${name}: semnul nu e tăiat`, crops.length > 0 && bad.length === 0 && expectKinds.every(k => crops.some(c => c.kind === k)), bad.length ? JSON.stringify(bad.slice(0, 3)) : `${crops.length} poze (${[...new Set(crops.map(c => c.kind))].join(', ')})`)
  await shot(page, name.replace(/\W+/g, '-'))
}

try {
  browser = await playwright[BROWSER].launch()
  const admin = await newPage(1440)
  await login(admin)

  step(`Știre din admin: copertă, ${N} de poze în galerie, poză în text`)
  await go(admin, '/admin/stiri/nou')
  await admin.locator('input[placeholder="Titlul articolului"]').fill('Hram din admin')
  await picker(admin, 'Folosește ca copertă').setInputFiles(photos[0].file)
  await admin.waitForFunction(() => document.querySelector('input[placeholder="https://..."]')?.value.includes('/admin/'), null, { timeout: 20000 })
  const cover = await admin.locator('input[placeholder="https://..."]').first().inputValue()
  const t0 = Date.now()
  await picker(admin, 'Adaugă în galerie').setInputFiles(photos.map(p => p.file))
  await admin.waitForFunction(n => document.querySelectorAll('.mg-item').length === n, N, { timeout: 45000 })
  check(`${N} de poze din admin`, true, `${((Date.now() - t0) / 1000).toFixed(1)} s, ${Math.round((Date.now() - t0) / N)} ms/poză (cu browser, bază și Storage locale)`)
  check('aceeași poză drept copertă și în galerie: un singur fișier', (await q(`SELECT count(*)::int n FROM "MediaAsset"`))[0].n === N)
  await admin.locator('.ProseMirror').click()
  await admin.keyboard.type('Text de probă.')
  await admin.getByRole('button', { name: '🖼️ Poză / video' }).click()
  await picker(admin, 'Inserează').setInputFiles(photos[2].file)
  await admin.waitForFunction(() => document.querySelector('.ProseMirror img'), null, { timeout: 20000 })
  await admin.locator('.ProseMirror img').click()
  check('editor: „Fără semn” apare la poza selectată', await admin.locator('[data-testid="sign-toggle"][data-signed="1"]').count() >= 1)
  await admin.locator('#published').check()
  await admin.getByRole('button', { name: 'Salvează articolul' }).click()
  await admin.waitForURL(/\/admin\/stiri\/(?!nou$)[^/]+$/, { timeout: 20000 })
  const art = (await q(`SELECT id, slug, "imageUrl", "contentRo" FROM "Article" WHERE "titleRo"='Hram din admin'`))[0]
  const items = async id => q(`SELECT id, url, "thumbnailUrl", width, height FROM "MediaItem" WHERE "entityType"='article' AND "entityId"=$1 ORDER BY "order"`, id)
  const gal = await items(art.id)
  const assets = await q(`SELECT * FROM "MediaAsset"`)
  check('toate pozele au semnul și originalul păstrat', assets.length === N && assets.every(a => a.signed && a.originalPath && fs.existsSync(path.join(ORIGINALS, a.originalPath))))
  check('ordinea din galerie = ordinea aleasă', gal.length === N && gal.every((m, i) => { const w = Number(m.url.match(/IMG_(\d+)/i)?.[1]); return w === 1000 + i }), gal[0]?.url.split('/').pop())
  check('coperta și poza din text sunt cele semnate', art.imageUrl === cover && (await asset(cover)).signed && /<img[^>]+\/admin\//.test(art.contentRo))
  const publicFiles = [...storage.objects.values()]
  check('fișierele publice nu au EXIF/GPS', (await Promise.all(publicFiles.map(o => sharp(o.body).metadata()))).every(m => !m.exif), `${publicFiles.length} fișiere`)

  step('„Fără semn” pentru o poză din galeria salvată')
  await admin.locator('.mg-item [data-testid="sign-toggle"]').nth(3).waitFor({ timeout: 10000 })
  await admin.locator('.mg-item [data-testid="sign-toggle"]').nth(3).click()
  await admin.locator('.mg-item').nth(3).locator('[data-signed="0"]').waitFor({ timeout: 15000 })
  await shot(admin, 'admin-galerie')
  const after = await items(art.id)
  check('adresă nouă, salvată în galerie, fără semn; restul neatinse', after[3].url !== gal[3].url && !(await asset(after[3].url)).signed && after.filter((m, i) => m.url !== gal[i].url).length === 1)
  check('fișierul vechi rămâne valabil', !!object(gal[3].url))

  step('Copertă de carte (fără semn) și comutatoarele din admin')
  await go(admin, '/admin/carti')
  await admin.getByRole('button', { name: '+ Carte nouă' }).click()
  await picker(admin, 'Folosește ca copertă').setInputFiles(photos[4].file)
  const bookInput = admin.locator('input[placeholder="https://..."]').first()
  await admin.waitForFunction(() => document.querySelector('input[placeholder="https://..."]')?.value.includes('/admin/'), null, { timeout: 20000 })
  const bookAsset = await asset(await bookInput.inputValue())
  check('coperta de carte: fără semn, deși aceeași poză are semn în galerie', bookAsset.collection === 'book-cover' && !bookAsset.signed)
  await go(admin, '/admin/semn-poze')
  await admin.getByTestId('sign-bookCover').check()
  await admin.getByText('Salvat.').waitFor({ timeout: 10000 })
  await shot(admin, 'admin-setari')
  await admin.reload()
  await admin.getByTestId('sign-bookCover').waitFor()
  check('comutatorul se păstrează după reîncărcare', await admin.getByTestId('sign-bookCover').isChecked() && await admin.getByTestId('sign-enabled').isChecked())

  step(`Știre din „telefon” (/admin/mobil): ${N} de poze`)
  const phone = await newPage(390, true, true)
  await login(phone)
  await go(phone, '/admin/mobil')
  await phone.getByTestId('new-stire').click()
  await phone.waitForURL(/ciorna=/, { timeout: 15000 })
  await phone.getByTestId('title').fill('Hram de pe telefon')
  await phone.getByTestId('text').fill('Text de probă.')
  await phone.getByTestId('step-2').click()
  const t1 = Date.now()
  await phone.getByTestId('file-input').setInputFiles(photos.map(p => p.file))
  await phone.waitForFunction(n => { const r = [...document.querySelectorAll('[data-testid="photo"]')]; return r.length === n && r.every(x => x.dataset.status === 'done') }, N, { timeout: 45000 })
  check(`${N} de poze de pe telefon`, true, `${((Date.now() - t1) / 1000).toFixed(1)} s, ${Math.round((Date.now() - t1) / N)} ms/poză`)
  const names = await phone.getByTestId('photo').evaluateAll(els => els.map(e => e.querySelector('.m-sub').textContent.replace(/^\d+\.\s*(★ Copertă · )?/, '')))
  check('ordinea = data fotografierii', JSON.stringify(names) === JSON.stringify(byDate))
  const row = i => phone.getByTestId('photo').nth(i)
  await row(1).getByTestId('sign').click()
  await phone.waitForFunction(() => document.querySelectorAll('[data-testid="photo"]')[1].querySelector('[data-testid="sign"]').getAttribute('aria-pressed') === 'false', null, { timeout: 15000 })
  const [rw, rh] = [await row(2).getAttribute('data-w'), await row(2).getAttribute('data-h')]
  await row(2).getByTestId('rotate').click()
  await phone.waitForFunction(([w, h]) => { const r = document.querySelectorAll('[data-testid="photo"]')[2]; return r.dataset.w === h && r.dataset.h === w }, [rw, rh], { timeout: 15000 })
  await shot(phone, 'telefon-poze')
  await sleep(600)
  await phone.getByTestId('next').click()
  await phone.getByTestId('publish-now').click()
  await phone.getByTestId('confirm-publish').click()
  await phone.getByTestId('publish-result').waitFor({ timeout: 30000 })
  const mob = (await q(`SELECT id, slug, "imageUrl" FROM "Article" WHERE "titleRo"='Hram de pe telefon'`))[0]
  const mobItems = await items(mob.id)
  const mobAssets = await Promise.all(mobItems.map(m => asset(m.url)))
  check('publicate: toate cu semn, în afară de cea aleasă „fără semn”', mobItems.length === N && mobAssets.every((a, i) => a?.signed === (i !== 1)))
  check('poza rotită: refăcută din original, cu semn', mobAssets[2].rotation === 90 && mobAssets[2].signed)
  check('data fotografierii e în registru', mobAssets.every((a, i) => i === 0 || +new Date(a.takenAt) >= +new Date(mobAssets[i - 1].takenAt)))
  const originals = fs.readdirSync(ORIGINALS, { recursive: true, withFileTypes: true }).filter(f => f.isFile() && !f.parentPath.endsWith('derivate'))
  check('originalele nu se dublează între admin și telefon', originals.length === N, `${originals.length} fișiere`)

  step('Paginile publice, 390 px și 1440 px')
  await Promise.all([[390, true], [1440, false]].map(async ([w, mobile]) => {
    const page = await newPage(w, mobile)
    await checkPage(page, '/', `Acasă ${w}`, ['card'])
    await checkPage(page, '/stiri', `Știri ${w}`, ['card'])
    await checkPage(page, `/stiri/${art.slug}`, `Știre admin ${w}`, ['poza'])
    await checkPage(page, `/stiri/${mob.slug}`, `Știre telefon ${w}`, ['poza'])
    const srcs = await page.getByTestId('public-gallery').locator('img').evaluateAll(els => els.map(e => e.src))
    check(`Știre telefon ${w}: ordinea publică = ordinea din galerie`, JSON.stringify(srcs) === JSON.stringify(mobItems.map(m => m.thumbnailUrl ?? m.url)))
    await page.getByTestId('public-gallery').locator('button.pg-item').first().click()
    await page.getByRole('button', { name: 'Fotografie următoare' }).waitFor()
    await sleep(400)
    const lb = await page.evaluate(() => { const i = [...document.images].find(x => getComputedStyle(x).objectFit === 'contain' && x.closest('[style*="z-index: 1000"]')); const r = i.getBoundingClientRect(); return { src: i.src, inside: r.bottom <= innerHeight && r.right <= innerWidth + 1 } })
    check(`Lightbox ${w}: poza mare, întreagă pe ecran`, lb.src === mobItems[0].url && lb.inside)
    await shot(page, `lightbox-${w}`)
  }))

  step('Open Graph, originale private, fără erori')
  const html = await (await fetch(`${BASE}/stiri/${art.slug}`)).text()
  const og = html.match(/property="og:image" content="([^"]+)"/)?.[1] ?? ''
  const ogRes = await fetch(`${BASE}${new URL(og).pathname}`)
  const ogMeta = await sharp(Buffer.from(await ogRes.arrayBuffer())).metadata()
  check('og:image: 1200×630 JPEG, cu semnul pus după decupare', /\/foto\/[^/]+\/og\.jpg$/.test(og) && ogMeta.width === 1200 && ogMeta.height === 630 && ogMeta.format === 'jpeg' && /immutable/.test(ogRes.headers.get('cache-control') ?? ''), og)
  const rel = assets[0].originalPath
  const tries = [`/${rel}`, `/originale/${rel}`, `/parohie-originale/${rel}`, `/foto/${assets[0].id}/${path.basename(rel)}`, `/foto/${assets[0].id}/..%2f..%2f${encodeURIComponent(rel)}`, `/_next/static/..%2f..%2f${encodeURIComponent(rel)}`]
  const got = await Promise.all(tries.map(async u => { const r = await fetch(`${BASE}${u}`); return { s: r.status, img: /image/.test(r.headers.get('content-type') ?? '') } }))
  check('originalele nu se pot descărca de pe site', got.every(r => !r.img && r.s >= 400), got.map(r => r.s).join(','))
  const anon = await Promise.all([['/api/admin/media/sign', 'POST'], ['/api/admin/sign-settings', 'GET'], ['/api/admin/sign-settings', 'PUT']].map(([u, method]) => fetch(`${BASE}${u}`, { method, ...(method === 'GET' ? {} : { body: '{}' }) })))
  check('rutele de admin cer autentificare', anon.every(r => r.status === 401), anon.map(r => r.status).join(','))
  check('nicio cerere eșuată (API, decupaje, next/image)', failedApi.length === 0, failedApi.slice(0, 4).join(' | '))
  check('fără erori în consolă', consoleErrors.length === 0, consoleErrors.slice(0, 4).join(' | '))
} catch (err) {
  check(`oprit: ${err.message.split('\n')[0]}`, false)
  console.log(err.stack?.split('\n').slice(0, 6).join('\n'))
  for (const [i, ctx] of [...(browser?.contexts() ?? []), persistentContext].filter(Boolean).entries()) for (const p of ctx.pages()) await shot(p, `eroare-${i}`)
  console.log('api:', failedApi.slice(-6).join(' | '), '\nconsolă:', consoleErrors.slice(-6).join(' | '))
  console.log(serverLog.slice(-15).join('').slice(-2000))
} finally {
  await persistentContext?.close()
  await browser?.close()
  web.kill()
  await storage.close()
  await server.stop()
  await pg.close()
  fs.rmSync(TMP, { recursive: true, force: true })
}
const failed = results.filter(r => !r.ok)
console.log(`\n[${BROWSER}] ${results.length - failed.length}/${results.length} verificări trecute. Capturi: ${SHOTS}`)
assert.equal(failed.length, 0)
process.exit(0)

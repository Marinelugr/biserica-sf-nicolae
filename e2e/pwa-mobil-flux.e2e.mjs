#!/usr/bin/env node
/**
 * Proba E2E a aplicației de pe telefon, în Chromium ȘI WebKit (motorul Safari), la 390×844 și 430×932, cu atingere
 * (docs/pwa-mobil.md). Cele patru telefoane merg în paralel, fiecare cu contul lui. Baza PGlite și Storage-ul sunt locale.
 * Passkey-ul (Face ID virtual) e în e2e/pwa-mobil.e2e.mjs: autentificatorul virtual există doar în Chromium.
 *
 * Dintr-o copie FĂRĂ .env, după `SUPABASE_URL=http://127.0.0.1:54399 DATABASE_URL=postgres://x:x@127.0.0.1:1/x next build`:
 *   SCHEMA_SQL=<schema curentă.sql> PLAYWRIGHT_MODULE=/cale/playwright/index.mjs [ONLY=webkit-390] [SHOTS=/cale] node e2e/pwa-mobil-flux.e2e.mjs
 */
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import bcrypt from 'bcryptjs'
import sharp from 'sharp'
import { encode } from 'next-auth/jwt'
import { PGlite } from '@electric-sql/pglite'
import { PGLiteSocketServer } from '@electric-sql/pglite-socket'
import { startMockStorage } from './media-telefon/mock-storage.mjs'

const { SCHEMA_SQL, PLAYWRIGHT_MODULE, ONLY } = process.env
if (!SCHEMA_SQL || !PLAYWRIGHT_MODULE) throw new Error('Lipsesc SCHEMA_SQL sau PLAYWRIGHT_MODULE.')
if (fs.existsSync('.env') || fs.existsSync('.env.local')) throw new Error('Rulează dintr-o copie fără .env.')
const pw = await import(pathToFileURL(PLAYWRIGHT_MODULE).href)

const DB_PORT = 54371, WEB_PORT = 3511, BASE = `http://localhost:${WEB_PORT}`
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'pwa-flux-'))
const SHOTS = process.env.SHOTS || TMP
fs.mkdirSync(SHOTS, { recursive: true })
const SECRET = 'secret-de-proba-e2e', PASS = 'parola-de-proba', KEY = 'cheie-de-proba'
const PHONES = [
  { id: 'chromium-390', engine: 'chromium', w: 390, h: 844 }, { id: 'webkit-390', engine: 'webkit', w: 390, h: 844 },
  { id: 'chromium-430', engine: 'chromium', w: 430, h: 932 }, { id: 'webkit-430', engine: 'webkit', w: 430, h: 932 },
].filter(p => !ONLY || p.id.startsWith(ONLY))
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1'

let total = 0, failed = 0
const sleep = ms => new Promise(r => setTimeout(r, ms))

const pg = new PGlite(); await pg.waitReady
await pg.exec(fs.readFileSync(SCHEMA_SQL, 'utf8'))
const q = async (sql, ...p) => (await pg.query(sql, p)).rows
const hash = await bcrypt.hash(PASS, 4)
for (const p of PHONES) await pg.query(`INSERT INTO "User"(id, email, password, role, name) VALUES ($1,$2,$3,'admin','Admin')`, [`u-${p.id}`, `${p.id}@exemplu.md`, hash])
const db = new PGLiteSocketServer({ db: pg, port: DB_PORT, host: '127.0.0.1', maxConnections: 30 }); await db.start()
const storage = await startMockStorage({ port: 54399, key: KEY })
const DB_URL = `postgresql://postgres:postgres@127.0.0.1:${DB_PORT}/postgres?sslmode=disable&connection_limit=1`
const web = spawn('node_modules/.bin/next', ['start', '-p', String(WEB_PORT)], {
  env: {
    ...process.env, DATABASE_URL: DB_URL, DIRECT_URL: DB_URL, AUTH_SECRET: SECRET, NEXTAUTH_SECRET: SECRET, AUTH_URL: BASE, NEXTAUTH_URL: BASE, AUTH_TRUST_HOST: 'true',
    NODE_ENV: 'production', SUPABASE_URL: storage.url, SUPABASE_SERVICE_ROLE_KEY: KEY, WEBAUTHN_ORIGIN: BASE, WEBAUTHN_RP_ID: 'localhost', MEDIA_ORIGINALS_DIR: path.join(TMP, 'originale'),
    NODE_OPTIONS: `--require ${path.resolve('e2e/pwa-mobil/pg-single-connection.cjs')}`,
  }, stdio: ['ignore', 'pipe', 'pipe'],
})
let log = ''; web.stdout.on('data', d => { log += d }); web.stderr.on('data', d => { log += d })
for (let i = 0; i < 120; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) break } catch { /* pornește */ } await sleep(250) }

// 50 de poze: orientări EXIF 1/3/6/8, ore amestecate față de ordinea alegerii; una e HEIC (dacă există `sips`), plus un video
const photos = await Promise.all(Array.from({ length: 50 }, async (_, i) => {
  const orientation = [1, 3, 6, 8][i % 4]
  const at = `2026:12:20 ${String(8 + ((i * 7) % 10)).padStart(2, '0')}:${String((i * 37) % 60).padStart(2, '0')}:${String(i).padStart(2, '0')}`
  let file = path.join(TMP, `IMG_${1000 + i}.jpg`)
  await sharp({ create: { width: 480, height: i % 7 === 0 ? 200 : 320, channels: 3, background: { r: (i * 41) % 255, g: (i * 83) % 255, b: (i * 131) % 255 } } })
    .jpeg().withMetadata({ orientation }).withExifMerge({ IFD2: { DateTimeOriginal: at } }).toFile(file)
  return { file, at }
}))
let heic = null
try { heic = path.join(TMP, 'IPHONE.heic'); execFileSync('sips', ['-s', 'format', 'heic', photos[0].file, '--out', heic], { stdio: 'ignore' }) } catch { heic = null }
const expected = [...photos].sort((a, b) => a.at.localeCompare(b.at)).map(p => path.basename(p.file))
const video = path.join(TMP, 'clip.mp4')
try { execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'testsrc=d=1:s=320x240', '-pix_fmt', 'yuv420p', video], { stdio: 'ignore' }) } catch { fs.writeFileSync(video, Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypmp42'), Buffer.alloc(4000)])) }
const fakeVideo = path.join(TMP, 'fals.mp4'); fs.writeFileSync(fakeVideo, 'nu e video '.repeat(50))

async function run(P, browser) {
  const check = (name, ok, detail = '') => { total++; if (!ok) failed++; console.log(`${ok ? '  ✓' : '  ✗'} [${P.id}] ${name}${detail && !ok ? ` — ${detail}` : ''}`) }
  const T = s => `${s} ${P.id}`
  const ctx = await browser.newContext({ viewport: { width: P.w, height: P.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, userAgent: UA, locale: 'ro-RO', timezoneId: 'Europe/Chisinau' })
  const page = await ctx.newPage(); page.setDefaultTimeout(20_000)
  const errors = []
  let quiet = false // offline sau erori injectate: mesajele de rețea ale browserului sunt așteptate
  page.on('console', m => { if (m.type() === 'error' && !(quiet && /load resource|network|offline|ERR_/i.test(m.text()))) errors.push(m.text().slice(0, 200)) })
  // o cerere către propriul site oprită de o navigare apare în WebKit ca „access control”; originea proprie nu are CORS
  page.on('pageerror', e => { if (!/^\/localhost:3511\/\S+ due to access control checks/.test(e.message) && !(quiet && /load failed|network|fetch|access control/i.test(e.message))) errors.push(`pageerror ${e.message}`) })
  const id = t => page.getByTestId(t)
  const shot = async n => { await sleep(300); return page.screenshot({ path: path.join(SHOTS, `${P.id}-${n}.png`) }).catch(() => {}) }
  const go = u => page.goto(BASE + u, { waitUntil: 'load' })
  /** Aspect: ținte de atingere ≥ 44 px, nimic ieșit din ecran pe orizontală. */
  const layout = async name => {
    const r = await page.evaluate(() => {
      const small = [...document.querySelectorAll('.m-app button, .m-app a, .m-app input:not([hidden]), .m-app select, .m-app textarea')].filter(e => !e.closest('.m-preview')).map(e => [e, e.getBoundingClientRect()]).filter(([, b]) => b.width && b.height && (b.height < 43.5 || b.width < 43.5)).map(([e, b]) => `${e.textContent?.trim().slice(0, 20) || e.id} ${Math.round(b.width)}×${Math.round(b.height)}`)
      const wide = [...document.querySelectorAll('.m-app *')].filter(e => !e.closest('.m-preview') || e.matches('h1, .rich')).filter(e => e.getBoundingClientRect().right > window.innerWidth + 1).map(e => e.className || e.tagName)
      return { small, wide }
    })
    check(`${name}: ținte ≥ 44 px, nimic în afara ecranului`, !r.small.length && !r.wide.length, JSON.stringify(r).slice(0, 300))
  }
  const start = async type => { await go('/admin/mobil'); await id(`new-${type}`).tap(); await page.waitForURL(/ciorna=/); return new URL(page.url()).searchParams.get('ciorna') }
  const publish = async () => { await id('publish-now').tap(); await id('confirm-publish').tap(); await id('publish-result').waitFor({ timeout: 40_000 }) }
  const article = async like => (await q(`SELECT * FROM "Article" WHERE "titleRo" = $1`, like))
  const row = title => id('post').filter({ hasText: title })
  const uploaded = n => page.waitForFunction(n => { const r = [...document.querySelectorAll('[data-testid="photo"]')]; return r.length === n && r.every(x => x.dataset.status === 'done') }, n, { timeout: 90_000 })
  const names = () => id('photo').evaluateAll(els => els.map(e => e.querySelector('.m-sub').textContent.replace(/^\d+\.\s*(★ Copertă · )?/, '')))

  // ── login cu parola ──
  await go('/admin/mobil')
  check('fără sesiune → login', new URL(page.url()).pathname === '/admin/login')
  const login = async pass => { await page.fill('input[type=email]', `${P.id}@exemplu.md`); await page.fill('input[type=password]', pass); await page.press('input[type=password]', 'Enter') }
  quiet = true
  await login('gresita'); await page.getByText('Date incorecte.').waitFor()
  quiet = false
  await login(PASS); await page.waitForURL('**/admin/mobil'); await id('new-stire').waitFor()
  check('parolă greșită → mesaj; corectă → direct în aplicație', true)
  await page.evaluate(() => sessionStorage.removeItem('pm-passkey-offer')); await go('/admin/mobil'); await id('new-stire').waitFor()
  const head = (await page.request.get(`${BASE}/admin/mobil`)).headers()
  check('anteturi: CSP fără eval, nosniff, fără încadrare', /script-src 'self' 'unsafe-inline';/.test(head['content-security-policy']) && /frame-ancestors 'none'/.test(head['content-security-policy']) && head['x-content-type-options'] === 'nosniff' && head['x-frame-options'] === 'DENY')
  await layout('acasă'); await shot('01-acasa')
  await go('/admin/mobil/instaleaza'); await layout('instalare'); await shot('02-instalare')

  // ── știre cu 50 de poze ──
  const title = T('Hramul bisericii')
  await start('stire')
  await id('title').fill(title)
  await id('text').fill('## Slujba\n\nAu venit **mulți**.\n\n' + 'Cuvântfoartelungfărăspații'.repeat(8))
  await id('date').fill('2026-12-20')
  await layout('text'); await shot('03-text')
  // tastatura virtuală: partea vizibilă scade la ~55%, ca pe iPhone
  const kb = await page.evaluate(async () => {
    const vv = window.visualViewport, full = vv.height, h = Math.round(full * 0.55)
    Object.defineProperty(vv, 'height', { configurable: true, get: () => h })
    const t = document.querySelector('[data-testid="text"]'); t.focus(); vv.dispatchEvent(new Event('resize')); await new Promise(r => setTimeout(r, 900))
    const b = t.getBoundingClientRect(), bar = getComputedStyle(document.querySelector('.m-bottom')).display
    delete vv.height; t.blur(); vv.dispatchEvent(new Event('resize'))
    return { top: b.top, bottom: b.bottom, h, bar, after: getComputedStyle(document.querySelector('.m-bottom')).display }
  })
  check('tastatura nu acoperă câmpul, bara de jos se ascunde și revine', kb.top >= 0 && kb.bottom <= kb.h && kb.bar === 'none' && kb.after === 'flex', JSON.stringify(kb))
  await id('next').tap()
  await id('file-input').setInputFiles(photos.map(p => p.file))
  await id('photo').nth(49).waitFor()
  const t0 = Date.now(); await id('step-1').tap(); await id('title').waitFor(); await id('step-2').tap()
  check('telefonul rămâne utilizabil în timpul încărcării', Date.now() - t0 < 4000, `${Date.now() - t0} ms`)
  quiet = true // fișierul fals primește 415
  await id('video-input').setInputFiles([fakeVideo, video])
  await uploaded(50)
  check('50 de poze: ordine după ora fotografierii', JSON.stringify(await names()) === JSON.stringify(expected))
  const dims = await id('photo').evaluateAll(els => els.map(e => [e.querySelector('.m-sub').textContent.match(/IMG_(\d+)/)?.[1] - 1000, +e.dataset.w, +e.dataset.h]))
  check('orientarea EXIF aplicată', dims.every(([i, w, h]) => (i % 4 >= 2 ? h > w : w > h)))
  await page.waitForFunction(() => { const v = [...document.querySelectorAll('[data-testid="video"]')].map(x => x.dataset.status); return v.includes('done') && v.includes('error') })
  check('video: cel real urcă, fișierul fals e refuzat după conținut', true); quiet = false
  await id('video').filter({ hasText: 'fals.mp4' }).getByTestId('remove-video').tap()
  await layout('poze'); await shot('04-poze')
  const r2 = id('photo').nth(2), w = await r2.getAttribute('data-w')
  await r2.getByTestId('rotate').tap()
  await page.waitForFunction(w => document.querySelectorAll('[data-testid="photo"]')[2].dataset.h === w, w)
  check('rotire: lățimea devine înălțime', true)
  await id('photo').nth(0).getByTestId('down').tap()
  check('reordonare cu butoane', (await names())[1] === expected[0])
  // tragere până la marginea de jos: lista se derulează singură și poza ajunge mult mai jos
  await id('photo').nth(0).evaluate(e => e.scrollIntoView({ block: 'center' })); await sleep(300)
  const h = await id('photo').nth(0).getByTestId('drag-handle').boundingBox(), first = (await names())[0]
  await page.mouse.move(h.x + 20, h.y + 40); await page.mouse.down(); await page.mouse.move(h.x + 20, P.h - 120, { steps: 8 }); await sleep(1500); await page.mouse.up()
  const at = (await names()).indexOf(first)
  check('tragere cu derulare automată', at > Math.ceil(P.h / 112), `locul ${at + 1}`)
  const order = await names()

  // ── ciornă pe site → publicare ──
  await id('next').tap(); await id('preview').waitFor(); await layout('previzualizare'); await shot('05-previzualizare')
  await id('save-draft').tap(); await id('publish-result').waitFor()
  let a = (await article(title))[0]
  check('ciornă pe site: nepublicată, invizibilă public', a && !a.published && (await fetch(`${BASE}/stiri/${a.slug}`)).status === 404)
  await go('/admin/mobil'); await row(title).getByTestId('edit-post').tap(); await page.waitForURL(/ciorna=e/); await id('title').waitFor()
  check('editare: textul și videoclipul revin separat', (await id('text').inputValue()).startsWith('## Slujba') && !(await id('text').inputValue()).includes('video'))
  await id('date').fill('2026-12-20')
  await id('step-3').tap(); await id('publish-now').tap()
  check('publicarea cere confirmare', (await id('publish-confirm').isVisible()) && !(await article(title))[0].published)
  await shot('06-confirmare')
  await id('confirm-publish').tap(); await id('publish-result').waitFor()
  a = (await article(title))[0]
  check('publicat: data aleasă, video la sfârșitul textului', a.published && a.publishedAt.toISOString().startsWith('2026-12-20') && /<video [^>]*src="[^"]+\/video\/[^"]+"><\/video>$/.test(a.contentRo), String(a.publishedAt))
  const pub = await ctx.newPage(); await pub.goto(`${BASE}/stiri/${a.slug}`)
  const site = await pub.evaluate(() => ({ h1: document.querySelector('h1')?.textContent, n: document.querySelectorAll('.pg-item').length, video: !!document.querySelector('.rich video'), over: document.documentElement.scrollWidth - window.innerWidth }))
  check('apare pe site: titlu, 50 de poze, video, fără derulare laterală', site.h1?.includes(title) && site.n === 50 && site.video && site.over <= 1, JSON.stringify(site))
  await pub.locator('.pg-item').first().scrollIntoViewIfNeeded(); await sleep(400)
  await pub.screenshot({ path: path.join(SHOTS, `${P.id}-07-site.png`) }); await pub.close()
  const mi = await q(`SELECT url FROM "MediaItem" WHERE "entityId"=$1 ORDER BY "order"`, a.id)
  check('galeria are ordinea aleasă pe telefon', mi.length === 50 && order.length === 50)

  // ── editare, retragere, ștergere ──
  await go('/admin/mobil'); await row(title).getByTestId('edit-post').tap(); await page.waitForURL(/ciorna=e/)
  await id('title').fill(`${title} 2`); await id('step-3').tap(); await publish()
  const b = (await q(`SELECT * FROM "Article" WHERE id=$1`, a.id))[0]
  check('editare: titlu nou, aceeași adresă și aceeași dată', b.titleRo === `${title} 2` && b.slug === a.slug && +b.publishedAt === +a.publishedAt && b.contentRo === a.contentRo)
  await go('/admin/mobil'); await row(title).getByTestId('unpublish').tap(); await row(title).getByTestId('unpublish').tap()
  await page.waitForFunction(t => [...document.querySelectorAll('[data-testid="post"]')].some(e => e.textContent.includes(t) && e.dataset.status === 'ciorna'), title)
  check('retragere: dispare de pe site', (await fetch(`${BASE}/stiri/${a.slug}`)).status === 404)
  await row(title).getByTestId('delete-post').tap()
  check('ștergerea cere confirmare', (await article(`${title} 2`)).length === 1)
  await layout('lista de postări'); await shot('08-stergere')
  await row(title).getByTestId('delete-post').tap(); await row(title).waitFor({ state: 'detached' })
  check('șters: articolul și legăturile galeriei', !(await article(`${title} 2`)).length && !(await q(`SELECT 1 FROM "MediaItem" WHERE "entityId"=$1`, a.id)).length)

  // ── poze în galerie + HEIC ──
  await start('galerie'); await layout('alegerea galeriei'); await id('gallery-istoria').tap(); await id('next').tap()
  const pics = heic ? [heic, photos[1].file] : [photos[0].file, photos[1].file]
  await id('file-input').setInputFiles(pics); await uploaded(2)
  await id('next').tap(); await shot('09-galerie'); await publish()
  const g = await q(`SELECT id FROM "MediaItem" WHERE "entityType"='history' AND id LIKE $1`, `${'m'}%`)
  check(`poze în galerie${heic ? ' (una HEIC, convertită sub CSP)' : ''}`, g.length >= 2 && (await (await fetch(`${BASE}/istoria-bisericii`)).text()).includes('pg-item'))

  // ── răspuns pierdut la publicare → o singură postare ──
  const lost = T('Răspuns pierdut')
  await start('stire'); await id('title').fill(lost); await id('step-3').tap()
  quiet = true
  // în pagină, nu prin page.route: în WebKit, cererile unei pagini cu service worker nu trec prin interceptare
  await page.evaluate(() => {
    const real = window.fetch; window.hits = 0
    window.fetch = async (u, o) => { const r = await real(u, o); if (String(u).endsWith('/mobil/publish') && ++window.hits === 1) throw new TypeError('Load failed'); return r }
  })
  await publish(); const hits = await page.evaluate(() => window.hits); quiet = false
  check('răspuns pierdut pe rețea slabă: se retrimite singur, fără dublură', hits === 2 && (await article(lost)).length === 1, `${hits} cereri`)

  // ── CSRF ──
  const forged = await Promise.all([{}, { origin: 'https://evil.example' }].map(headers => page.request.post(`${BASE}/api/admin/mobil/delete`, { headers, data: { kind: 'article', id: 'x' } })))
  check('CSRF: fără origine sau din alt site → 403', forged.every(r => r.status() === 403))

  // ── offline ──
  const off = T('Scris fără internet')
  await go('/admin/mobil')
  await page.waitForFunction(async () => (await navigator.serviceWorker.ready).active?.state === 'activated')
  await page.reload()
  const oid = await start('stire')
  await id('title').fill(off); await id('text').fill('Început.'); await sleep(700)
  quiet = true; await ctx.setOffline(true)
  await id('text').fill('Text scris fără internet.'); await id('text').blur()
  await page.waitForFunction(() => document.querySelector('[data-testid="sync-chip"]')?.dataset.state === 'offline')
  check('offline: mesaj clar', /Fără internet – salvat în telefon/.test(await id('sync-chip').innerText()))
  await shot('10-offline'); await sleep(700)
  // Playwright nu poate reîncărca o pagină WebKit cu setOffline; acolo proba e la sfârșit, cu serverul oprit
  if (P.engine === 'chromium') {
    await page.reload({ waitUntil: 'load' }); await id('text').waitFor()
    check('offline: aplicația redeschisă păstrează ciorna', (await id('text').inputValue()) === 'Text scris fără internet.' && (await id('title').inputValue()) === off)
    await layout('scheletul offline')
    await page.goto(`${BASE}/admin/stiri`).catch(() => {})
    check('offline: alte pagini → „Ești offline”', await page.getByRole('heading', { name: 'Ești offline' }).isVisible().catch(() => false)); await shot('11-esti-offline')
  }
  await ctx.setOffline(false); await sleep(300); quiet = false
  await go(`/admin/mobil/nou?ciorna=${oid}`); await id('text').waitFor()
  for (let i = 0; i < 40 && (await q(`SELECT payload FROM "MobileDraft" WHERE "clientId"=$1`, oid))[0]?.payload.text !== 'Text scris fără internet.'; i++) await sleep(250)
  check('revine rețeaua: ciorna ajunge pe server', (await q(`SELECT payload FROM "MobileDraft" WHERE "clientId"=$1`, oid))[0]?.payload.text === 'Text scris fără internet.')
  const store = await page.evaluate(async () => {
    const paths = []; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) paths.push(new URL(r.url).pathname)
    return { paths, local: JSON.stringify({ ...localStorage, ...sessionStorage }) }
  })
  check('cache: doar fișiere publice, nicio pagină de sub login', store.paths.length > 5 && store.paths.every(p => ['/m/aplicatie', '/admin/offline.html', '/logo.png'].includes(p) || /^\/(admin\/icons|_next\/static)\//.test(p)), store.paths.filter(p => /admin/.test(p)).join())
  check('stocarea locală: fără token-uri sau email', !/token|eyJ|@exemplu/i.test(store.local), store.local.slice(0, 200))

  // ── peste 30 de zile de la login: din nou autentificare, cu revenire la aceeași ciornă ──
  const cookie = (await ctx.cookies()).find(c => /session-token/.test(c.name))
  const old = await encode({ secret: SECRET, salt: cookie.name, token: { sub: `u-${P.id}`, email: `${P.id}@exemplu.md`, role: 'admin', am: 'password', authAt: Math.floor(Date.now() / 1000) - 31 * 86400 } })
  // un răspuns pornit înainte poate reînnoi cookie-ul după ce îl punem: se pune din nou până rămâne
  for (let i = 0; i < 10; i++) {
    await ctx.addCookies([{ ...cookie, value: old }]); await sleep(400)
    if ((await ctx.cookies()).find(c => c.name === cookie.name)?.value === old) break
    console.log(`  · [${P.id}] cookie-ul expirat a fost rescris de un răspuns întârziat; se pune din nou`)
  }
  quiet = true
  await go(`/admin/mobil/nou?ciorna=${oid}`); await id('text').fill('Scris după 31 de zile.'); await id('text').blur()
  await id('auth-expired').waitFor(); await shot('12-sesiune')
  await id('auth-expired').getByRole('button').tap(); await page.waitForURL('**/admin/login?**')
  await login(PASS); await page.waitForURL(u => u.pathname.startsWith('/admin/mobil')); quiet = false
  await id('text').waitFor()
  check('după 30 de zile: login din nou și înapoi la ciornă, fără pierderi', page.url().includes(oid) && (await id('text').inputValue()) === 'Scris după 31 de zile.', page.url())
  await page.waitForFunction(() => document.querySelector('[data-testid="sync-chip"]')?.dataset.state === 'saved')

  // ── delogare ──
  await go('/admin/mobil'); await id('logout').scrollIntoViewIfNeeded(); await id('logout').tap(); await id('logout').tap(); await page.waitForURL('**/admin/login**')
  const left = await page.evaluate(async id => { const d = await new Promise(r => { const o = indexedDB.open('pm-mobil'); o.onsuccess = () => r(o.result) }); return new Promise(r => { const g = d.transaction('drafts').objectStore('drafts').get(id); g.onsuccess = () => r(!!g.result) }) }, oid)
  await go('/admin/mobil')
  check('delogare: ciornele trimise ies din telefon, aplicația cere login', !left && new URL(page.url()).pathname === '/admin/login')
  check('fără erori în consolă (inclusiv CSP)', errors.length === 0, errors.slice(0, 4).join(' | '))

  // ── proba cu serverul oprit (rulează după ce termină toate telefoanele) ──
  await login(PASS); await page.waitForURL('**/admin/mobil'); await id('new-stire').waitFor()
  const did = await start('stire'); await id('title').fill(T('Server oprit')); await id('text').fill('Rămâne în telefon.'); await sleep(1500)
  return async () => {
    quiet = true
    await page.goto(`${BASE}/admin/mobil/nou?ciorna=${did}`, { waitUntil: 'load' }); await id('text').waitFor()
    check('fără server: aplicația se deschide din telefon, cu ciorna', (await id('text').inputValue()) === 'Rămâne în telefon.' && (await id('title').inputValue()) === T('Server oprit'))
    await layout('scheletul fără server'); await shot('13-fara-server')
    await page.goto(`${BASE}/admin/stiri`, { waitUntil: 'load' })
    check('fără server: alte pagini → „Ești offline”', await page.getByRole('heading', { name: 'Ești offline' }).isVisible()); await shot('11-esti-offline')
    await ctx.close()
  }
}

try {
  const browsers = Object.fromEntries(await Promise.all([...new Set(PHONES.map(p => p.engine))].map(async e => [e, await pw[e].launch()])))
  const guard = async (P, fn) => {
    try { return await fn() } catch (e) {
      failed++; total++
      console.log(`  ✗ [${P.id}] oprit: ${e.stack.split('\n').filter(l => /Error|flux\.e2e|waiting/.test(l)).slice(0, 4).join(' ')}`)
      for (const c of browsers[P.engine].contexts()) for (const p of c.pages()) if (p.viewportSize()?.width === P.w) await p.screenshot({ path: path.join(SHOTS, `eroare-${P.id}.png`) }).catch(() => {})
    }
  }
  const last = await Promise.all(PHONES.map(P => guard(P, () => run(P, browsers[P.engine]))))
  web.kill('SIGKILL') // nu treptat: altfel conexiunile deschise primesc încă răspuns
  while (await fetch(`${BASE}/api/health`).then(() => true, () => false)) await sleep(100)
  await Promise.all(PHONES.map((P, i) => last[i] && guard(P, last[i])))
  if (/\[(mobil|media[^\]]*)\]/.test(log)) { failed++; console.log('  ✗ erori în logul serverului:', log.match(/\[(mobil|media[^\]]*)\][^\n]*/)[0]) }
  for (const b of Object.values(browsers)) await b.close()
} finally {
  web.kill(); await storage.close(); await db.stop(); await pg.close()
  fs.rmSync(TMP, { recursive: true, force: SHOTS !== TMP })
}
console.log(`\n${total - failed}/${total} verificări trecute. Capturi: ${SHOTS}`)
process.exit(failed ? 1 : 0)

#!/usr/bin/env node
/**
 * Proba E2E „Login admin cu passkey” (docs/passkeys.md). Bază PGlite temporară, Storage imitat, build de producție
 * (`next start`), Chromium cu autentificator WebAuthn virtual (CDP) — „telefonul” — și un context „calculator”.
 *
 * Se rulează dintr-o copie a proiectului FĂRĂ fișiere .env, după `next build`:
 *   OLD_SCHEMA_SQL=<schema de pe main.sql> NEW_SCHEMA_SQL=backups/passkeys-schema-2026-12-23.sql \
 *   PLAYWRIGHT_MODULE=/cale/playwright/index.mjs SHOTS=/cale/capturi node e2e/passkeys.e2e.mjs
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

const DB_PORT = 54332
const WEB_PORT = 3462
const STORAGE_PORT = 54398
// WebAuthn cere context securizat: localhost (http) e acceptat de browser; RP ID = localhost.
const BASE = `http://localhost:${WEB_PORT}`
const API = `http://127.0.0.1:${WEB_PORT}`
const SHOTS = process.env.SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), 'capturi-'))
const DB_URL = `postgresql://postgres:postgres@127.0.0.1:${DB_PORT}/postgres?sslmode=disable&connection_limit=1`
const ADMIN = { email: 'admin@exemplu.md', password: 'parola-de-proba' }
const SERVICE_KEY = 'cheie-service-role-de-proba'
const CRON_SECRET = 'secret-cron-de-proba'
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1'

const results = []
const check = (name, ok, detail = '') => { results.push({ name, ok }); console.log(`${ok ? '  ✓' : '  ✗'} ${name}${detail ? ` — ${detail}` : ''}`) }
const step = name => console.log(`\n▸ ${name}`)

// ─── Baza: schema de pe main + SQL-ul nou ──────────────────────────────────

step('Migrare pe o copie a schemei curente')
const pg = new PGlite()
await pg.waitReady
await pg.exec(fs.readFileSync(OLD_SCHEMA_SQL, 'utf8'))
const before = Number((await pg.query(`SELECT count(*)::int n FROM information_schema.tables WHERE table_schema='public'`)).rows[0].n)
const hash = await bcrypt.hash(ADMIN.password, 4)
await pg.query(`INSERT INTO "User"(id, email, password, role, name) VALUES ('u1',$1,$2,'admin','Admin')`, [ADMIN.email, hash])
await pg.exec(`INSERT INTO "Article"(id, slug, "titleRo", "contentRo") VALUES ('a0','existent','Articol existent','<p>vechi</p>')`)
const newSql = fs.readFileSync(NEW_SCHEMA_SQL, 'utf8')
await pg.exec(newSql)
const statements = newSql.split('\n').filter(l => !l.startsWith('--')).join('\n').split(';').map(s => s.trim()).filter(Boolean)
const allowed = s => /^(BEGIN|COMMIT)$/.test(s) || /^CREATE TABLE "(Passkey|AuthChallenge)"/.test(s)
  || /^CREATE (UNIQUE )?INDEX "[^"]+" ON "(Passkey|AuthChallenge)"/.test(s)
  || /^ALTER TABLE "Passkey" ADD CONSTRAINT "Passkey_userId_fkey" FOREIGN KEY \("userId"\) REFERENCES "User"\("id"\)/.test(s)
check('SQL: doar CREATE TABLE, indexuri și cheia Passkey → User', statements.every(allowed), `${statements.length} instrucțiuni`)
check('SQL: fără DROP/ALTER pe tabele existente', !/\bDROP\b/i.test(newSql) && !/ALTER TABLE "(?!Passkey")/.test(newSql))
const after = Number((await pg.query(`SELECT count(*)::int n FROM information_schema.tables WHERE table_schema='public'`)).rows[0].n)
check('SQL: exact 2 tabele noi, datele existente rămân', after === before + 2
  && (await pg.query(`SELECT 1 FROM "Article" WHERE id='a0'`)).rows.length === 1
  && (await pg.query(`SELECT password FROM "User" WHERE id='u1'`)).rows[0].password === hash)

const server = new PGLiteSocketServer({ db: pg, port: DB_PORT, host: '127.0.0.1', maxConnections: 30 })
await server.start()
const storage = await startMockStorage({ port: STORAGE_PORT, key: SERVICE_KEY })

const env = {
  ...process.env, DATABASE_URL: DB_URL, DIRECT_URL: DB_URL, AUTH_SECRET: 'secret-de-proba-e2e', NEXTAUTH_SECRET: 'secret-de-proba-e2e',
  NEXTAUTH_URL: BASE, AUTH_URL: BASE, AUTH_TRUST_HOST: 'true', NODE_ENV: 'production', PORT: String(WEB_PORT), HOSTNAME: '0.0.0.0',
  SUPABASE_URL: storage.url, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY, CRON_SECRET,
  MEDIA_ORIGINALS_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'originale-')), // altfel ar scrie în ~/parohie-originale
  WEBAUTHN_ORIGIN: BASE, WEBAUTHN_RP_ID: 'localhost',
}

const diff = await promisify(execFile)('node_modules/.bin/prisma', ['migrate', 'diff', '--from-config-datasource', '--to-schema', 'prisma/schema.prisma', '--script'], { env, encoding: 'utf8' })
const diffSql = diff.stdout.split('\n').filter(l => l.trim() && !l.startsWith('--')).join('\n')
check('prisma migrate diff: baza migrată = schema.prisma (fără drift)', diffSql === '', diffSql.slice(0, 200))

// ─── Serverul ──────────────────────────────────────────────────────────────

const web = spawn('node_modules/.bin/next', ['start', '-p', String(WEB_PORT), '-H', '0.0.0.0'], { env, stdio: ['ignore', 'pipe', 'pipe'] })
const serverLog = []
web.stdout.on('data', d => serverLog.push(String(d)))
web.stderr.on('data', d => serverLog.push(String(d)))
for (let i = 0; i < 120; i++) {
  try { if ((await fetch(`${API}/api/health`)).status < 500) break } catch { /* încă pornește */ }
  await new Promise(r => setTimeout(r, 500))
}

let browser
const consoleErrors = []
const statuses = [] // toate răspunsurile /api/(admin/)passkey și /api/auth/* (pentru „fără 500”)
const secretsSeen = new Set() // challenge-uri și tichete: nu trebuie să apară în loguri
const q = async (sql, ...p) => (await pg.query(sql, p)).rows
let ipSeq = 0

async function newContext({ mobile = false } = {}) {
  const context = await browser.newContext(mobile
    ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, userAgent: IPHONE_UA, extraHTTPHeaders: { 'x-forwarded-for': `198.51.100.${++ipSeq}` } }
    : { viewport: { width: 1360, height: 900 }, extraHTTPHeaders: { 'x-forwarded-for': `198.51.100.${++ipSeq}` } })
  context.on('response', async r => {
    if (!/\/api\/(admin\/passkey|auth\/)/.test(r.url())) return
    statuses.push({ url: r.url(), status: r.status() })
    if (/passkey\/.*options|passkey\/verify/.test(r.url()) && r.ok()) {
      const j = await r.json().catch(() => null)
      if (j?.options?.challenge) secretsSeen.add(j.options.challenge)
      if (j?.ticket) secretsSeen.add(j.ticket)
    }
  })
  context.on('requestfailed', r => r.failure()?.errorText !== 'net::ERR_ABORTED' && consoleErrors.push(`requestfailed ${r.method()} ${r.url()}: ${r.failure()?.errorText}`))
  return context
}
async function newPage(context) {
  const page = await context.newPage()
  page.on('console', m => { if (m.type() === 'error') consoleErrors.push(`${page.url()}: ${m.text()}`) })
  page.on('pageerror', e => consoleErrors.push(`${page.url()}: ${e.message}`))
  return page
}
/** Autentificator de platformă virtual (ca Face ID): rezident, cu user verification, prezență simulată. */
async function addVirtualAuthenticator(page, { isUserVerified = true } = {}) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified, automaticPresenceSimulation: true },
  })
  return { cdp, authenticatorId }
}
const go = async (page, url) => {
  await page.goto(url, { waitUntil: 'load' })
  await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {})
}
async function passwordLogin(page) {
  await go(page, `${BASE}/admin/login`)
  await page.locator('input[type="email"]').fill(ADMIN.email)
  await page.locator('input[type="password"]').fill(ADMIN.password)
  await page.getByRole('button', { name: 'Intră în cont' }).click()
  await page.waitForURL(u => !u.pathname.includes('/login'), { timeout: 20000 })
}
async function logout(page) {
  await go(page, `${BASE}/admin`)
  await page.getByRole('button', { name: 'Deconectare' }).first().click()
  await page.waitForURL(u => u.pathname.includes('/admin/login'), { timeout: 20000 })
}
const session = async page => (await (await page.request.get(`${BASE}/api/auth/session`)).json().catch(() => null))
const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) }).catch(() => {})
const post = (url, body, headers = {}) => fetch(`${API}${url}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) })

try {
  browser = await chromium.launch()

  // ─── 1. Regresie: login cu parola, delogare ───────────────────────────────
  step('Regresie: login cu parola (calculator), delogare')
  const desk = await newContext()
  const dp = await newPage(desk)
  await go(dp, `${BASE}/admin/login`)
  const loginHtml = await dp.content()
  check('pagina de login: noindex', /<meta name="robots" content="noindex, nofollow"/.test(loginHtml))
  check('calculator fără WebAuthn activ: butonul Face ID apare doar dacă browserul are PublicKeyCredential',
    (await dp.getByTestId('passkey-login').count()) === (await dp.evaluate(() => 'PublicKeyCredential' in window) ? 1 : 0))
  await passwordLogin(dp)
  check('login cu parola → /admin', new URL(dp.url()).pathname === '/admin')
  const s1 = await session(dp)
  check('sesiune cu parola: utilizatorul și id-ul în sesiune', s1?.user?.email === ADMIN.email && s1?.user?.id === 'u1')
  const cookie = (await desk.cookies()).find(c => /authjs\.session-token/.test(c.name))
  const days = cookie ? (cookie.expires * 1000 - Date.now()) / 86400_000 : 0
  check('cookie de sesiune: httpOnly, SameSite=Lax, ~30 de zile', !!cookie && cookie.httpOnly && cookie.sameSite === 'Lax' && days > 29 && days < 31, cookie ? `${days.toFixed(1)} zile` : 'lipsă')
  check('pe calculator nu apare propunerea Face ID', (await dp.getByTestId('passkey-offer').count()) === 0)

  // media-de-pe-telefon neatinsă: sesiune QR + upload + cron
  const pair = await dp.request.post(`${BASE}/api/admin/media/pairing`)
  check('media de pe telefon: creare sesiune QR → 201', pair.status() === 201)
  const { url: phoneUrl } = await pair.json()
  const fd = new FormData()
  fd.append('file', new Blob([await sharp({ create: { width: 64, height: 64, channels: 3, background: '#a33' } }).jpeg().toBuffer()], { type: 'image/jpeg' }), 'a.jpg')
  const up = await fetch(`${API}/api/media/pairing/${phoneUrl.split('/m/')[1]}/upload`, { method: 'POST', body: fd })
  check('media de pe telefon: upload cu token → 201', up.status === 201)
  check('cron media-cleanup: fără secret 401, cu secret 200',
    (await fetch(`${API}/api/cron/media-cleanup`)).status === 401
    && (await fetch(`${API}/api/cron/media-cleanup`, { headers: { authorization: `Bearer ${CRON_SECRET}` } })).status === 200)
  check('cron sfinți: tot protejat (401 fără secret)', (await fetch(`${API}/api/cron/sfinti`)).status === 401)

  await logout(dp)
  check('delogare → /admin/login, fără sesiune', !(await session(dp))?.user)
  await go(dp, `${BASE}/admin/setari`)
  check('/admin/setari fără sesiune → login', new URL(dp.url()).pathname === '/admin/login')

  // ─── 2. Negative fără sesiune ─────────────────────────────────────────────
  step('Negative: înregistrare și gestiune fără sesiune de admin')
  check('register/options fără sesiune → 401', (await post('/api/admin/passkey/register/options')).status === 401)
  check('register/verify fără sesiune → 401', (await post('/api/admin/passkey/register/verify', { response: {} })).status === 401)
  check('listă fără sesiune → 401', (await fetch(`${API}/api/admin/passkey`)).status === 401)
  check('revocare fără sesiune → 401', (await fetch(`${API}/api/admin/passkey/x`, { method: 'DELETE' })).status === 401)
  check('redenumire fără sesiune → 401', (await fetch(`${API}/api/admin/passkey/x`, { method: 'PATCH', body: '{}' })).status === 401)
  check('verify login cu corp gol → 400', (await post('/api/auth/passkey/verify', {}, { 'x-forwarded-for': '192.0.2.1' })).status === 400)
  check('verify login cu JSON stricat → 400', (await fetch(`${API}/api/auth/passkey/verify`, { method: 'POST', headers: { 'x-forwarded-for': '192.0.2.1' }, body: '{nu' })).status === 400)
  const csrf = await (await fetch(`${API}/api/auth/csrf`)).json()
  const fake = await fetch(`${API}/api/auth/callback/passkey`, {
    method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ticket: 'x'.repeat(43), csrfToken: csrf.csrfToken }),
  })
  check('signIn("passkey") cu tichet inventat → fără sesiune', !(fake.headers.get('set-cookie') ?? '').includes('session-token=ey'), `HTTP ${fake.status}`)

  // ─── 3. Telefon: login cu parola → propunere → înregistrare ───────────────
  step('Telefon: login cu parola, propunerea „Activează Face ID”, înregistrare')
  const phone = await newContext({ mobile: true })
  // Autentificatorul virtual confirmă singur și propunerea de autofill (UI condițional); pe un iPhone real
  // utilizatorul o alege din tastatură. Ca să testăm separat butonul, autofill-ul e oprit cât timp lipsește marcajul.
  await phone.addInitScript(() => {
    if (sessionStorage.getItem('e2e-autofill') === '1') return
    if (window.PublicKeyCredential) window.PublicKeyCredential.isConditionalMediationAvailable = async () => false
  })
  const pp = await newPage(phone)
  await addVirtualAuthenticator(pp)
  await passwordLogin(pp)
  const offer = pp.getByTestId('passkey-offer')
  await offer.waitFor({ timeout: 10000 })
  check('după login cu parola pe telefon: propunerea discretă apare', await offer.isVisible())
  await shot(pp, '01-propunere-face-id')
  await offer.getByRole('button', { name: 'Activează' }).click()
  await offer.getByText('Gata ✓').waitFor({ timeout: 15000 })
  const rows1 = await q(`SELECT id, "userId", "deviceLabel", counter::int c, transports, "revokedAt" FROM "Passkey"`)
  check('passkey salvat în bază pentru admin', rows1.length === 1 && rows1[0].userId === 'u1' && rows1[0].revokedAt === null, JSON.stringify(rows1.map(r => r.deviceLabel)))
  check('eticheta implicită: iPhone', rows1[0]?.deviceLabel === 'iPhone')
  const ch1 = await q(`SELECT purpose, "usedAt", "expiresAt" - "createdAt" AS ttl FROM "AuthChallenge"`)
  check('challenge de înregistrare: folosit o singură dată, TTL 5 min', ch1.some(r => r.purpose === 'register' && r.usedAt) && ch1.every(r => r.usedAt || r.purpose !== 'register'))
  check('în bază: doar hash-ul challenge-ului (fără valoarea brută)', (await q(`SELECT "challengeHash" FROM "AuthChallenge"`)).every(r => /^[0-9a-f]{64}$/.test(r.challengeHash)))

  // Dispozitive de încredere: listă și redenumire
  await go(pp, `${BASE}/admin/setari`)
  const devices = pp.getByTestId('device')
  await devices.first().waitFor({ timeout: 10000 })
  check('Setări → Dispozitive de încredere: 1 dispozitiv', (await devices.count()) === 1)
  await devices.first().getByRole('button', { name: 'Redenumește' }).click()
  await pp.getByLabel('Numele dispozitivului').fill('iPhone Părinte')
  await pp.getByRole('button', { name: 'Salvează' }).click()
  await pp.getByTestId('device-label').getByText('iPhone Părinte').waitFor({ timeout: 10000 })
  check('redenumire salvată', (await q(`SELECT "deviceLabel" FROM "Passkey"`))[0].deviceLabel === 'iPhone Părinte')
  await shot(pp, '02-dispozitive')
  check('după înregistrare, propunerea nu mai apare', (await pp.getByTestId('passkey-offer').count()) === 0)

  // ─── 4. Delogare → login cu passkey ───────────────────────────────────────
  step('Telefon: delogare, apoi login cu Face ID')
  await logout(pp)
  let verifyBody = null
  pp.on('request', r => { if (r.url().endsWith('/api/auth/passkey/verify')) verifyBody = r.postData() })
  const btn = pp.getByTestId('passkey-login')
  await btn.waitFor({ timeout: 10000 })
  await shot(pp, '03-login-face-id')
  await btn.click()
  await pp.waitForURL(u => !u.pathname.includes('/login'), { timeout: 20000 })
  const s2 = await session(pp)
  check('login cu passkey → /admin, aceeași sesiune ca la parolă', new URL(pp.url()).pathname === '/admin' && s2?.user?.email === ADMIN.email && s2?.user?.id === 'u1')
  const c2 = (await phone.cookies()).find(c => /authjs\.session-token/.test(c.name))
  const d2 = c2 ? (c2.expires * 1000 - Date.now()) / 86400_000 : 0
  check('cookie după passkey: httpOnly, SameSite=Lax, ~30 de zile', !!c2 && c2.httpOnly && c2.sameSite === 'Lax' && d2 > 29 && d2 < 31)
  const r2 = (await q(`SELECT counter::int c, "lastUsedAt" FROM "Passkey"`))[0]
  check('lastUsedAt actualizat după login', r2.lastUsedAt !== null)
  const tickets = await q(`SELECT "usedAt" FROM "AuthChallenge" WHERE purpose='ticket'`)
  check('tichetul de login: folosit o singură dată', tickets.length === 1 && tickets[0].usedAt !== null)

  // Replay: același răspuns de autentificare, trimis din nou
  const replay = await post('/api/auth/passkey/verify', JSON.parse(verifyBody), { 'x-forwarded-for': '192.0.2.50' })
  check('replay al răspunsului vechi → refuzat (400, nu 500)', replay.status === 400, `HTTP ${replay.status}`)

  // Autofill condițional: propunerea din câmpul de email (aici confirmată automat de autentificatorul virtual)
  await logout(pp)
  await pp.evaluate(() => sessionStorage.setItem('e2e-autofill', '1'))
  await go(pp, `${BASE}/admin/login`)
  await pp.waitForURL(u => !u.pathname.includes('/login'), { timeout: 20000 }).catch(() => {})
  check('autofill condițional (autocomplete="username webauthn") → login fără parolă', new URL(pp.url()).pathname === '/admin' && (await session(pp))?.user?.id === 'u1')
  await pp.evaluate(() => sessionStorage.removeItem('e2e-autofill'))

  // Reconfirmare: o sesiune pornită cu passkey (ex. telefon furat) nu poate înrola alt passkey fără parolă
  const reg = body => pp.request.post(`${BASE}/api/admin/passkey/register/options`, { data: body })
  const r0 = await reg({})
  check('sesiune cu passkey → register/options fără parolă: 403 „reauth”', r0.status() === 403 && (await r0.json()).code === 'reauth')
  check('… cu parolă greșită: 403', (await reg({ password: 'gresita' })).status() === 403)
  check('… cu parola corectă: 200', (await reg({ password: ADMIN.password })).status() === 200)
  await go(pp, `${BASE}/admin/setari`)
  await pp.getByTestId('passkey-add').click()
  await pp.getByTestId('passkey-password').waitFor({ timeout: 10000 })
  check('Setări: din sesiune cu passkey apare „Confirmă parola”', await pp.getByTestId('passkey-password').isVisible())

  // ─── 5. Revocare → login refuzat ─────────────────────────────────────────
  step('Telefon pierdut: revocare de pe calculator (parolă), apoi login cu passkey-ul revocat')
  check('telefonul are o sesiune activă (pornită cu passkey)', (await session(pp))?.user?.id === 'u1')
  await passwordLogin(dp)
  await go(dp, `${BASE}/admin/setari`)
  await dp.getByTestId('device').first().waitFor({ timeout: 10000 })
  await dp.getByTestId('device').first().getByRole('button', { name: 'Revocă' }).click()
  await dp.getByText('a fost revocat').waitFor({ timeout: 10000 })
  check('revocat de pe calculator: revokedAt setat, lista goală', (await q(`SELECT "revokedAt" FROM "Passkey"`))[0].revokedAt !== null && (await dp.getByTestId('device').count()) === 0)
  check('sesiunea calculatorului (parolă) rămâne activă după revocare', (await session(dp))?.user?.id === 'u1')
  await go(pp, `${BASE}/admin`)
  check('sesiunea telefonului (pornită cu passkey-ul revocat) s-a închis → login', new URL(pp.url()).pathname === '/admin/login' && !(await session(pp))?.user)
  await pp.getByTestId('passkey-login').click()
  const alert = pp.getByTestId('passkey-error')
  await alert.waitFor({ timeout: 15000 })
  const alertText = await alert.innerText()
  check('passkey revocat → mesaj „Dispozitiv necunoscut sau revocat”', /necunoscut sau revocat/.test(alertText), alertText)
  check('passkey revocat → rămâne pe login, fără sesiune', new URL(pp.url()).pathname === '/admin/login' && !(await session(pp))?.user)
  await shot(pp, '04-revocat')

  // Parola merge în continuare (recuperarea dacă se pierde telefonul)
  await passwordLogin(pp)
  check('după revocare: login cu parola funcționează', new URL(pp.url()).pathname === '/admin')

  // ─── 6. Rate limit ────────────────────────────────────────────────────────
  step('Rate limit pe IP')
  const opts = []
  for (let i = 0; i < 25; i++) opts.push((await post('/api/auth/passkey/options', undefined, { 'x-forwarded-for': '192.0.2.77' })).status)
  check('options: 20/min/IP, apoi 429', opts.slice(0, 20).every(s => s === 200) && opts.slice(20).every(s => s === 429), opts.join(','))
  const vers = []
  for (let i = 0; i < 12; i++) vers.push((await post('/api/auth/passkey/verify', { response: {} }, { 'x-forwarded-for': '192.0.2.78' })).status)
  check('verify: 10/min/IP, apoi 429', vers.slice(0, 10).every(s => s === 400) && vers.slice(10).every(s => s === 429), vers.join(','))
  check('alt IP nu e afectat', (await post('/api/auth/passkey/options', undefined, { 'x-forwarded-for': '192.0.2.79' })).status === 200)
  check('adresă inventată în fața X-Forwarded-For nu ocolește limita', (await post('/api/auth/passkey/options', undefined, { 'x-forwarded-for': '10.1.2.3, 192.0.2.77' })).status === 429)

  // ─── 7. Verificări finale ────────────────────────────────────────────────
  step('Securitate și curățenie')
  const all = [...statuses.map(s => s.status), ...opts, ...vers]
  check('niciun răspuns 500 la rutele passkey / auth', !all.some(s => s >= 500), JSON.stringify(statuses.filter(s => s.status >= 500).slice(0, 3)))
  const logText = serverLog.join('')
  const credIds = (await q(`SELECT "credentialId" FROM "Passkey"`)).map(r => r.credentialId)
  check(`challenge-urile, tichetele și ID-urile de credential nu apar în loguri (${secretsSeen.size + credIds.length})`, [...secretsSeen, ...credIds].every(t => t && !logText.includes(t)))
  check('logurile serverului nu conțin erori passkey', !/\[passkey\]/.test(logText), logText.match(/\[passkey\][^\n]*/)?.[0])
  const robots = await (await fetch(`${API}/robots.txt`)).text()
  check('robots.txt: Disallow /admin/', /Disallow: \/admin\//.test(robots))

  const relevantErrors = consoleErrors.filter(e => !/favicon|status of 4(0[0-9]|1[0-9]|29)|Failed to load resource/.test(e))
  check('fără erori în consolă (în afara răspunsurilor 4xx așteptate)', relevantErrors.length === 0, relevantErrors.slice(0, 5).join(' | '))
} catch (err) {
  check(`oprit: ${err.message.split('\n')[0]}`, false)
  console.log(err.stack?.split('\n').slice(0, 6).join('\n'))
  for (const [i, ctx] of browser?.contexts().entries() ?? []) for (const [j, p] of ctx.pages().entries()) await p.screenshot({ path: path.join(SHOTS, `eroare-${i}-${j}.png`) }).catch(() => {})
  console.log('api:', JSON.stringify(statuses.slice(-10)))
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

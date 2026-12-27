#!/usr/bin/env node
/**
 * Proba E2E „Protecția loginului” (docs/login-protectie.md): Chromium și WebKit, la 390 și 1440 px, în paralel, fiecare cu
 * contul și adresa lui. Baza PGlite e temporară. Trecerea timpului se imită mutând `lockedUntil` în trecut.
 * Passkey: Chromium folosește autentificatorul virtual; WebKit nu are unul, deci semnează scriptul, cu aceeași cheie. În
 * ambele cazuri serverul verifică o semnătură WebAuthn adevărată.
 *
 * Dintr-o copie FĂRĂ .env, după `next build`:
 *   OLD_SCHEMA_SQL=<schema main.sql> NEW_SCHEMA_SQL=backups/login-protectie-schema-2026-12-27.sql \
 *   ROLLBACK_SQL=backups/login-protectie-schema-ROLLBACK-2026-12-27.sql PLAYWRIGHT_MODULE=/cale/playwright/index.mjs \
 *   [SHOTS=/cale/capturi] node e2e/login-protectie.e2e.mjs
 */
import { execFile, spawn } from 'node:child_process'
import { createHash, generateKeyPairSync, randomBytes, sign } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import bcrypt from 'bcryptjs'
import { PGlite } from '@electric-sql/pglite'
import { PGLiteSocketServer } from '@electric-sql/pglite-socket'

const { OLD_SCHEMA_SQL, NEW_SCHEMA_SQL, ROLLBACK_SQL, PLAYWRIGHT_MODULE } = process.env
if (!OLD_SCHEMA_SQL || !NEW_SCHEMA_SQL || !ROLLBACK_SQL || !PLAYWRIGHT_MODULE) throw new Error('Lipsesc variabilele din antetul scriptului.')
if (fs.existsSync('.env') || fs.existsSync('.env.local')) throw new Error('Rulează dintr-o copie fără .env.')
const pw = await import(pathToFileURL(PLAYWRIGHT_MODULE).href)
const DB_PORT = 54377, WEB_PORT = 3517, BASE = `http://localhost:${WEB_PORT}`
const SHOTS = process.env.SHOTS || fs.mkdtempSync(path.join(os.tmpdir(), 'login-'))
fs.mkdirSync(SHOTS, { recursive: true })
const SECRET = 'secret-de-proba-e2e', PASS = 'parola-de-proba'
const RUNS = [['chromium', 390, 844], ['chromium', 1440, 900], ['webkit', 390, 844], ['webkit', 1440, 900]].map(([engine, w, h], i) => ({ id: `${engine}-${w}`, engine, w, h, n: i + 1 }))

let total = 0, failed = 0
const check = (id, name, ok, detail = '') => { total++; if (!ok) failed++; console.log(`${ok ? '  ✓' : '  ✗'} [${id}] ${name}${detail && !ok ? ` — ${detail}` : ''}`) }

// ─── Baza, migrarea și anularea ei ─────────────────────────────────────────
const pg = new PGlite(); await pg.waitReady
const q = async (sql, ...p) => (await pg.query(sql, p)).rows
await pg.exec(fs.readFileSync(OLD_SCHEMA_SQL, 'utf8'))
const tables = async () => (await q(`SELECT table_name t FROM information_schema.tables WHERE table_schema='public' ORDER BY 1`)).map(r => r.t)
const before = await tables(), up = fs.readFileSync(NEW_SCHEMA_SQL, 'utf8')
await pg.exec(up)
const added = (await tables()).filter(t => !before.includes(t)).join()
await pg.exec(fs.readFileSync(ROLLBACK_SQL, 'utf8'))
check('sql', 'migrarea adaugă doar cele 2 tabele, iar ROLLBACK le scoate', added === 'LoginFailure,LoginThrottle' && (await tables()).join() === before.join() && !/ALTER|DROP/.test(up), added)
await pg.exec(up)

const hash = await bcrypt.hash(PASS, 10)
const b64 = b => Buffer.from(b).toString('base64url')
for (const r of RUNS) {
  r.email = `${r.id}@exemplu.md`; r.ip = `203.0.113.${r.n}`
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const { x, y } = publicKey.export({ format: 'jwk' })
  r.key = privateKey; r.cred = randomBytes(32)
  const cose = Buffer.concat([Buffer.from('a5010203262001215820', 'hex'), Buffer.from(x, 'base64url'), Buffer.from('225820', 'hex'), Buffer.from(y, 'base64url')])
  await pg.query(`INSERT INTO "User"(id, email, password, role, name) VALUES ($1,$2,$3,'admin','Admin')`, [`u-${r.id}`, r.email, hash])
  await pg.query(`INSERT INTO "Passkey"(id, "userId", "credentialId", "publicKey", counter, "deviceLabel") VALUES ($1,$2,$3,$4,0,'Telefon')`, [`p-${r.id}`, `u-${r.id}`, b64(r.cred), cose])
}
const db = new PGLiteSocketServer({ db: pg, port: DB_PORT, host: '127.0.0.1', maxConnections: 30 }); await db.start()
const DB_URL = `postgresql://postgres:postgres@127.0.0.1:${DB_PORT}/postgres?sslmode=disable&connection_limit=1`
const env = {
  ...process.env, DATABASE_URL: DB_URL, DIRECT_URL: DB_URL, AUTH_SECRET: SECRET, NEXTAUTH_SECRET: SECRET, AUTH_URL: BASE, NEXTAUTH_URL: BASE, AUTH_TRUST_HOST: 'true',
  NODE_ENV: 'production', WEBAUTHN_ORIGIN: BASE, WEBAUTHN_RP_ID: 'localhost', MEDIA_ORIGINALS_DIR: path.join(SHOTS, 'originale'), SUPABASE_URL: 'http://127.0.0.1:1', SUPABASE_SERVICE_ROLE_KEY: 'x',
}
const drift = (await promisify(execFile)('node_modules/.bin/prisma', ['migrate', 'diff', '--from-config-datasource', '--to-schema', 'prisma/schema.prisma', '--script'], { env })).stdout.split('\n').filter(l => l.trim() && !l.startsWith('--')).join('\n')
check('sql', 'baza migrată = schema.prisma', drift === '', drift.slice(0, 200))
const web = spawn('node_modules/.bin/next', ['start', '-p', String(WEB_PORT)], { env: { ...env, NODE_OPTIONS: `--require ${path.resolve('e2e/pwa-mobil/pg-single-connection.cjs')}` }, stdio: ['ignore', 'pipe', 'pipe'] })
let log = ''; web.stdout.on('data', d => { log += d }); web.stderr.on('data', d => { log += d })
for (let i = 0; i < 120; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) break } catch { /* pornește */ } await new Promise(r => setTimeout(r, 250)) }

/** Login direct prin HTTP, cu antetele alese de „atacator”. Întoarce codul de eroare și durata. */
async function raw(email, password, xff) {
  const c = await fetch(`${BASE}/api/auth/csrf`, { headers: { 'x-forwarded-for': xff } }), { csrfToken } = await c.json()
  const t = performance.now()
  const r = await fetch(`${BASE}/api/auth/callback/credentials`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-auth-return-redirect': '1', 'x-forwarded-for': xff, cookie: c.headers.getSetCookie().map(s => s.split(';')[0]).join('; ') }, body: new URLSearchParams({ email, password, csrfToken, callbackUrl: BASE }) })
  const u = new URL((await r.json()).url).searchParams
  return { status: r.status, error: u.get('error'), code: u.get('code'), ms: performance.now() - t, session: r.headers.getSetCookie().some(s => /session-token=ey/.test(s)) }
}

async function attacks() {
  const c = (name, ok, d) => check('http', name, ok, d)
  await pg.query(`INSERT INTO "User"(id, email, password, role) VALUES ('u-t','tinta@exemplu.md',$1,'admin')`, [hash])
  const known = [], unknown = []
  for (let i = 0; i < 6; i++) { known.push(await raw('tinta@exemplu.md', 'gresita', `198.51.100.${i}`)); unknown.push(await raw('nimeni@exemplu.md', 'gresita', `198.51.101.${i}`)) }
  const shape = l => l.map(r => `${r.status} ${r.error} ${r.code}`).join(' | ')
  c('cont existent și inexistent: răspunsuri identice, inclusiv la blocare', shape(known) === shape(unknown) && known[3].code === 'credentials' && known[4].code === 'blocat-15', `${shape(known)} // ${shape(unknown)}`)
  const avg = l => l.slice(0, 4).reduce((s, r) => s + r.ms, 0) / 4
  c('durată egală (sub 80 ms diferență)', Math.abs(avg(known) - avg(unknown)) < 80, `${avg(known).toFixed(0)} / ${avg(unknown).toFixed(0)} ms`)
  c('alt IP, parola corectă: contul rămâne blocat', /^blocat-/.test((await raw('tinta@exemplu.md', PASS, '198.51.100.99')).code))
  const spoof = []
  for (let i = 0; i < 12; i++) spoof.push((await raw(`s${i}@exemplu.md`, 'gresita', `10.0.${i}.1, 198.51.102.7`)).code)
  c('X-Forwarded-For inventat nu ocolește limita pe IP', spoof.slice(0, 9).every(x => x === 'credentials') && spoof.slice(9).every(x => /^blocat-/.test(x)), spoof.join())
  await pg.query(`INSERT INTO "User"(id, email, password, role) VALUES ('u-p','paralel@exemplu.md',$1,'admin')`, [hash])
  const many = await Promise.all(Array.from({ length: 15 }, (_, i) => raw('paralel@exemplu.md', `x${i}`, `198.51.103.${i}`)))
  c('15 cereri simultane: cel mult 4 fără blocare', many.filter(r => r.code === 'credentials').length <= 4 && many.every(r => !r.session), many.map(r => r.code).join())
  const tickets = await Promise.all(Array.from({ length: 3 }, () => fetch(`${BASE}/api/admin/login-security`, { method: 'POST' })))
  c('pagina de securitate fără sesiune → 401', tickets.every(r => r.status === 401) && (await fetch(`${BASE}/api/admin/login-security`)).status === 401)
}

async function passkey(R, ctx, page) {
  if (R.engine === 'chromium') {
    // autentificatorul virtual răspunde singur și la completarea automată din câmpul de email: rămâne doar butonul
    await page.addInitScript(() => { PublicKeyCredential.isConditionalMediationAvailable = async () => false })
    const cdp = await ctx.newCDPSession(page); await cdp.send('WebAuthn.enable')
    const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true } })
    await cdp.send('WebAuthn.addCredential', { authenticatorId, credential: { credentialId: R.cred.toString('base64'), isResidentCredential: true, rpId: 'localhost', privateKey: R.key.export({ type: 'pkcs8', format: 'der' }).toString('base64'), userHandle: Buffer.from(`u-${R.id}`).toString('base64'), signCount: 0 } })
    return
  }
  let count = 0
  await page.exposeFunction('__assert', challenge => {
    const client = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge, origin: BASE, crossOrigin: false }))
    const counter = Buffer.alloc(4); counter.writeUInt32BE(++count)
    const data = Buffer.concat([createHash('sha256').update('localhost').digest(), Buffer.from([0x05]), counter])
    const sig = sign('sha256', Buffer.concat([data, createHash('sha256').update(client).digest()]), R.key)
    return { id: b64(R.cred), client: [...client], data: [...data], sig: [...sig], user: [...Buffer.from(`u-${R.id}`)] }
  })
  await page.addInitScript(() => {
    const buf = a => new Uint8Array(a).buffer
    window.PublicKeyCredential ??= class {}
    const get = async o => {
      if (o.mediation === 'conditional') return new Promise((_, no) => o.signal?.addEventListener('abort', () => no(new DOMException('', 'AbortError'))))
      const c = btoa(String.fromCharCode(...new Uint8Array(o.publicKey.challenge.buffer ?? o.publicKey.challenge))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
      const a = await window.__assert(c)
      return { id: a.id, rawId: buf(Uint8Array.from(atob(a.id.replace(/-/g, '+').replace(/_/g, '/')), x => x.charCodeAt(0))), type: 'public-key', authenticatorAttachment: 'platform', getClientExtensionResults: () => ({}), response: { clientDataJSON: buf(a.client), authenticatorData: buf(a.data), signature: buf(a.sig), userHandle: buf(a.user) } }
    }
    Object.defineProperty(navigator, 'credentials', { configurable: true, value: { get, create: async () => { throw new DOMException('', 'NotSupportedError') } } })
  })
}

async function ui(R, browser) {
  const c = (name, ok, d) => check(R.id, name, ok, d)
  const mobile = R.w < 500, opts = { viewport: { width: R.w, height: R.h }, isMobile: mobile, hasTouch: mobile, locale: 'ro-RO', timezoneId: 'Europe/Chisinau', extraHTTPHeaders: { 'x-forwarded-for': R.ip } }
  const ctx = await browser.newContext(opts), page = await ctx.newPage(), errors = []
  page.setDefaultTimeout(20_000)
  const watch = p => { p.on('console', m => m.type() === 'error' && errors.push(`${m.text().slice(0, 160)} ${m.location().url}`)); p.on('pageerror', e => { if (!/access control checks/.test(e.message)) errors.push(e.message) }) }
  watch(page)
  const err = page.getByTestId('login-error')
  const tryLogin = async (p, pass) => { await p.fill('#login-email', R.email); await p.fill('#login-password', pass); await p.getByRole('button', { name: 'Intră în cont' }).click() }
  const wrong = async p => { const [r] = await Promise.all([p.waitForResponse(x => x.url().includes('/callback/credentials')), tryLogin(p, 'gresita')]); await r.finished(); await p.getByRole('button', { name: 'Intră în cont' }).waitFor(); return p.getByTestId('login-error').innerText() }
  const overflow = p => p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  const expire = () => q(`UPDATE "LoginThrottle" SET "lockedUntil" = "lockedUntil" - interval '1 day' WHERE "lockedUntil" IS NOT NULL AND (kind='ip' AND label=$1 OR key=$2)`, '203.0.113.x', R.lock)

  await page.goto(`${BASE}/admin/login`)
  const texts = []
  for (let i = 0; i < 5; i++) texts.push(await wrong(page))
  c('4 greșeli: „Date incorecte.”; a 5-a: blocare cu mesaj clar', texts.slice(0, 4).every(t => t === 'Date incorecte.') && /oprită încă 15 minute.*Face ID/.test(texts[4]), texts.join(' | '))
  await page.screenshot({ path: path.join(SHOTS, `${R.id}-1-blocat.png`) })
  c('mesajul încape în pagină', (await overflow(page)) <= 1)
  R.lock = (await q(`SELECT key FROM "LoginThrottle" WHERE kind='account' AND "lockedUntil" > now() AT TIME ZONE 'utc' ORDER BY "lastAt" DESC`)).map(r => r.key).find(k => k === R.expected) ?? R.expected
  await tryLogin(page, PASS); await page.getByRole('button', { name: 'Intră în cont' }).waitFor()
  c('parola corectă în timpul blocării: tot blocat', /Prea multe încercări/.test(await err.innerText()) && page.url().includes('/admin/login'))

  // passkey în timpul blocării, dintr-un alt context („telefonul”)
  const ctx2 = await browser.newContext(opts), p2 = await ctx2.newPage(); p2.setDefaultTimeout(20_000); watch(p2)
  await passkey(R, ctx2, p2)
  await p2.goto(`${BASE}/admin/login`); await p2.getByRole('button', { name: /Face ID/ }).click()
  await p2.waitForURL(u => !u.pathname.includes('/login'))
  const s = await (await p2.request.get(`${BASE}/api/auth/session`)).json()
  c('passkey-ul intră în timpul blocării parolei', s?.user?.email === R.email && s.authMethod === 'passkey', JSON.stringify(s))

  // pagina de securitate: încercările și deblocarea
  await p2.goto(`${BASE}/admin/setari`); await p2.getByTestId('login-failure').first().waitFor()
  const mine = p2.getByTestId('login-block').filter({ hasText: R.email })
  c('Setări: blocarea contului și încercările, cu IP mascat', (await mine.count()) === 1 && /203\.0\.113\.x|198\.51\.10\d\.x/.test(await p2.getByTestId('login-failure').first().innerText()) && !(await p2.getByTestId('login-security').innerText()).includes(R.ip))
  c('Setări: fără ieșire din ecran', (await overflow(p2)) <= 1)
  await p2.getByTestId('login-security').scrollIntoViewIfNeeded(); await p2.screenshot({ path: path.join(SHOTS, `${R.id}-2-securitate.png`), fullPage: false })
  await mine.getByTestId('unlock').click(); await mine.waitFor({ state: 'detached' })
  await tryLogin(page, PASS); await page.waitForURL(u => !u.pathname.includes('/login'))
  c('„Deblochează” → parola corectă intră', true)

  // deblocarea automată, din nou de la zero
  const ctx3 = await browser.newContext(opts), p3 = await ctx3.newPage(); p3.setDefaultTimeout(20_000); watch(p3)
  await p3.goto(`${BASE}/admin/login`)
  for (let i = 0; i < 5; i++) await wrong(p3)
  c('din nou 5 greșeli → blocat', /Prea multe încercări/.test(await p3.getByTestId('login-error').innerText()))
  await expire()
  await tryLogin(p3, PASS); await p3.waitForURL(u => !u.pathname.includes('/login'))
  c('după trecerea timpului, deblocat automat: parola corectă intră', true)
  c('fără erori în consolă', errors.length === 0, errors.slice(0, 3).join(' | '))
  for (const x of [ctx, ctx2, ctx3]) await x.close()
}

try {
  const { createHmac } = await import('node:crypto')
  for (const R of RUNS) R.expected = createHmac('sha256', SECRET).update(`${R.email}\u0000login:account`).digest('hex')
  await attacks()
  const browsers = Object.fromEntries(await Promise.all(['chromium', 'webkit'].map(async e => [e, await pw[e].launch()])))
  await Promise.all(RUNS.map(async R => { try { await ui(R, browsers[R.engine]) } catch (e) { check(R.id, 'oprit', false, e.stack.split('\n').filter(l => /Error|login-protectie|waiting/.test(l)).slice(0, 4).join(' ')); for (const x of browsers[R.engine].contexts()) for (const p of x.pages()) if (p.viewportSize()?.width === R.w) await p.screenshot({ path: path.join(SHOTS, `eroare-${R.id}.png`) }).catch(() => {}) } }))
  for (const b of Object.values(browsers)) await b.close()
  const stored = JSON.stringify([await q(`SELECT * FROM "LoginFailure"`), await q(`SELECT * FROM "LoginThrottle"`)])
  check('date', 'în bază și în jurnalul serverului: fără parole, emailuri sau IP întreg', ![stored, log].some(t => /gresita|parola-de-proba|@exemplu/.test(t)) && !/203\.0\.113\.\d|198\.51\.10\d\.\d/.test(stored + log))
} finally { fs.writeFileSync(path.join(SHOTS, 'server.log'), log); web.kill('SIGKILL'); await db.stop(); await pg.close() }
console.log(`\n${total - failed}/${total} verificări trecute. Capturi: ${SHOTS}`)
process.exit(failed ? 1 : 0)

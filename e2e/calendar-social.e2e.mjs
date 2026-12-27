#!/usr/bin/env node
/**
 * Proba E2E „Calendarul zilei pe rețele” (docs/calendar-social.md). Bază PGlite temporară, Telegram și Facebook simulate
 * local, ceas controlat, build de producție. Nimic nu pleacă în internet și nimic nu se postează.
 *
 * Dintr-o copie FĂRĂ .env, după `next build`:
 *   OLD_SCHEMA_SQL=<schema main.sql> NEW_SCHEMA_SQL=backups/calendar-social-schema-2026-12-27.sql \
 *   ROLLBACK_SQL=backups/calendar-social-schema-ROLLBACK-2026-12-27.sql PLAYWRIGHT_MODULE=/cale/playwright/index.mjs \
 *   [BROWSER=webkit] [SHOTS=/cale/capturi] node e2e/calendar-social.e2e.mjs
 */
import { execFile, spawn } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import bcrypt from 'bcryptjs'
import { PGlite } from '@electric-sql/pglite'
import { PGLiteSocketServer } from '@electric-sql/pglite-socket'

const { OLD_SCHEMA_SQL, NEW_SCHEMA_SQL, ROLLBACK_SQL, PLAYWRIGHT_MODULE, BROWSER = 'chromium' } = process.env
if (!OLD_SCHEMA_SQL || !NEW_SCHEMA_SQL || !ROLLBACK_SQL || !PLAYWRIGHT_MODULE) throw new Error('Lipsesc variabilele din antetul scriptului.')
if (fs.existsSync('.env') || fs.existsSync('.env.local')) throw new Error('Rulează dintr-o copie fără .env.')
const pw = await import(pathToFileURL(PLAYWRIGHT_MODULE).href)

const K = BROWSER === 'webkit' ? 10 : 0
const DB_PORT = 54361 + K, WEB_PORT = 3491 + K, API_PORT = 54365 + K
const BASE = `http://localhost:${WEB_PORT}`
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'cal-social-'))
const SHOTS = process.env.SHOTS || TMP
const CLOCK = path.join(TMP, 'clock')
const DB_URL = `postgresql://postgres:postgres@127.0.0.1:${DB_PORT}/postgres?sslmode=disable&connection_limit=1`
const ADMIN = { email: 'admin@exemplu.md', password: 'parola-de-proba' }
const TG = '123456789:AAProbaProbaProbaProbaProbaProba_01', FB = 'EAAProbaProbaProbaProba99', CRON = 'secret-cron-de-proba'

let failed = 0, total = 0
const check = (name, ok, detail = '') => { total++; if (!ok) failed++; console.log(`${ok ? '  ✓' : '  ✗'} ${name}${detail ? ` — ${detail}` : ''}`) }
const step = n => console.log(`\n▸ ${n}`)
const sleep = ms => new Promise(r => setTimeout(r, ms))
const setClock = iso => fs.writeFileSync(CLOCK, String(new Date(iso).getTime() - Date.now()))

// ─── API-urile simulate ───────────────────────────────────────────────────
const api = { tg: [], fb: [], tgMode: 'ok', fbMode: 'ok' }
const mock = http.createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c
  const send = (s, j) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(j)) }
  if (req.url.startsWith(`/bot${TG}/`)) {
    const m = req.url.split('/').pop()
    if (m === 'getMe') return send(200, { ok: true, result: { id: 5 } })
    if (m === 'getChatMember') return send(200, { ok: true, result: { status: 'administrator', can_post_messages: true } })
    if (m === 'sendMessage') {
      if (api.tgMode === 'refuz') return send(403, { ok: false, error_code: 403, description: `Forbidden bot${TG}` })
      if (api.tgMode === 'rupt') { api.tg.push(JSON.parse(body)); return req.socket.destroy() }
      await sleep(150); api.tg.push(JSON.parse(body)); return send(200, { ok: true, result: { message_id: api.tg.length } })
    }
  }
  if (req.headers.authorization === `Bearer ${FB}`) {
    if (api.fbMode === 'expirat') return send(400, { error: { code: 190, message: `Error validating access token: ${FB}` } })
    if (req.method === 'POST') { api.fb.push(JSON.parse(body)); return send(200, { id: `1000_${api.fb.length}` }) }
    if (req.url.includes('/me?')) return send(200, { id: '1000' })
    if (req.url.includes('/posts?')) return send(200, { data: api.fb.map((p, i) => ({ id: `1000_${i + 1}`, message: p.message })) })
  }
  send(404, { ok: false })
}).listen(API_PORT, '127.0.0.1')

step('Migrarea')
const pg = new PGlite(); await pg.waitReady
await pg.exec(fs.readFileSync(OLD_SCHEMA_SQL, 'utf8'))
const q = async (sql, ...p) => (await pg.query(sql, p)).rows
await pg.query(`INSERT INTO "User"(id, email, password, role, name) VALUES ('u1',$1,$2,'admin','Admin')`, [ADMIN.email, await bcrypt.hash(ADMIN.password, 4)])
await pg.exec(`INSERT INTO "Setting"(key,value) VALUES ('site_name','x')`)
const names = ['Sfântul Sfințit Mucenic Elefterie din Palestina, episcopul Iliricului, care s-a săvârșit prin sabie (+126)', 'Sfânta Muceniţă Suzana din Palestina (+305)', 'Sfântul Ierarh Ştefan Mărturisitorul, arhiepiscop de Suroj în Crimeea (+787)', 'Sfântul Cuvios Pavel cel Nou', 'Sfântul Preacuvios Pardus']
for (const day of [28, 29, 30, 31]) for (const [i, n] of names.entries()) await pg.query(`INSERT INTO "Saint"(id,month,day,"nameRo",slug) VALUES ($1,12,$2,$3,$1)`, [`s${day}-${i}`, day, n])
const tables = async () => (await q(`SELECT table_name t FROM information_schema.tables WHERE table_schema='public' ORDER BY 1`)).map(r => r.t)
const before = await tables()
const sql = fs.readFileSync(NEW_SCHEMA_SQL, 'utf8')
await pg.exec(sql); await pg.exec(fs.readFileSync(ROLLBACK_SQL, 'utf8'))
check('SQL-ul adaugă doar SocialPost, iar ROLLBACK îl scoate complet', JSON.stringify(await tables()) === JSON.stringify(before) && !/\b(ALTER|DROP|UPDATE|DELETE)\b/.test(sql.replace(/^--.*$/gm, '')))
await pg.exec(sql)
check('un singur tabel nou; datele vechi rămân', (await tables()).length === before.length + 1 && (await q(`SELECT count(*)::int n FROM "Setting"`))[0].n === 1)

const db = new PGLiteSocketServer({ db: pg, port: DB_PORT, host: '127.0.0.1', maxConnections: 30 }); await db.start()
const env = {
  ...process.env, DATABASE_URL: DB_URL, DIRECT_URL: DB_URL, AUTH_SECRET: 'secret-e2e', NEXTAUTH_SECRET: 'secret-e2e', AUTH_URL: BASE, NEXTAUTH_URL: BASE,
  AUTH_TRUST_HOST: 'true', NODE_ENV: 'production', NEXT_PUBLIC_SITE_URL: BASE, CRON_SECRET: CRON, E2E_CLOCK_FILE: CLOCK,
  TELEGRAM_BOT_TOKEN: TG, TELEGRAM_CHANNEL_ID: '@canal_proba', FACEBOOK_PAGE_ID: '1000', FACEBOOK_PAGE_TOKEN: FB,
  SOCIAL_TEST_TELEGRAM_BASE: `http://127.0.0.1:${API_PORT}`, SOCIAL_TEST_FACEBOOK_BASE: `http://127.0.0.1:${API_PORT}`,
}
const diff = await promisify(execFile)('node_modules/.bin/prisma', ['migrate', 'diff', '--from-config-datasource', '--to-schema', 'prisma/schema.prisma', '--script'], { env, encoding: 'utf8', timeout: 60_000 })
check('baza migrată = schema.prisma', !diff.stdout.split('\n').some(l => l.trim() && !l.startsWith('--')))

setClock('2026-12-28T01:30:00Z')
let out = ''
const NODE_OPTIONS = ['e2e/pwa-mobil/pg-single-connection.cjs', 'e2e/calendar-social/clock.cjs'].map(f => `--require ${path.resolve(f)}`).join(' ')
const web = spawn('node_modules/.bin/next', ['start', '-p', String(WEB_PORT)], { env: { ...env, NODE_OPTIONS }, stdio: ['ignore', 'pipe', 'pipe'] })
web.stdout.on('data', d => { out += d }); web.stderr.on('data', d => { out += d })
let responses = ''
const cron = async (auth = `Bearer ${CRON}`) => { const r = await fetch(`${BASE}/api/cron/social-calendar`, { headers: { authorization: auth } }); const t = await r.text(); responses += t; return { status: r.status, body: JSON.parse(t) } }
let browser
try {
  for (let i = 0; i < 60; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) break } catch { /* pornește */ } await sleep(250) }
  browser = await pw[BROWSER].launch()
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'ro-RO' })
  const page = await ctx.newPage(); page.setDefaultTimeout(10_000)
  const errors = []; page.on('pageerror', e => errors.push(e.message))

  step('Cron: protecție și fereastră')
  check('secret greșit → 401', (await cron('Bearer nu')).status === 401)
  let r = await cron()
  check('03:30 local → nimic, success', r.body.success && r.body.window === false)
  setClock('2026-12-28T02:00:00Z'); r = await cron()
  check('04:00, ambele OPRITE → nimic', r.body.success && r.body.results.every(x => x.status === 'off') && api.tg.length === 0)

  step('Admin (desktop)')
  check('fără login → 401', (await fetch(`${BASE}/api/admin/calendar-social`)).status === 401)
  await page.goto(`${BASE}/admin/login?next=/admin/calendar-social`)
  await page.fill('input[type=email]', ADMIN.email); await page.fill('input[type=password]', ADMIN.password)
  await Promise.all([page.waitForURL('**/admin/calendar-social'), page.press('input[type=password]', 'Enter')])
  await page.getByTestId('dest-telegram').waitFor()
  check('implicit OPRIT la ambele', (await page.getByRole('switch', { checked: true }).count()) === 0)
  check('„Postează acum” blocat cât e oprit', await page.getByTestId('post-telegram').isDisabled())
  await page.getByTestId('preview').click()
  const text = await page.getByTestId('preview-text').innerText()
  check('previzualizare: textul exact, fără postare', text.startsWith('Luni, 28 decembrie 2026 (15 decembrie, stil vechi)\nPostul Crăciunului') && text.includes('Suzana') && text.includes('și alții') && api.tg.length === 0)
  await page.getByTestId('check-telegram').click(); await page.getByText('Token valabil').waitFor()
  await page.getByTestId('toggle-telegram').click()
  check('pornirea cere a doua apăsare', (await q(`SELECT count(*)::int n FROM "Setting" WHERE key LIKE 'social_%'`))[0].n === 0)
  await page.getByTestId('toggle-telegram').click(); await page.getByText('Telegram: pornit.').waitFor()
  check('pornit, fără postare', (await q(`SELECT value v FROM "Setting" WHERE key='social_calendar_telegram'`))[0].v === 'on' && api.tg.length === 0)
  const csrf = await ctx.request.post(`${BASE}/api/admin/calendar-social`, { headers: { origin: 'https://rau.example', 'content-type': 'application/json' }, data: { action: 'post', destination: 'telegram', confirmed: true } })
  check('cerere din alt site → 403', csrf.status() === 403 && api.tg.length === 0)

  step('O singură postare')
  await Promise.all(Array.from({ length: 20 }, () => cron()))
  check('20 de rulări în paralel → 1 mesaj', api.tg.length === 1, `${api.tg.length}`)
  for (let i = 0; i < 5; i++) await cron()
  check('încă 5 la rând → tot 1', api.tg.length === 1)
  check('mesajul trimis = previzualizarea', api.tg[0]?.text === text && api.tg[0]?.chat_id === '@canal_proba')
  await page.reload(); await page.getByTestId('post-telegram').waitFor()
  check('„Postează acum” blocat după postare', await page.getByTestId('post-telegram').isDisabled() && (await page.getByTestId('post-telegram').innerText()) === 'Postat azi')
  await page.screenshot({ path: path.join(SHOTS, `calendar-desktop-${BROWSER}.png`), fullPage: true })

  step('Eșecuri și reluare')
  api.tgMode = 'refuz'
  for (let i = 0; i < 9; i++) { setClock(`2026-12-29T02:0${i}:00Z`); r = await cron() }
  let row = (await q(`SELECT status, attempts, error FROM "SocialPost" WHERE day='2026-12-29'`))[0]
  check('refuz: 6 încercări, apoi stop; success=false în jurnalul cron-ului', row.status === 'failed' && row.attempts === 6 && r.body.success === false)
  api.tgMode = 'rupt'; setClock('2026-12-30T02:00:00Z'); await cron()
  api.tgMode = 'ok'; for (const m of ['10', '20']) { setClock(`2026-12-30T02:${m}:00Z`); await cron() }
  row = (await q(`SELECT status, attempts FROM "SocialPost" WHERE day='2026-12-30'`))[0]
  check('conexiune ruptă → „incert”, nu se postează a doua oară', row.status === 'uncertain' && row.attempts === 1 && api.tg.length === 2)

  step('Pe telefon')
  const phone = await browser.newContext({ ...pw.devices['iPhone 13'], locale: 'ro-RO', storageState: await ctx.storageState() })
  const m = await phone.newPage(); m.setDefaultTimeout(10_000); m.on('pageerror', e => errors.push(e.message))
  await m.goto(`${BASE}/admin/mobil`); await m.getByTestId('calendar-social').click(); await m.getByTestId('dest-telegram').waitFor()
  check('se ajunge din „Postează de pe telefon”', new URL(m.url()).pathname === '/admin/calendar-social')
  await m.getByRole('button', { name: 'Da, apare' }).click(); await m.getByText('Notat ca postat.').waitFor()
  check('rezultatul incert se lămurește de om', (await q(`SELECT status FROM "SocialPost" WHERE day='2026-12-30'`))[0].status === 'posted')
  await m.getByTestId('toggle-facebook').click(); await m.getByTestId('toggle-facebook').click(); await m.getByText('Facebook: pornit.').waitFor()
  await m.getByTestId('post-facebook').click()
  check('„Postează acum”: prima apăsare arată textul și cere confirmare', api.fb.length === 0 && await m.getByTestId('preview-text').isVisible())
  await m.getByTestId('post-facebook').click(); await m.getByText('Facebook: Postat.').waitFor()
  check('a doua apăsare postează o dată, cu link', api.fb.length === 1 && api.fb[0].link.endsWith('?zi=30&luna=12&an=2026'))
  await m.getByTestId('preview').click().catch(() => {})
  check('fără derulare laterală', await m.evaluate(() => document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll('main *')].every(e => e.getBoundingClientRect().right <= innerWidth + 1)))
  const small = await m.evaluate(() => [...document.querySelectorAll('main main button, main.p-4 button')].filter(b => b.getBoundingClientRect().height < 44).map(b => `${b.outerHTML.slice(0, 90)} ${b.getBoundingClientRect().height}`))
  check('butoane de cel puțin 44 px', small.length === 0, small.join(' | '))
  check('istoricul arată zilele', (await m.getByTestId('history').locator('li').count()) === 4)
  await m.screenshot({ path: path.join(SHOTS, `calendar-telefon-${BROWSER}.png`), fullPage: true })
  api.fbMode = 'expirat'; setClock('2026-12-31T02:00:00Z'); r = await cron()
  const fb = r.body.results.find(x => x.destination === 'facebook'), tg = r.body.results.find(x => x.destination === 'telegram')
  check('Facebook cu token expirat → mesaj clar; Telegram postează oricum', fb.status === 'failed' && /expirat/.test(fb.error) && tg.status === 'posted')

  step('Secrete și erori')
  const dbText = JSON.stringify(await q(`SELECT * FROM "SocialPost"`)) + JSON.stringify(await q(`SELECT * FROM "Setting"`))
  const pageText = await m.content()
  check('niciun secret în jurnale, răspunsuri, bază sau pagină', ![TG, FB, CRON, 'AAProba', 'EAAProba'].some(s => (out + responses + dbText + pageText).includes(s)))
  check('jurnalul serverului are liniile postărilor', /\[calendar-social\] 2026-12-28 telegram posted/.test(out))
  check('fără erori JavaScript în pagini', errors.filter(e => !/_rsc=/.test(e)).length === 0, errors.join(' | ').slice(0, 200))  // WebKit raportează preîncărcările anulate
} catch (e) { failed++; console.log('  ✗ oprit:', e.message.slice(0, 600)); console.log(out.slice(-1500)) } finally {
  await browser?.close(); web.kill(); mock.close(); await db.stop(); await pg.close()
}
console.log(`\n${total - failed}/${total} verificări (${BROWSER})`)
process.exit(failed ? 1 : 0)

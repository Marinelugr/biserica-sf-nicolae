// Partea de pe server a scripts/tophost-diagnostic-semn.sh (primește SIGN_GLYPHS înaintea acestui text, prin stdin).
/* global SIGN_GLYPHS */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'

const sharp = createRequire(path.join(process.cwd(), 'server.js'))('sharp')
sharp.cache(false)
sharp.concurrency(1)
const mb = n => `${Math.round(n / 1048576)} MB`
const report = (ok, text) => console.log(`${ok ? '✓' : '✗'} ${text}`)

console.log(`node ${process.version}, sharp ${sharp.versions.sharp}, libvips ${sharp.versions.vips}, ${os.cpus().length} nuclee`)
for (const f of ['jpeg', 'png', 'webp', 'gif', 'svg']) report(!!sharp.format[f]?.input.buffer, `citește ${f}`)
console.log(`  HEIC pe server: ${sharp.format.heif?.input.fileSuffix?.includes('.heic') ? 'da' : 'nu (se convertește în browser, e normal)'}`)

const sign = (w, h) => {
  const width = w * 0.4, s = width / SIGN_GLYPHS.width
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><path transform="translate(${(w - width) / 2} ${h * 0.97 - 100 * s}) scale(${s})" fill="#fff" fill-opacity=".88" d="${SIGN_GLYPHS.d}"/></svg>`)
}
for (const [name, w, h] of [['12 MP', 4032, 3024], ['50 MP', 8160, 6120]]) {
  const photo = await sharp({ create: { width: w, height: h, channels: 3, background: '#445566' } }).jpeg({ quality: 90 }).toBuffer()
  const t = Date.now()
  const { data, info } = await sharp(photo).autoOrient().resize({ width: 2000, height: 2000, fit: 'inside' }).toBuffer({ resolveWithObject: true })
  const out = await sharp(data).composite([{ input: sign(info.width, info.height) }]).webp({ quality: 80 }).toBuffer()
  const ms = Date.now() - t
  const band = await sharp(await sharp(out).extract({ left: 0, top: Math.round(info.height * 0.9), width: info.width, height: Math.round(info.height * 0.1) }).toBuffer()).stats()
  report(band.channels[0].max > 180, `${name}: semn vizibil, ${ms} ms, memorie maximă a procesului ${mb(process.resourceUsage().maxRSS * 1024)}`)
}

const dir = path.join(os.homedir(), 'parohie-originale')
fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
fs.chmodSync(dir, 0o700)
fs.writeFileSync(path.join(dir, process.env.PROBE), process.env.SECRET, { mode: 0o600 })
const real = fs.realpathSync(dir)
report(!/(^|\/)(public_html|www|public)(\/|$)/.test(real) && !real.startsWith(process.cwd()), `${real} se poate scrie, e în afara public_html și a folderului aplicației`)

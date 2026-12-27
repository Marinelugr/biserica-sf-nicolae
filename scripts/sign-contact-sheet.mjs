#!/usr/bin/env node
// Foaia de contact a semnului (docs/semn-poze.md): aceleași poze, cu unul sau mai multe fonturi.
// Rulare: node scripts/sign-contact-sheet.mjs <folder-poze> <iesire.jpg> [font.ttf[@greutate]]...
// Fără fonturi: traseele din aplicație. Pozele și foaia NU se comit.
import fs from 'node:fs'
import path from 'node:path'
import { register } from 'node:module'
import sharp from 'sharp'

register('./ts-paths-loader.mjs', import.meta.url)
const { applySign, measureBand } = await import('../src/lib/sign/render.server.ts')
const { signLayout } = await import('../src/lib/sign/layout.ts')
const { SIGN_GLYPHS } = await import('../src/lib/sign/glyphs.generated.ts')
const { SIGN_TEXT, SIGN_TRACKING } = await import('../src/lib/sign/config.ts')
const { outline } = await import('./build-sign-glyphs.mjs')

const [dir, out, ...fonts] = process.argv.slice(2)
if (!dir || !out) throw new Error('Folosire: sign-contact-sheet.mjs <folder-poze> <iesire.jpg> [font.ttf@500]...')
const sets = fonts.length
  ? fonts.map(f => { const [file, w] = f.split('@'); return { name: path.basename(file).replace(/\.ttf$/, ''), ...outline(file, SIGN_TEXT, { tracking: SIGN_TRACKING, weight: Number(w) || undefined }) } })
  : [{ name: 'aplicație', ...SIGN_GLYPHS }]

const W = 620, H = 465, LABEL = 26
const files = fs.readdirSync(dir).filter(f => /\.(jpe?g|png|webp)$/i.test(f)).sort()
const cells = []
for (const [row, f] of files.entries()) {
  const { data, info } = await sharp(path.join(dir, f)).autoOrient().resize({ width: 2000, height: 2000, fit: 'inside', withoutEnlargement: true }).toColourspace('srgb').raw().toBuffer({ resolveWithObject: true })
  const raw = { data, width: info.width, height: info.height, channels: info.channels }
  for (const [col, g] of sets.entries()) {
    const box = signLayout(raw.width, raw.height, g.width / 100, 'main')
    const { image, skip } = await applySign(raw, 'main', g)
    const band = typeof box === 'string' ? null : await measureBand(raw, box)
    // decupăm partea de jos (unde e semnul), la scara unei pagini de ~900 px
    const cropH = Math.min(raw.height, Math.round(raw.width * H / W))
    const tile = await sharp(image.data, { raw: { width: raw.width, height: raw.height, channels: raw.channels } })
      .extract({ left: 0, top: raw.height - cropH, width: raw.width, height: cropH }).resize(W, H, { fit: 'contain', background: '#222' }).flatten({ background: '#666' }).png().toBuffer()
    const label = `${f} · ${g.name}${skip ? ` · OMIS (${skip})` : ` · ${Math.round(box.cap)} px · ${Math.round(box.width / raw.width * 100)}% · lum ${band.mean.toFixed(2)}±${band.spread.toFixed(2)}`}`
    cells.push({ input: tile, left: col * W, top: row * (H + LABEL) + LABEL })
    cells.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${LABEL}"><rect width="100%" height="100%" fill="#111"/><text x="8" y="18" font-size="14" font-family="Helvetica" fill="#ddd">${label}</text></svg>`), left: col * W, top: row * (H + LABEL) })
  }
}
await sharp({ create: { width: W * sets.length, height: files.length * (H + LABEL), channels: 3, background: '#111' } }).composite(cells).jpeg({ quality: 88 }).toFile(out)
console.log(`${files.length} poze × ${sets.length} fonturi → ${out}`)

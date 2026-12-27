#!/usr/bin/env node
// Transformă O DATĂ textul semnului în trasee SVG (src/lib/sign/glyphs.generated.ts), cu spațierea literelor inclusă.
// Pe server nu e nevoie de font sau de fontconfig. Rulare: npm run sign:glyphs
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import opentype from 'opentype.js'
import { SIGN_FONT, SIGN_TEXT, SIGN_TRACKING } from '../src/lib/sign/config.ts'

/** Unitate: înălțimea majusculelor = 100. Linia de bază e la y=100, vârful majusculelor la y=0. */
export function outline(fontPath, text, { tracking, weight }) {
  const raw = fs.readFileSync(fontPath)
  const font = opentype.parse(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength))
  if (font.tables.fvar && weight) font.variation.set({ wght: weight })
  const cap = font.tables.os2.sCapHeight
  const size = (100 / cap) * font.unitsPerEm
  const scale = size / font.unitsPerEm
  const glyphs = font.stringToGlyphs(text)
  let x = 0
  const out = new opentype.Path()
  glyphs.forEach((g, i) => {
    if (g.index === 0) throw new Error(`Fontul nu are litera „${text[i]}”.`)
    const variation = font.tables.fvar && weight ? { variation: { wght: weight } } : {}
    out.extend(g.getPath(x, 100, size, variation, font))
    if (i < glyphs.length - 1) x += (g.advanceWidth + font.getKerningValue(g, glyphs[i + 1])) * scale + tracking * 100
  })
  const b = out.getBoundingBox()
  // aliniat exact la margine: x începe de la 0, fără spațiul lateral al primei și ultimei litere
  const shifted = new opentype.Path()
  for (const c of out.commands) {
    const n = { ...c }
    for (const k of ['x', 'x1', 'x2']) if (k in n) n[k] -= b.x1
    shifted.commands.push(n)
  }
  return { d: shifted.toPathData(1), width: Math.round((b.x2 - b.x1) * 10) / 10 }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const g = outline(path.join(root, SIGN_FONT.file), SIGN_TEXT, { tracking: SIGN_TRACKING, weight: SIGN_FONT.weight })
  const file = path.join(root, 'src/lib/sign/glyphs.generated.ts')
  fs.writeFileSync(file, `// GENERAT de scripts/build-sign-glyphs.mjs din „${SIGN_FONT.name}” (SIL OFL 1.1). Nu se editează manual.
// Înălțimea majusculelor = 100 de unități; linia de bază la y = 100.
export const SIGN_GLYPHS = {
  text: ${JSON.stringify(SIGN_TEXT)},
  tracking: ${SIGN_TRACKING},
  width: ${g.width},
  d: ${JSON.stringify(g.d)},
}
`)
  console.log(`${SIGN_TEXT}: lățime/înălțime = ${(g.width / 100).toFixed(2)}, ${g.d.length} caractere de traseu`)
}

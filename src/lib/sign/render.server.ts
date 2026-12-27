import sharp from 'sharp'
import { SIGN } from './config'
import { SIGN_GLYPHS } from './glyphs.generated'
import { signLayout, type SignBox, type SignSkip } from './layout'

// Umbra din SVG e desenată de librsvg, care pornește câte un fir pe nucleu. TopHost are 128 de nuclee, dar limitează firele
// contului: pornirea eșuează și cade tot procesul (503), nu doar poza. Un fir ajunge. Se citește la prima randare.
process.env.RAYON_NUM_THREADS ??= '1'

export interface RawImage { data: Buffer; width: number; height: number; channels: 3 | 4 }
type Glyphs = { d: string; width: number }

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** Luminozitatea medie (0–1) și cât de neuniformă e zona de sub text. Transparentul contează ca alb (fundalul cel mai greu). */
export async function measureBand(img: RawImage, box: SignBox): Promise<{ mean: number; spread: number }> {
  const left = Math.floor(box.left)
  const top = Math.floor(box.top)
  // pixelii decupați se citesc explicit: stats() din sharp ignoră extract() și ar măsura toată poza
  const px = await sharp(img.data, { raw: { width: img.width, height: img.height, channels: img.channels } })
    .extract({ left, top, width: Math.min(Math.ceil(box.width), img.width - left), height: Math.min(Math.ceil(box.cap), img.height - top) })
    .flatten({ background: '#fff' })
    .toColourspace('b-w')
    .raw()
    .toBuffer()
  let sum = 0
  let squares = 0
  for (const v of px) { sum += v; squares += v * v }
  const mean = sum / px.length
  return { mean: mean / 255, spread: Math.sqrt(Math.max(0, squares / px.length - mean * mean)) / 255 }
}

/** Umbra crește cu luminozitatea și cu aglomerația fundalului; gradientul apare doar pe fundal foarte luminos. */
export function legibility(mean: number, spread: number) {
  return {
    shadow: clamp(0.32 + 0.5 * mean + 0.5 * spread, 0.35, 0.9),
    gradient: mean + spread * 0.4 <= SIGN.gradientFrom ? 0 : clamp(((mean + spread * 0.4 - SIGN.gradientFrom) / (1 - SIGN.gradientFrom)) * SIGN.gradientMax + 0.08, 0, SIGN.gradientMax),
  }
}

/** Suprapunerea SVG: doar dreptunghiul din jurul textului, nu toată poza (memorie puțină). */
export function signOverlay(img: { width: number; height: number }, box: SignBox, tone: { shadow: number; gradient: number }, glyphs: Glyphs = SIGN_GLYPHS) {
  const { cap } = box
  const left = Math.max(0, Math.floor(box.left - cap * 4))
  const top = Math.max(0, Math.floor(box.top - cap * 2.4))
  const width = Math.min(img.width - left, Math.ceil(box.width + cap * 8))
  const height = img.height - top
  const x = box.left - left
  const y = box.top - top
  const s = cap / 100
  const at = (dx: number, dy: number) => `translate(${(x + dx).toFixed(2)} ${(y + dy).toFixed(2)}) scale(${s.toFixed(5)})`
  const region = `filterUnits="userSpaceOnUse" x="0" y="0" width="${width}" height="${height}"`
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
<defs>
<filter id="soft" ${region}><feGaussianBlur stdDeviation="${(cap * 0.2).toFixed(2)}"/></filter>
<filter id="tight" ${region}><feGaussianBlur stdDeviation="${Math.max(0.6, cap * 0.045).toFixed(2)}"/></filter>
<radialGradient id="g"><stop offset="0" stop-color="#000" stop-opacity="${tone.gradient.toFixed(3)}"/><stop offset=".45" stop-color="#000" stop-opacity="${(tone.gradient * 0.78).toFixed(3)}"/><stop offset=".7" stop-color="#000" stop-opacity="${(tone.gradient * 0.36).toFixed(3)}"/><stop offset=".88" stop-color="#000" stop-opacity="${(tone.gradient * 0.08).toFixed(3)}"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
<path id="t" d="${glyphs.d}"/>
</defs>
${tone.gradient > 0 ? `<ellipse cx="${(x + box.width / 2).toFixed(1)}" cy="${(y + cap / 2).toFixed(1)}" rx="${(width / 2).toFixed(1)}" ry="${(cap * 2.6).toFixed(1)}" fill="url(#g)"/>` : ''}
<g filter="url(#soft)"><use href="#t" transform="${at(0, cap * 0.05)}" fill="#000" stroke="#000" stroke-width="9" opacity="${tone.shadow.toFixed(3)}"/></g>
<g filter="url(#tight)"><use href="#t" transform="${at(cap * 0.03, cap * 0.045)}" fill="#000" opacity="${(tone.shadow * 0.75).toFixed(3)}"/></g>
<use href="#t" transform="${at(0, 0)}" fill="#fff" fill-opacity="${SIGN.opacity}"/>
</svg>`
  return { input: Buffer.from(svg), left, top }
}

/** Pasul de semn din pipeline: primește pixelii finali (orientați, redimensionați) și întoarce pixelii cu semn sau motivul omiterii. */
export async function applySign(img: RawImage, kind: 'main' | 'thumb', glyphs: Glyphs = SIGN_GLYPHS): Promise<{ image: RawImage; skip: SignSkip | null }> {
  const box = signLayout(img.width, img.height, glyphs.width / 100, kind)
  if (typeof box === 'string') return { image: img, skip: box }
  const band = await measureBand(img, box)
  const overlay = signOverlay(img, box, legibility(band.mean, band.spread), glyphs)
  // composite adaugă canal alfa; îl scoatem la pozele care nu aveau transparență
  const signed = sharp(img.data, { raw: { width: img.width, height: img.height, channels: img.channels } }).composite([overlay])
  const data = await (img.channels === 3 ? signed.removeAlpha() : signed).raw().toBuffer()
  return { image: { ...img, data }, skip: null }
}

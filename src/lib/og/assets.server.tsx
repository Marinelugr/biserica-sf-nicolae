// Elementele comune ale imaginilor OG (Satori/ImageResponse): paleta, stema, fonturile Cormorant.
// Folosite de /og/biblie și /og/programe-de-rugaciune.
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

// Paleta site-ului: --ink, --gold, --bg și gradientul cardurilor din globals.css.
export const INK = '#f4ecda'
export const GOLD = '#e0b84a'
export const BACKGROUND = 'radial-gradient(ellipse 100% 120% at 50% 0%, #17295f 0%, #0a1330 60%, #050a1a 100%)'

// Stema din antet (src/components/layout/Header.tsx), păstrată proporțional la 150 px înălțime.
export const MARK = { file: 'logo-mark.png', width: 73, height: 150 }

export const FOOTER_SPACING = 5.6 // 0,2 em la 28 px

// Câte un nume pentru fiecare subset: Satori păstrează un singur font per nume, greutate și stil,
// iar o glifă negăsită duce la fontul de rezervă, descărcat de @vercel/og de pe rețea.
const FAMILY: Record<string, string> = { latin: 'Cormorant', 'latin-ext': 'Cormorant Ext', cyrillic: 'Cormorant Cyrillic' }
export const FONT_STACK = Object.values(FAMILY).map(name => `"${name}"`).join(', ')
const FONT_FILES = [
  { subset: 'latin', weight: 600, style: 'normal' },
  { subset: 'latin-ext', weight: 600, style: 'normal' },
  { subset: 'cyrillic', weight: 600, style: 'normal' },
  { subset: 'latin', weight: 500, style: 'normal' },
  { subset: 'latin-ext', weight: 500, style: 'normal' },
  { subset: 'cyrillic', weight: 500, style: 'normal' },
  { subset: 'latin', weight: 500, style: 'italic' },
  { subset: 'cyrillic', weight: 500, style: 'italic' },
] as const

// Citite o singură dată; în standalone, public/ stă lângă server.js, care face chdir acolo.
let assets: ReturnType<typeof loadAssets> | undefined
/** Citite o singură dată pe proces. */
export function ogAssets() {
  assets ??= loadAssets()
  return assets
}
async function loadAssets() {
  const pub = (name: string) => readFile(join(process.cwd(), 'public', name))
  const [mark, ...fonts] = await Promise.all([
    pub(MARK.file),
    ...FONT_FILES.map(f => pub(`og/CormorantGaramond-${f.weight}-${f.style}-${f.subset}.ttf`)),
  ])
  return {
    mark: `data:image/png;base64,${mark.toString('base64')}`,
    fonts: FONT_FILES.map((f, i) => ({ name: FAMILY[f.subset], data: fonts[i], weight: f.weight, style: f.style })),
  }
}

/** Un rând centrat, poziționat de sus. */
export function Line({ top, children, style }: { top: number; children: React.ReactNode; style: React.CSSProperties }) {
  return <div style={{ position: 'absolute', top, left: 0, right: 0, display: 'flex', justifyContent: 'center', ...style }}>{children}</div>
}


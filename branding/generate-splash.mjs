// Imaginile de pornire pentru iPhone (apple-touch-startup-image): logo-ul pe fundalul aplicației, câte una per ecran.
// Lista ecranelor (lățime, înălțime, densitate) e în src/lib/mobile/splash.json. Rulare din rădăcină: node branding/generate-splash.mjs
import fs from 'node:fs'
import sharp from 'sharp'

const OUT = 'public/admin/splash'
fs.mkdirSync(OUT, { recursive: true })
for (const [w, h, dpr] of JSON.parse(fs.readFileSync('src/lib/mobile/splash.json', 'utf8'))) {
  const [W, H] = [w * dpr, h * dpr]
  const logo = await sharp('branding/logo-mark.png').resize({ height: Math.round(H * 0.17) }).toBuffer()
  await sharp({ create: { width: W, height: H, channels: 3, background: '#0D0905' } })
    .composite([{ input: logo, gravity: 'centre' }]).png({ palette: true, compressionLevel: 9 }).toFile(`${OUT}/${W}x${H}.png`)
}

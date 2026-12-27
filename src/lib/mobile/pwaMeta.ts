import type { Metadata, Viewport } from 'next'
import splash from './splash.json'

// Meta comune pentru /admin/mobil și scheletul offline. Imaginile de pornire: branding/generate-splash.mjs.
export const appleWebApp: NonNullable<Metadata['appleWebApp']> = {
  capable: true,
  title: 'PM Admin',
  statusBarStyle: 'black-translucent',
  startupImage: splash.map(([w, h, dpr]) => ({
    url: `/admin/splash/${w * dpr}x${h * dpr}.png`,
    media: `(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${dpr}) and (orientation: portrait)`,
  })),
}

export const mobileViewport: Viewport = {
  themeColor: '#0D0905',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  colorScheme: 'dark',
}

import type { NextConfig } from "next";

// Domeniul canonic. Vechiul domeniu (biserica-sf-nicolae.org) și www-urile
// redirecționează permanent aici, păstrând path-ul și query-ul.
const CANONICAL_ORIGIN = 'https://parintelemarin.com'
const REDIRECTED_HOSTS = [
  'biserica-sf-nicolae.org',
  'www.biserica-sf-nicolae.org',
  'www.parintelemarin.com',
]

// Storage-ul din care vin pozele și în care telefonul trimite direct videoclipurile (URL semnat).
const STORAGE_ORIGINS = ['https://*.supabase.co', ...(process.env.SUPABASE_URL ? [new URL(process.env.SUPABASE_URL).origin] : [])].join(' ')

// CSP pentru aplicația de pe telefon (/admin/mobil și scheletul ei offline). Next pune scripturi inline fără nonce, de
// aceea 'unsafe-inline'; `eval`, scripturile, conexiunile și cadrele străine rămân blocate. blob: = previzualizări, HEIC.
const APP_CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data: https: " + STORAGE_ORIGINS,
  "media-src 'self' blob: " + STORAGE_ORIGINS,
  "connect-src 'self' " + STORAGE_ORIGINS,
  "worker-src 'self' blob:",
  "font-src 'self' data:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ')

const ADMIN_HEADERS = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
]
const APP_HEADERS = [
  ...ADMIN_HEADERS,
  { key: 'Content-Security-Policy', value: APP_CSP },
  { key: 'Referrer-Policy', value: 'same-origin' },
  // camera se deschide prin <input capture>; microfonul e pentru dictare
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(self), geolocation=(), payment=(), usb=()' },
]

const nextConfig: NextConfig = {
  output: 'standalone',
  images: {
    remotePatterns: [
      { protocol: 'https', hostname: '*.supabase.co', pathname: '/storage/v1/object/public/**' },
    ],
    formats: ['image/webp'],
    minimumCacheTTL: 60 * 60 * 24 * 365,
    qualities: [60, 75, 90],
  },
  async headers() {
    return [
      { source: '/admin/:path*', headers: ADMIN_HEADERS },
      { source: '/admin/mobil/:path*', headers: APP_HEADERS },
      { source: '/m/aplicatie', headers: APP_HEADERS },
      { source: '/admin/sw-mobil.js', headers: [{ key: 'Cache-Control', value: 'no-cache' }] },
    ]
  },
  async redirects() {
    return [
      // Rutele /api/cron/* sunt excluse: cron-urile Vercel nu urmează redirecturi.
      ...REDIRECTED_HOSTS.map(host => ({
        source: '/:path((?!api/cron/).*)',
        has: [{ type: 'host' as const, value: host }],
        destination: `${CANONICAL_ORIGIN}/:path`,
        permanent: true,
      })),
      // „Media" a fost unificat în „Video" — evită linkuri moarte din bookmark-uri vechi
      { source: '/admin/media', destination: '/admin/video', permanent: false },
      { source: '/admin/media/:path*', destination: '/admin/video', permanent: false },
      // Pagina Live a fost scoasă (2026-10-23) — linkurile vechi (Facebook, WhatsApp) duc la Video.
      // Și variantele cu limbă: redirecturile de aici rulează înaintea src/proxy.ts.
      { source: '/live', destination: '/video', permanent: true },
      { source: '/ru/live', destination: '/ru/video', permanent: true },
      { source: '/en/live', destination: '/en/video', permanent: true },
    ]
  },
};

export default nextConfig;

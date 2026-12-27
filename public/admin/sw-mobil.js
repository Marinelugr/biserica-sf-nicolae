/* Service worker pentru aplicația de admin de pe telefon (/admin/mobil). Vezi docs/pwa-mobil.md.
 *
 * În cache intră DOAR fișiere publice, aceleași pentru oricine:
 *  - scheletul aplicației (/m/aplicatie: pagină publică, fără date și fără sesiune), ecranul „Ești offline”, iconițele;
 *  - fișierele statice /_next/static/* (au hash în nume, nu se schimbă niciodată).
 * NICIODATĂ: paginile de sub login (/admin/...), răspunsurile /api/*, RSC, redirecturi, erori, cereri non-GET.
 * Paginile vin mereu din rețea; scheletul apare doar când rețeaua lipsește (sau nu răspunde în 8 s).
 *
 * Versiunea vine din adresa de înregistrare (?v=<id-ul build-ului>): la fiecare deploy se instalează un worker nou,
 * iar cache-urile vechi se șterg.
 */
const VERSION = (new URL(self.location.href).searchParams.get('v') || 'dev').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64)
const CACHE = 'pm-mobil-' + VERSION
const SHELL = '/m/aplicatie'
const OFFLINE = '/admin/offline.html'
const PUBLIC_FILES = [OFFLINE, '/logo.png', '/admin/icons/icon-192.png', '/admin/icons/apple-touch-icon.png']
const APP_PATHS = ['/admin/mobil', '/admin/mobil/nou', '/admin/mobil/instaleaza']
const SLOW_MS = 8000

/** Răspuns bun de pus în cache: 200, direct (fără redirect către login), de pe același site. */
function cacheable(res) {
  return res && res.status === 200 && res.type === 'basic' && !res.redirected
}

async function add(cache, path) {
  const res = await fetch(path, { credentials: 'omit', cache: 'no-cache' })
  if (!cacheable(res)) throw new Error('nu se poate păstra: ' + path)
  await cache.put(path, res.clone())
  return res
}

/** Scheletul împreună cu toate fișierele JS/CSS/fonturi pe care le cere, ca să pornească și complet offline. */
async function precache() {
  const cache = await caches.open(CACHE)
  const html = await (await add(cache, SHELL)).text()
  const assets = new Set((html.match(/\/_next\/static\/[A-Za-z0-9_\-./~%[\]()]+?\.(?:js|css|woff2)/g) || []))
  await Promise.all([...PUBLIC_FILES, ...assets].map(p => add(cache, p)))
}

self.addEventListener('install', event => {
  // dacă nu se poate descărca tot (rețea slabă), instalarea eșuează și browserul reia mai târziu; rămâne versiunea veche
  event.waitUntil(precache().then(() => self.skipWaiting()))
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('pm-mobil-') && k !== CACHE) await caches.delete(k)
    await self.clients.claim()
  })())
})

async function fromCache(path) {
  return (await caches.open(CACHE)).match(path)
}

async function page(req, isApp) {
  const fallback = () => fromCache(isApp ? SHELL : OFFLINE)
  let timer
  const slow = new Promise(resolve => { timer = setTimeout(() => resolve('slow'), SLOW_MS) })
  const net = fetch(req)
  try {
    const first = await (isApp ? Promise.race([net, slow]) : net)
    if (first !== 'slow') return first
    net.catch(() => {})
    return (await fallback()) || (await net)
  } catch (err) {
    const hit = await fallback()
    if (hit) return hit
    throw err
  } finally {
    clearTimeout(timer)
  }
}

self.addEventListener('fetch', event => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return

  if (req.mode === 'navigate') {
    if (!/^\/admin(\/|$)/.test(url.pathname)) return
    event.respondWith(page(req, APP_PATHS.includes(url.pathname.replace(/\/$/, ''))))
    return
  }

  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE)
      const hit = await cache.match(url.pathname)
      if (hit) return hit
      const res = await fetch(req)
      if (cacheable(res)) await cache.put(url.pathname, res.clone())
      return res
    })())
    return
  }

  if (PUBLIC_FILES.includes(url.pathname)) {
    event.respondWith(fetch(req).catch(async err => {
      const hit = await fromCache(url.pathname)
      if (hit) return hit
      throw err
    }))
  }
  // orice altceva (alte pagini, RSC, imagini din Storage): direct la rețea, fără cache
})

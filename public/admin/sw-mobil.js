/* Service worker pentru aplicația de admin de pe telefon (/admin/mobil). Vezi docs/pwa-mobil.md.
 *
 * Reguli (intenționat minimale):
 *  - Se păstrează în cache DOAR „scheletul” paginilor /admin/mobil (HTML fără date: postările și ciornele vin din API)
 *    și fișierele statice /_next/static/* (au hash în nume, nu se schimbă niciodată).
 *  - NICIODATĂ răspunsuri /api/*, alte pagini de admin, răspunsuri cu redirect, erori sau cereri non-GET.
 *  - Pagina: întâi rețeaua; din cache doar când rețeaua lipsește (offline), ca să poți scrie ciorna.
 */
const VERSION = 'pm-mobil-v1'
const SHELL = 'pm-mobil-shell-' + VERSION
const STATIC = 'pm-mobil-static-' + VERSION
const SHELL_PATHS = ['/admin/mobil', '/admin/mobil/nou', '/admin/mobil/instaleaza']

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keep = new Set([SHELL, STATIC])
    for (const k of await caches.keys()) if (k.startsWith('pm-mobil-') && !keep.has(k)) await caches.delete(k)
    await self.clients.claim()
  })())
})

/** Pagina cere (după login) să fie pus în cache scheletul tuturor ecranelor, ca să se deschidă și offline. */
async function warmShell() {
  const cache = await caches.open(SHELL)
  await Promise.all(SHELL_PATHS.map(async p => {
    try {
      const res = await fetch(p, { credentials: 'same-origin', redirect: 'follow' })
      if (cacheable(res)) await cache.put(self.location.origin + p, res)
    } catch { /* offline: rămâne ce era */ }
  }))
}

self.addEventListener('message', event => {
  if (event.data === 'warm-shell') event.waitUntil(warmShell())
})

function isShell(url) {
  return url.origin === self.location.origin && SHELL_PATHS.includes(url.pathname.replace(/\/$/, ''))
}

function isStatic(url) {
  return url.origin === self.location.origin && url.pathname.startsWith('/_next/static/')
}

/** Răspuns bun de pus în cache: 200, direct (fără redirect către login), de pe același site. */
function cacheable(res) {
  return res && res.status === 200 && res.type === 'basic' && !res.redirected
}

self.addEventListener('fetch', event => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/api/')) return // niciodată API (date autentificate)

  if (req.mode === 'navigate' && isShell(url)) {
    event.respondWith((async () => {
      const key = url.origin + url.pathname.replace(/\/$/, '') // fără query: același schelet
      try {
        const res = await fetch(req)
        if (cacheable(res)) {
          const cache = await caches.open(SHELL)
          await cache.put(key, res.clone())
        }
        return res
      } catch (err) {
        const hit = await caches.match(key, { cacheName: SHELL })
        if (hit) return hit
        throw err
      }
    })())
    return
  }

  if (isStatic(url) && !url.search.includes('_rsc')) {
    event.respondWith((async () => {
      const cache = await caches.open(STATIC)
      const hit = await cache.match(req)
      if (hit) return hit
      const res = await fetch(req)
      if (cacheable(res)) {
        await cache.put(req, res.clone())
        const keys = await cache.keys()
        for (const k of keys.slice(0, Math.max(0, keys.length - 400))) await cache.delete(k) // fișierele vechi (deploy-uri anterioare)
      }
      return res
    })())
  }
  // orice altceva (alte pagini admin, RSC, imagini din Storage): direct la rețea, fără cache
})

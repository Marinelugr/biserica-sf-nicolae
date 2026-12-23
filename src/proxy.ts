import { NextResponse } from 'next/server'
import type { NextRequest, NextFetchEvent } from 'next/server'
import { auth } from '@/auth'
import { untranslatePath } from '@/lib/i18n/slugs'

// next-auth's `auth` export is typed via a rest-tuple union (NextApiRequest, GetServerSidePropsContext, etc.)
// that TS can't resolve against a plain (request, event) call; narrow it to the proxy-shaped overload it's actually used as.
const adminAuth = auth as unknown as (
  request: NextRequest,
  event: NextFetchEvent
) => Promise<Response | undefined> | Response | undefined

const locales = ['ro', 'ru', 'en'] as const
type Locale = typeof locales[number]
const defaultLocale: Locale = 'ro'

function isLocale(value: string): value is Locale {
  return (locales as readonly string[]).includes(value)
}

/** Pagini fără header/footer (layout-ul rădăcină citește antetul). Vezi src/app/m/[token]. */
const BARE_HEADER = 'x-pm-bare'

function isBarePath(pathname: string) {
  return pathname === '/m' || pathname.startsWith('/m/')
}

/** Antetul nu poate fi trimis din afară: se șterge la toate cererile și se pune doar pe /m/*. */
function forwardHeaders(request: NextRequest, bare: boolean): Headers {
  const headers = new Headers(request.headers)
  headers.delete(BARE_HEADER)
  if (bare) headers.set(BARE_HEADER, '1')
  return headers
}

export function proxy(request: NextRequest, event: NextFetchEvent) {
  const { pathname } = request.nextUrl

  if (isBarePath(pathname)) {
    const res = NextResponse.next({ request: { headers: forwardHeaders(request, true) } })
    res.headers.set('X-Robots-Tag', 'noindex, nofollow')
    res.headers.set('Referrer-Policy', 'no-referrer')
    res.headers.set('Cache-Control', 'no-store')
    return res
  }

  if (pathname === '/admin' || pathname.startsWith('/admin/')) {
    return adminAuth(request, event)
  }

  const segments = pathname.split('/')
  const maybeLocale = segments[1]

  if (isLocale(maybeLocale)) {
    const localizedRest = '/' + segments.slice(2).join('/')
    const canonicalRest = untranslatePath(localizedRest, maybeLocale)

    if (maybeLocale === defaultLocale) {
      const url = request.nextUrl.clone()
      url.pathname = canonicalRest
      return NextResponse.redirect(url, 301)
    }

    const url = request.nextUrl.clone()
    url.pathname = canonicalRest
    const res = NextResponse.rewrite(url, { request: { headers: forwardHeaders(request, false) } })
    res.cookies.set('locale', maybeLocale, { path: '/', maxAge: 31536000, sameSite: 'lax' })
    return res
  }

  const res = NextResponse.next({ request: { headers: forwardHeaders(request, false) } })
  res.cookies.set('locale', defaultLocale, { path: '/', maxAge: 31536000, sameSite: 'lax' })
  return res
}

export const config = {
  matcher: ['/((?!_next|api|favicon.ico|.*\\..*).*)'],
}

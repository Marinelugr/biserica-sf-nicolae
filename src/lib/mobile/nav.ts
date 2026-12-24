// Unde ajungi după login: pagina cerută (doar din /admin, fără redirecționări în afară),
// iar în aplicația instalată (standalone) implicit /admin/mobil.

export function safeAdminNext(next: string | null | undefined): string | null {
  if (!next || next.length > 200) return null
  if (!/^\/admin(\/[A-Za-z0-9/_-]*)?(\?[A-Za-z0-9=&_-]*)?$/.test(next)) return null
  if (next.startsWith('//') || next.startsWith('/admin/login')) return null
  return next
}

export function afterLoginPath(search: string, standalone: boolean): string {
  const next = safeAdminNext(new URLSearchParams(search).get('next'))
  return next ?? (standalone ? '/admin/mobil' : '/admin')
}

export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
}

'use client'
// Cadrul și stilurile comune ale paginilor de admin „Programe de rugăciune” (aceeași paletă ca restul adminului).
import AdminSidebar from '@/components/admin/AdminSidebar'
import AdminSignOutButton from '@/components/admin/AdminSignOutButton'

export const C = { bg: '#0D0905', panel: '#110C07', line: '#2A1A0A', ink: '#F2EBD9', mute: '#B49A6A', gold: '#C9A84C', red: '#8B1A1A', ok: '#4ACA4A', warn: '#E0A030' }
export const inp: React.CSSProperties = { width: '100%', backgroundColor: '#1A1008', border: `1px solid ${C.line}`, borderRadius: 6, padding: '0.6rem 0.75rem', color: C.ink, fontSize: 16, fontFamily: 'Georgia, serif', boxSizing: 'border-box', minHeight: 44 }
export const lbl: React.CSSProperties = { display: 'block', color: C.mute, fontSize: 14, marginBottom: 6, fontFamily: 'Georgia, serif' }
export const btn: React.CSSProperties = { backgroundColor: C.red, color: C.ink, border: 'none', borderRadius: 6, padding: '0.55rem 1.1rem', fontFamily: 'Georgia, serif', fontSize: 15, cursor: 'pointer', minHeight: 44 }
export const ghost: React.CSSProperties = { backgroundColor: 'transparent', color: C.mute, border: `1px solid ${C.line}`, borderRadius: 6, padding: '0.5rem 0.9rem', fontFamily: 'Georgia, serif', fontSize: 15, cursor: 'pointer', minHeight: 44 }
export const card: React.CSSProperties = { backgroundColor: C.panel, border: `1px solid ${C.line}`, borderRadius: 10, padding: '1rem' }

export function AdminFrame({ crumbs, title = 'Programe de rugăciune', children }: { crumbs: { href?: string; label: string }[]; title?: string; children: React.ReactNode }) {
  return (
    <div style={{ display: 'flex', minHeight: '100%', backgroundColor: C.bg }}>
      <AdminSidebar />
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <header style={{ backgroundColor: '#0A0704', borderBottom: '1px solid #1E1208', padding: '0.875rem 1rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <span style={{ color: C.gold, fontSize: '1rem', fontFamily: 'Georgia, serif' }}>☦ Admin — {title}</span>
          <AdminSignOutButton />
        </header>
        <nav aria-label="Breadcrumb" style={{ backgroundColor: '#0A0704', borderBottom: '1px solid #1A1008', padding: '0.4rem 1rem', display: 'flex', gap: 8, flexWrap: 'wrap', fontFamily: 'Georgia, serif', fontSize: 14 }}>
          {crumbs.map((c, i) => (
            <span key={i} style={{ display: 'flex', gap: 8, color: C.mute }}>
              {i > 0 && <span aria-hidden="true">›</span>}
              {c.href ? <a href={c.href} style={{ color: C.mute }}>{c.label}</a> : <span style={{ color: C.ink }}>{c.label}</span>}
            </span>
          ))}
        </nav>
        <main style={{ flex: 1, boxSizing: 'border-box', width: '100%', maxWidth: 980, fontFamily: 'Georgia, serif', color: C.ink }} className="p-4 sm:px-8 sm:py-6">
          {children}
        </main>
      </div>
    </div>
  )
}

export function Notice({ msg }: { msg: { text: string; type: 'ok' | 'error' } | null }) {
  return (
    <p role={msg?.type === 'error' ? 'alert' : 'status'} style={{ minHeight: 24, margin: '0 0 12px', color: msg?.type === 'error' ? '#F08080' : C.ok, fontSize: 15 }}>
      {msg ? (msg.type === 'ok' ? '✓ ' : '✗ ') + msg.text : ''}
    </p>
  )
}

/** fetch JSON cu mesajul de eroare al serverului. */
export async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) }, cache: 'no-store' })
  const data = await res.json().catch(() => ({}))
  if (res.status === 401) throw new Error('Sesiunea a expirat. Intră din nou în admin.')
  if (!res.ok) throw new Error((data as { error?: string }).error || `Eroare ${res.status}`)
  return data as T
}

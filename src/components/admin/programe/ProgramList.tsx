'use client'

import { useCallback, useEffect, useState } from 'react'
import { GROUP_META, GROUPS, KIND_LABEL, type ItemKind, type ProgramGroup } from '@/lib/prayer/meta'
import { slugify } from '@/lib/prayer/labels'
import { AdminFrame, api, btn, C, card, ghost, inp, lbl, Notice } from './ui'

interface Row { id: string; slug: string; title: string; group: ProgramGroup; order: number; published: boolean; _count: { items: number } }
interface Unlinked { id: string; label: string; kind: ItemKind; program: { id: string; title: string } }

export default function ProgramList() {
  const [data, setData] = useState<{ programs: Row[]; unlinked: Unlinked[] } | null>(null)
  const [msg, setMsg] = useState<{ text: string; type: 'ok' | 'error' } | null>(null)
  const [form, setForm] = useState({ title: '', slug: '', group: 'SANATATE' as ProgramGroup })
  const [busy, setBusy] = useState(false)
  const [filter, setFilter] = useState('')

  const load = useCallback(async () => {
    try { setData(await api('/api/admin/programe-rugaciune')) } catch (e) { setMsg({ text: (e as Error).message, type: 'error' }) }
  }, [])
  useEffect(() => { void Promise.resolve().then(load) }, [load])

  async function create(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    try {
      const r = await api<{ id: string }>('/api/admin/programe-rugaciune', { method: 'POST', body: JSON.stringify({ title: form.title, slug: form.slug || undefined, group: form.group }) })
      window.location.href = `/admin/programe-rugaciune/${r.id}`
    } catch (err) { setMsg({ text: (err as Error).message, type: 'error' }); setBusy(false) }
  }

  async function togglePublished(p: Row) {
    try {
      await api(`/api/admin/programe-rugaciune/${p.id}`, { method: 'PATCH', body: JSON.stringify({ published: !p.published }) })
      setMsg({ text: p.published ? `„${p.title}” nu mai e public.` : `„${p.title}” e public.`, type: 'ok' })
      await load()
    } catch (e) { setMsg({ text: (e as Error).message, type: 'error' }) }
  }

  const words = filter.toLowerCase().split(/\s+/).filter(Boolean)
  const programs = (data?.programs ?? []).filter(p => words.every(w => `${p.title} ${p.slug}`.toLowerCase().includes(w)))

  return (
    <AdminFrame crumbs={[{ href: '/admin', label: 'Admin' }, { label: 'Programe de rugăciune' }]}>
      <h1 style={{ color: C.gold, fontSize: 26, margin: '0 0 6px' }}>Programe de rugăciune</h1>
      <p style={{ color: C.mute, margin: '0 0 16px', lineHeight: 1.5 }}>
        Programele apar pe <a href="/programe-de-rugaciune" target="_blank" rel="noreferrer" style={{ color: C.gold }}>/programe-de-rugaciune</a> doar când sunt publicate.
      </p>
      <Notice msg={msg} />

      <form onSubmit={create} style={{ ...card, display: 'grid', gap: 12, marginBottom: 20 }} aria-label="Program nou">
        <strong style={{ color: C.gold }}>＋ Program nou</strong>
        <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))' }}>
          <label><span style={lbl}>Titlu</span>
            <input style={inp} required maxLength={200} value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} name="title" />
          </label>
          <label><span style={lbl}>Adresa (slug) — opțional</span>
            <input style={inp} maxLength={120} value={form.slug} placeholder={slugify(form.title) || 'se generează din titlu'} onChange={e => setForm(f => ({ ...f, slug: e.target.value }))} name="slug" />
          </label>
          <label><span style={lbl}>Grupa</span>
            <select style={inp} value={form.group} onChange={e => setForm(f => ({ ...f, group: e.target.value as ProgramGroup }))} name="group">
              {GROUPS.map(g => <option key={g} value={g}>{GROUP_META[g].label}</option>)}
            </select>
          </label>
        </div>
        <div><button type="submit" style={btn} disabled={busy}>{busy ? 'Se creează…' : 'Creează și adaugă rugăciuni'}</button></div>
      </form>

      {data && data.unlinked.length > 0 && (
        <details style={{ ...card, marginBottom: 20, borderColor: '#6B4A10' }} data-testid="de-legat">
          <summary style={{ cursor: 'pointer', color: C.warn, minHeight: 32 }}>De legat: {data.unlinked.length} {data.unlinked.length === 1 ? 'element fără' : 'elemente fără'} text din bibliotecă</summary>
          <p style={{ color: C.mute, fontSize: 14, margin: '8px 0' }}>Acatiste, paraclise și canoane care nu trimit încă la textul lor. Adaugă textul în Bibliotecă (dacă lipsește), apoi alege-l în program.</p>
          <ul style={{ listStyle: 'none', padding: 0, margin: 0 }}>
            {data.unlinked.map(u => (
              <li key={u.id} style={{ borderTop: `1px solid ${C.line}`, padding: '8px 0', display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'space-between' }}>
                <span><span style={{ color: C.mute }}>{u.program.title} · {KIND_LABEL[u.kind]}:</span> {u.label}</span>
                <a href={`/admin/programe-rugaciune/${u.program.id}#item-${u.id}`} style={{ color: C.gold }}>Alege textul →</a>
              </li>
            ))}
          </ul>
        </details>
      )}

      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 10 }}>
        <strong style={{ color: C.gold }}>{data ? `${data.programs.length} programe` : 'Se încarcă…'}</strong>
        <input style={{ ...inp, maxWidth: 280 }} type="search" placeholder="Filtrează…" aria-label="Filtrează programele" value={filter} onChange={e => setFilter(e.target.value)} />
      </div>
      <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 8 }} data-testid="admin-programs">
        {programs.map(p => (
          <li key={p.id} style={{ ...card, display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', padding: '0.75rem 1rem' }}>
            <a href={`/admin/programe-rugaciune/${p.id}`} style={{ color: C.ink, flex: '1 1 220px', minWidth: 0, overflowWrap: 'anywhere', fontSize: 17 }}>{p.title}</a>
            <span style={{ color: C.mute, fontSize: 14 }}>{GROUP_META[p.group].label} · {p._count.items} el.</span>
            <button type="button" style={{ ...ghost, color: p.published ? C.ok : C.mute, borderColor: p.published ? '#1A5A1A' : C.line }} onClick={() => togglePublished(p)} aria-pressed={p.published} aria-label={`${p.published ? 'Depublică' : 'Publică'} „${p.title}”`}>
              {p.published ? '● Publicat' : '○ Nepublicat'}
            </button>
          </li>
        ))}
      </ul>
    </AdminFrame>
  )
}

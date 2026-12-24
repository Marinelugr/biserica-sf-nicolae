'use client'

import { useCallback, useEffect, useState } from 'react'
import { DndContext, closestCenter, KeyboardSensor, PointerSensor, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core'
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GROUP_META, GROUPS, KIND_LABEL, KINDS, LINKABLE_KINDS, type ItemKind, type ProgramGroup } from '@/lib/prayer/meta'
import { AdminFrame, api, btn, C, card, ghost, inp, lbl, Notice } from './ui'

interface Book { id: string; slug: string; titleRo: string; type?: string }
interface Item { id: string; order: number; kind: ItemKind; label: string; frequency: string | null; rotates: boolean; note: string | null; linkedContentId: string | null; linkedContent: Book | null }
interface Program { id: string; slug: string; title: string; group: ProgramGroup; intro: string | null; durationDays: number; acatistRotation: boolean; order: number; published: boolean; items: Item[] }
type Msg = { text: string; type: 'ok' | 'error' } | null

const BASE = '/api/admin/programe-rugaciune'

function BookPicker({ item, onPick }: { item: Item; onPick: (id: string | null) => void }) {
  const [q, setQ] = useState('')
  const [books, setBooks] = useState<Book[] | null>(null)
  const [err, setErr] = useState('')

  const search = useCallback(async (query: string) => {
    try {
      const p = new URLSearchParams({ q: query, kind: item.kind, label: item.label })
      setBooks((await api<{ books: Book[] }>(`${BASE}/books?${p}`)).books)
      setErr('')
    } catch (e) { setErr((e as Error).message) }
  }, [item.kind, item.label])
  // Deschis: sugestiile potrivirii automate
  useEffect(() => { void Promise.resolve().then(() => search('')) }, [search])

  return (
    <div style={{ display: 'grid', gap: 8, marginTop: 8 }} data-testid="book-picker">
      <form role="search" onSubmit={e => { e.preventDefault(); void search(q) }} style={{ display: 'flex', gap: 8 }}>
        <input style={inp} type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Caută în bibliotecă (ex. Spiridon)" aria-label="Caută textul în bibliotecă" />
        <button type="submit" style={ghost}>Caută</button>
      </form>
      {err && <p role="alert" style={{ color: '#F08080', margin: 0 }}>{err}</p>}
      {books && (books.length === 0
        ? <p style={{ color: C.mute, margin: 0, fontSize: 14 }}>{q ? 'Niciun text găsit.' : 'Nicio potrivire automată. Caută după un cuvânt din titlu.'}</p>
        : <ul style={{ listStyle: 'none', padding: 0, margin: 0, maxHeight: 260, overflowY: 'auto', border: `1px solid ${C.line}`, borderRadius: 6 }}>
            {books.map(b => (
              <li key={b.id}>
                <button type="button" onClick={() => onPick(b.id)} style={{ ...ghost, border: 'none', borderBottom: `1px solid ${C.line}`, borderRadius: 0, width: '100%', textAlign: 'left', color: C.ink }}>
                  {b.titleRo} {b.type && <span style={{ color: C.mute, fontSize: 13 }}>· {b.type}</span>}
                </button>
              </li>
            ))}
          </ul>)}
    </div>
  )
}

function ItemForm({ initial, submitLabel, onSubmit, onCancel }: { initial: Partial<Item>; submitLabel: string; onSubmit: (v: Partial<Item>) => Promise<void>; onCancel?: () => void }) {
  const [v, setV] = useState({ kind: initial.kind ?? 'ACATIST' as ItemKind, label: initial.label ?? '', frequency: initial.frequency ?? '', rotates: initial.rotates ?? true, note: initial.note ?? '' })
  const [busy, setBusy] = useState(false)
  return (
    <form
      onSubmit={async e => { e.preventDefault(); setBusy(true); try { await onSubmit({ ...v, frequency: v.frequency || null, note: v.note || null }) } finally { setBusy(false) } }}
      style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', marginTop: 8 }}
    >
      <label><span style={lbl}>Tip</span>
        <select style={inp} value={v.kind} onChange={e => { const kind = e.target.value as ItemKind; setV(s => ({ ...s, kind, rotates: kind === 'ACATIST' })) }} name="kind">
          {KINDS.map(k => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
        </select>
      </label>
      <label style={{ gridColumn: 'span 2' }}><span style={lbl}>Text afișat (forma completă)</span>
        <input style={inp} required maxLength={300} value={v.label} onChange={e => setV(s => ({ ...s, label: e.target.value }))} name="label" />
      </label>
      <label><span style={lbl}>Frecvența (opțional)</span>
        <input style={inp} maxLength={120} value={v.frequency} placeholder="ex. de 7 ori/zi" onChange={e => setV(s => ({ ...s, frequency: e.target.value }))} name="frequency" />
      </label>
      <label style={{ display: 'flex', gap: 8, alignItems: 'center', color: C.ink, minHeight: 44 }}>
        <input type="checkbox" checked={v.rotates} onChange={e => setV(s => ({ ...s, rotates: e.target.checked }))} style={{ width: 20, height: 20 }} name="rotates" />
        Intră în rotația zilnică
      </label>
      <label style={{ gridColumn: '1 / -1' }}><span style={lbl}>Notă internă (nu apare pe site)</span>
        <input style={inp} maxLength={2000} value={v.note} onChange={e => setV(s => ({ ...s, note: e.target.value }))} name="note" />
      </label>
      <div style={{ gridColumn: '1 / -1', display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="submit" style={btn} disabled={busy}>{busy ? 'Se salvează…' : submitLabel}</button>
        {onCancel && <button type="button" style={ghost} onClick={onCancel}>Renunță</button>}
      </div>
    </form>
  )
}

function ItemRow({ item, index, count, onMove, onChanged, onMsg }: {
  item: Item; index: number; count: number; onMove: (from: number, to: number) => void
  onChanged: (p: Program) => void; onMsg: (m: Msg) => void
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.id })
  const [mode, setMode] = useState<'view' | 'edit' | 'link' | 'delete'>('view')
  const linkable = LINKABLE_KINDS.includes(item.kind)

  async function patch(body: object, okText: string) {
    try {
      onChanged(await api<Program>(`${BASE}/items/${item.id}`, { method: 'PATCH', body: JSON.stringify(body) }))
      onMsg({ text: okText, type: 'ok' })
      setMode('view')
    } catch (e) { onMsg({ text: (e as Error).message, type: 'error' }) }
  }

  return (
    <li
      ref={setNodeRef} id={`item-${item.id}`} data-testid="admin-item"
      style={{ ...card, padding: '0.6rem 0.75rem', transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.6 : 1, listStyle: 'none', scrollMarginTop: 80 }}
    >
      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
        <button type="button" {...attributes} {...listeners} aria-label={`Mută „${item.label}” (trage sau folosește săgețile)`} style={{ ...ghost, border: 'none', padding: '0.5rem', cursor: 'grab', touchAction: 'none', minWidth: 36 }}>⠿</button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ overflowWrap: 'anywhere', fontSize: 17 }}>
            {item.label}{item.frequency && <span style={{ color: C.gold }}> · {item.frequency}</span>}
          </div>
          <div style={{ color: C.mute, fontSize: 13, display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 2 }}>
            <span>{KIND_LABEL[item.kind]}</span>
            {item.rotates && <span>↻ în rotație</span>}
            {item.linkedContent
              ? <span style={{ color: C.ok }}>🔗 {item.linkedContent.titleRo}</span>
              : linkable && <span style={{ color: C.warn }} data-testid="item-unlinked">De legat</span>}
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <button type="button" style={{ ...ghost, padding: '0.2rem 0.6rem', minHeight: 36 }} disabled={index === 0} onClick={() => onMove(index, index - 1)} aria-label={`Mută „${item.label}” mai sus`}>↑</button>
          <button type="button" style={{ ...ghost, padding: '0.2rem 0.6rem', minHeight: 36 }} disabled={index === count - 1} onClick={() => onMove(index, index + 1)} aria-label={`Mută „${item.label}” mai jos`}>↓</button>
        </div>
      </div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
        <button type="button" style={ghost} onClick={() => setMode(mode === 'edit' ? 'view' : 'edit')}>Editează</button>
        <button type="button" style={ghost} onClick={() => setMode(mode === 'link' ? 'view' : 'link')}>{item.linkedContent ? 'Schimbă textul' : 'Leagă la bibliotecă'}</button>
        {item.linkedContent && <button type="button" style={ghost} onClick={() => patch({ linkedContentId: null }, 'Legătura a fost scoasă.')}>Scoate legătura</button>}
        <button type="button" style={{ ...ghost, color: '#F08080' }} onClick={() => setMode('delete')}>Șterge</button>
      </div>
      {mode === 'edit' && <ItemForm initial={item} submitLabel="Salvează elementul" onCancel={() => setMode('view')} onSubmit={v => patch(v, 'Elementul a fost salvat.')} />}
      {mode === 'link' && <BookPicker item={item} onPick={id => patch({ linkedContentId: id }, 'Textul din bibliotecă a fost legat.')} />}
      {mode === 'delete' && (
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginTop: 8 }}>
          <span>Ștergi „{item.label}” din program?</span>
          <button type="button" style={btn} onClick={async () => {
            try { onChanged(await api<Program>(`${BASE}/items/${item.id}`, { method: 'DELETE' })); onMsg({ text: 'Elementul a fost șters.', type: 'ok' }) }
            catch (e) { onMsg({ text: (e as Error).message, type: 'error' }) }
          }}>Da, șterge</button>
          <button type="button" style={ghost} onClick={() => setMode('view')}>Renunță</button>
        </div>
      )}
    </li>
  )
}

export default function ProgramEditor({ id }: { id: string }) {
  const [program, setProgram] = useState<Program | null>(null)
  const [form, setForm] = useState<Omit<Program, 'items' | 'id'> | null>(null)
  const [msg, setMsg] = useState<Msg>(null)
  const [saving, setSaving] = useState(false)
  const [adding, setAdding] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )

  const apply = useCallback((p: Program) => {
    setProgram(p)
    const { items: _i, id: _id, ...rest } = p
    void _i; void _id
    setForm(rest)
  }, [])

  useEffect(() => {
    void Promise.resolve().then(async () => {
      try { apply(await api<Program>(`${BASE}/${id}`)) } catch (e) { setMsg({ text: (e as Error).message, type: 'error' }) }
    })
  }, [id, apply])

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!form) return
    setSaving(true)
    try {
      apply(await api<Program>(`${BASE}/${id}`, { method: 'PATCH', body: JSON.stringify(form) }))
      setMsg({ text: 'Programul a fost salvat.', type: 'ok' })
    } catch (err) { setMsg({ text: (err as Error).message, type: 'error' }) } finally { setSaving(false) }
  }

  async function move(from: number, to: number) {
    if (!program || to < 0 || to >= program.items.length || from === to) return
    const items = arrayMove(program.items, from, to)
    setProgram({ ...program, items })
    try {
      apply(await api<Program>(`${BASE}/${id}/reorder`, { method: 'POST', body: JSON.stringify({ ids: items.map(i => i.id) }) }))
      setMsg({ text: 'Ordinea a fost salvată.', type: 'ok' })
    } catch (e) {
      setMsg({ text: (e as Error).message, type: 'error' })
      apply(await api<Program>(`${BASE}/${id}`))
    }
  }

  function onDragEnd(e: DragEndEvent) {
    if (!program || !e.over || e.active.id === e.over.id) return
    void move(program.items.findIndex(i => i.id === e.active.id), program.items.findIndex(i => i.id === e.over!.id))
  }

  const title = program?.title ?? 'Program'
  return (
    <AdminFrame crumbs={[{ href: '/admin', label: 'Admin' }, { href: '/admin/programe-rugaciune', label: 'Programe de rugăciune' }, { label: title }]}>
      <Notice msg={msg} />
      {!program || !form ? <p style={{ color: C.mute }}>Se încarcă…</p> : (
        <>
          <div style={{ display: 'flex', gap: 10, alignItems: 'baseline', flexWrap: 'wrap', marginBottom: 12 }}>
            <h1 style={{ color: C.gold, fontSize: 24, margin: 0, overflowWrap: 'anywhere' }}>{program.title}</h1>
            {program.published && <a href={`/programe-de-rugaciune/${program.slug}`} target="_blank" rel="noreferrer" style={{ color: C.mute, fontSize: 14 }}>Vezi pe site ↗</a>}
          </div>

          <form onSubmit={save} style={{ ...card, display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', marginBottom: 20 }} aria-label="Datele programului">
            <label style={{ gridColumn: 'span 2' }}><span style={lbl}>Titlu</span>
              <input style={inp} required maxLength={200} value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} name="title" />
            </label>
            <label><span style={lbl}>Adresa (slug)</span>
              <input style={inp} required maxLength={120} value={form.slug} onChange={e => setForm({ ...form, slug: e.target.value })} name="slug" />
            </label>
            <label><span style={lbl}>Grupa</span>
              <select style={inp} value={form.group} onChange={e => setForm({ ...form, group: e.target.value as ProgramGroup })} name="group">
                {GROUPS.map(g => <option key={g} value={g}>{GROUP_META[g].label}</option>)}
              </select>
            </label>
            <label style={{ gridColumn: '1 / -1' }}><span style={lbl}>Notă de început (opțional; ex. „cu binecuvântarea duhovnicului”)</span>
              <textarea style={{ ...inp, minHeight: 80 }} maxLength={2000} value={form.intro ?? ''} onChange={e => setForm({ ...form, intro: e.target.value })} name="intro" />
            </label>
            <label><span style={lbl}>Durata (zile)</span>
              <input style={inp} type="number" min={1} max={366} required value={form.durationDays} onChange={e => setForm({ ...form, durationDays: Number(e.target.value) })} name="durationDays" />
            </label>
            <label><span style={lbl}>Ordinea în listă</span>
              <input style={inp} type="number" min={0} max={100000} required value={form.order} onChange={e => setForm({ ...form, order: Number(e.target.value) })} name="order" />
            </label>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', minHeight: 44 }}>
              <input type="checkbox" checked={form.acatistRotation} onChange={e => setForm({ ...form, acatistRotation: e.target.checked })} style={{ width: 20, height: 20 }} name="acatistRotation" />
              Câte un acatist pe zi
            </label>
            <label style={{ display: 'flex', gap: 8, alignItems: 'center', minHeight: 44 }}>
              <input type="checkbox" checked={form.published} onChange={e => setForm({ ...form, published: e.target.checked })} style={{ width: 20, height: 20 }} name="published" />
              Publicat pe site
            </label>
            <div style={{ gridColumn: '1 / -1' }}><button type="submit" style={btn} disabled={saving}>{saving ? 'Se salvează…' : 'Salvează programul'}</button></div>
          </form>

          <h2 style={{ color: C.gold, fontSize: 20, margin: '0 0 6px' }}>Rugăciuni ({program.items.length})</h2>
          <p style={{ color: C.mute, fontSize: 14, margin: '0 0 10px' }}>Trage de ⠿ sau folosește ↑ ↓ pentru ordine. Ordinea acatistelor dă rotația zilnică.</p>
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
            <SortableContext items={program.items.map(i => i.id)} strategy={verticalListSortingStrategy}>
              <ol style={{ padding: 0, margin: 0, display: 'grid', gap: 8 }} data-testid="admin-items">
                {program.items.map((it, i) => (
                  <ItemRow key={it.id} item={it} index={i} count={program.items.length} onMove={move} onChanged={apply} onMsg={setMsg} />
                ))}
              </ol>
            </SortableContext>
          </DndContext>

          <div style={{ ...card, marginTop: 14 }}>
            {adding ? (
              <ItemForm key={program.items.length} initial={{}} submitLabel="Adaugă" onCancel={() => setAdding(false)} onSubmit={async v => {
                try {
                  apply(await api<Program>(`${BASE}/${id}/items`, { method: 'POST', body: JSON.stringify(v) }))
                  setMsg({ text: 'Elementul a fost adăugat.', type: 'ok' })
                  setAdding(false)
                } catch (e) { setMsg({ text: (e as Error).message, type: 'error' }) }
              }} />
            ) : <button type="button" style={btn} onClick={() => setAdding(true)}>＋ Adaugă rugăciune</button>}
          </div>

          <div style={{ marginTop: 28, borderTop: `1px solid ${C.line}`, paddingTop: 14, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            {confirmDelete ? (
              <>
                <span>Ștergi programul „{program.title}” cu toate elementele lui?</span>
                <button type="button" style={btn} onClick={async () => {
                  try { await api(`${BASE}/${id}`, { method: 'DELETE' }); window.location.href = '/admin/programe-rugaciune' }
                  catch (e) { setMsg({ text: (e as Error).message, type: 'error' }) }
                }}>Da, șterge programul</button>
                <button type="button" style={ghost} onClick={() => setConfirmDelete(false)}>Renunță</button>
              </>
            ) : <button type="button" style={{ ...ghost, color: '#F08080' }} onClick={() => setConfirmDelete(true)}>Șterge programul</button>}
          </div>
        </>
      )}
    </AdminFrame>
  )
}

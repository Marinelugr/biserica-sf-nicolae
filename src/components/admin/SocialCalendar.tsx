'use client'

import { useCallback, useEffect, useState } from 'react'
import type { AdminState, RunResult } from '@/lib/social-calendar/run.server'
import { AdminFrame, api, btn, C, card, ghost, Notice } from './programe/ui'

const URL_API = '/api/admin/calendar-social'
const STATUS: Record<string, { label: string; color: string }> = {
  new: { label: 'în așteptare', color: C.mute },
  posting: { label: 'se postează', color: C.warn },
  posted: { label: 'postat', color: C.ok },
  failed: { label: 'eșuat', color: '#F08080' },
  uncertain: { label: 'incert', color: C.warn },
}
const RESULT: Record<RunResult['status'], string> = {
  posted: 'Postat.', already: 'Postarea de azi există deja.', off: 'Destinația e oprită.', 'not-configured': 'Lipsește configurarea.',
  failed: 'Nu s-a postat.', uncertain: 'Nu se știe dacă s-a postat; verifică.', busy: 'O altă postare e în curs; reîncarcă pagina peste un minut.',
  'max-attempts': 'S-au făcut deja 6 încercări azi.',
}
const dayRo = (d: string) => d.split('-').reverse().join('.')
const timeRo = (iso: string) => new Date(iso).toLocaleTimeString('ro-RO', { timeZone: 'Europe/Chisinau', hour: '2-digit', minute: '2-digit' })

export default function SocialCalendar() {
  const [data, setData] = useState<AdminState | null>(null)
  const [msg, setMsg] = useState<{ text: string; type: 'ok' | 'error' } | null>(null)
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState(false)
  const [confirm, setConfirm] = useState<string | null>(null)

  const load = useCallback(async () => {
    try { setData(await api<AdminState>(URL_API)) } catch (e) { setMsg({ text: (e as Error).message, type: 'error' }) }
  }, [])
  useEffect(() => { void Promise.resolve().then(load) }, [load])

  async function act<T>(body: Record<string, unknown>, done: (r: T) => { text: string; type: 'ok' | 'error' }) {
    setBusy(true); setConfirm(null); setMsg(null)
    try {
      setMsg(done(await api<T>(URL_API, { method: 'POST', body: JSON.stringify(body) })))
      await load()
    } catch (e) { setMsg({ text: (e as Error).message, type: 'error' }) }
    setBusy(false)
  }

  return (
    <AdminFrame title="Calendarul zilei" crumbs={[{ href: '/admin', label: 'Admin' }, { label: 'Calendarul zilei' }]}>
      <h1 style={{ color: C.gold, fontSize: 26, margin: '0 0 6px' }}>Calendarul zilei</h1>
      <p style={{ color: C.mute, margin: '0 0 16px', lineHeight: 1.5 }}>Se postează singur o dată pe zi, la 04:00 (ora Chișinăului), în destinațiile pornite.</p>
      <Notice msg={msg} />
      {!data ? <p style={{ color: C.mute }}>{msg ? '' : 'Se încarcă…'}</p> : (
        <>
          <section style={{ ...card, marginBottom: 16 }} aria-label="Postarea de azi">
            <button type="button" style={ghost} aria-expanded={preview} onClick={() => { setPreview(p => !p); if (!preview) void load() }} data-testid="preview">
              {preview ? 'Ascunde postarea de azi' : 'Previzualizează postarea de azi'}
            </button>
            {preview && (
              <>
                <pre data-testid="preview-text" style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontFamily: 'Georgia, serif', fontSize: 16, lineHeight: 1.5, margin: '12px 0 8px', color: C.ink }}>{data.preview.text}</pre>
                <p style={{ color: C.mute, fontSize: 14, margin: 0 }}>{data.preview.length} de caractere{data.preview.note ? ` · ${data.preview.note}` : ''}</p>
              </>
            )}
          </section>

          <div style={{ display: 'grid', gap: 16, gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 320px), 1fr))', marginBottom: 24 }}>
            {data.destinations.map(d => {
              const today = d.last?.day === data.preview.day ? d.last : null
              const postedToday = today?.status === 'posted'
              const blocked = postedToday || today?.status === 'uncertain'
              return (
                <section key={d.id} style={card} aria-label={d.label} data-testid={`dest-${d.id}`}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                    <h2 style={{ fontSize: 20, margin: 0 }}>{d.label}</h2>
                    <button type="button" role="switch" aria-checked={d.enabled} aria-label={`Postare automată pe ${d.label}`} disabled={busy} data-testid={`toggle-${d.id}`}
                      style={{ ...ghost, minWidth: 92, color: d.enabled ? '#0D0905' : C.ink, backgroundColor: d.enabled ? C.ok : 'transparent' }}
                      onClick={() => {
                        if (!d.enabled && confirm !== `on-${d.id}`) { setConfirm(`on-${d.id}`); return }
                        void act({ action: 'toggle', destination: d.id, enabled: !d.enabled, confirmed: true }, () => ({ text: `${d.label}: ${d.enabled ? 'oprit' : 'pornit'}.`, type: 'ok' }))
                      }}>
                      {d.enabled ? 'PORNIT' : 'OPRIT'}
                    </button>
                  </div>
                  {confirm === `on-${d.id}` && (
                    <p role="status" style={{ color: C.warn, margin: '10px 0 0', lineHeight: 1.4 }}>
                      {d.id === 'facebook' ? 'Pornește doar după ce ai verificat token-ul paginii. ' : ''}Postările vor fi publice. Apasă încă o dată pe OPRIT ca să pornești.
                    </p>
                  )}
                  {d.problems.length > 0 && <p style={{ color: C.warn, margin: '10px 0 0', overflowWrap: 'anywhere' }}>Neconfigurat: {d.problems.join('; ')}.</p>}
                  <p style={{ margin: '12px 0 0', color: C.mute, lineHeight: 1.5 }}>
                    Ultima postare: {d.last ? <>{dayRo(d.last.day)}, <strong style={{ color: STATUS[d.last.status]?.color }}>{STATUS[d.last.status]?.label ?? d.last.status}</strong></> : 'niciuna'}
                  </p>
                  {d.last?.error && <p style={{ margin: '4px 0 0', color: '#F08080', overflowWrap: 'anywhere' }}>{d.last.error}</p>}
                  {d.last?.status === 'uncertain' && (
                    <div style={{ marginTop: 10 }}>
                      <p style={{ margin: '0 0 8px' }}>Uită-te pe {d.label}: apare postarea din {dayRo(d.last.day)}?</p>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <button type="button" style={ghost} disabled={busy} onClick={() => act({ action: 'resolve', destination: d.id, day: d.last!.day, posted: true }, () => ({ text: 'Notat ca postat.', type: 'ok' }))}>Da, apare</button>
                        <button type="button" style={ghost} disabled={busy} onClick={() => act({ action: 'resolve', destination: d.id, day: d.last!.day, posted: false }, () => ({ text: 'Notat ca nepostat; se poate încerca din nou.', type: 'ok' }))}>Nu apare</button>
                      </div>
                    </div>
                  )}
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 14 }}>
                    <button type="button" style={{ ...btn, opacity: !d.enabled || blocked ? 0.45 : 1 }} disabled={busy || !d.enabled || blocked} data-testid={`post-${d.id}`}
                      onClick={() => {
                        if (confirm !== `post-${d.id}`) { setPreview(true); setConfirm(`post-${d.id}`); return }
                        void act<RunResult>({ action: 'post', destination: d.id, confirmed: true }, r => ({ text: `${d.label}: ${r.error ?? RESULT[r.status]}`, type: r.status === 'posted' || r.status === 'already' ? 'ok' : 'error' }))
                      }}>
                      {postedToday ? 'Postat azi' : confirm === `post-${d.id}` ? 'Sigur postezi public?' : 'Postează acum'}
                    </button>
                    <button type="button" style={ghost} disabled={busy} data-testid={`check-${d.id}`}
                      onClick={() => act<{ ok: boolean; detail?: string; error?: string }>({ action: 'check', destination: d.id }, r => ({ text: `${d.label}: ${r.ok ? r.detail : r.error}`, type: r.ok ? 'ok' : 'error' }))}>
                      Verifică legătura
                    </button>
                  </div>
                </section>
              )
            })}
          </div>

          <h2 style={{ color: C.gold, fontSize: 20, margin: '0 0 10px' }}>Ultimele 14 postări</h2>
          {data.history.length === 0 ? <p style={{ color: C.mute }}>Nicio postare încă.</p> : (
            <ul style={{ listStyle: 'none', padding: 0, margin: 0 }} data-testid="history">
              {data.history.map(h => (
                <li key={`${h.day}-${h.destination}`} style={{ borderTop: `1px solid ${C.line}`, padding: '10px 0', lineHeight: 1.5 }}>
                  <span>{dayRo(h.day)} · {data.destinations.find(d => d.id === h.destination)?.label ?? h.destination} · </span>
                  <strong style={{ color: STATUS[h.status]?.color }}>{STATUS[h.status]?.label ?? h.status}</strong>
                  <span style={{ color: C.mute }}>{h.postedAt ? ` la ${timeRo(h.postedAt)}` : ''} · {h.attempts === 1 ? 'o încercare' : `${h.attempts} încercări`}{h.origin === 'manual' ? ' · manual' : ''}</span>
                  {(h.error || h.note) && <div style={{ color: C.mute, fontSize: 14, overflowWrap: 'anywhere' }}>{h.error ?? h.note}</div>}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </AdminFrame>
  )
}

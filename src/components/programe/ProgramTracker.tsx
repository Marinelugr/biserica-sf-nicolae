'use client'

import Link from 'next/link'
import { useState } from 'react'
import type { PublicItem } from '@/lib/prayer/queries.server'
import { daysWithChecks, missedDays, parseState, programDay, rotationFor, storageKey, toggleCheck, type TrackerState } from '@/lib/prayer/schedule'
import { useStoredValue, useToday, writeStorage } from './useLocalDay'

interface Props {
  slug: string
  durationDays: number
  acatistRotation: boolean
  items: PublicItem[]
}

const fmt = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString('ro-RO', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })

function listDays(days: number[]): string {
  if (days.length <= 1) return days.join('')
  return `${days.slice(0, -1).join(', ')} și ${days[days.length - 1]}`
}

/** Urmărirea personală: totul rămâne în localStorage, pe acest dispozitiv. */
export default function ProgramTracker({ slug, durationDays, acatistRotation, items }: Props) {
  const key = storageKey(slug)
  const raw = useStoredValue(key)
  const today = useToday()
  const [selected, setSelected] = useState<number | null>(null)
  const [confirmReset, setConfirmReset] = useState(false)
  const [storageError, setStorageError] = useState(false)

  if (raw === undefined || today === undefined) {
    return <section className="card pp-tracker" aria-busy="true" aria-label="Urmărirea programului" style={{ minHeight: 168 }} />
  }

  const state = parseState(raw, durationDays)
  const save = (next: TrackerState | null) => setStorageError(!writeStorage(key, next ? JSON.stringify(next) : null))

  if (!state) {
    return (
      <section className="card pp-tracker" aria-labelledby="pp-start-title" data-testid="pp-tracker">
        <h2 id="pp-start-title" className="h-s">Urmărește programul</h2>
        <p className="mute mt-2">
          Pornești de azi, {fmt(today)}. Pagina îți va arăta ziua în care ești{acatistRotation ? ' și acatistul zilei' : ''}, iar tu poți bifa ce ai citit.
        </p>
        <p className="mute text-[16px] mt-1">Ziua de început și bifele se păstrează doar în acest browser, pe acest dispozitiv. Nu se trimit nicăieri.</p>
        <button type="button" className="btn gold mt-4" onClick={() => { save({ v: 1, start: today, checks: {} }); setSelected(null) }}>
          Începe programul
        </button>
        {storageError && <p role="alert" className="mt-3 text-rose">Browserul nu permite salvarea (mod privat?). Poți folosi foaia tipărită.</p>}
      </section>
    )
  }

  const info = programDay(state.start, today, durationDays)
  const rotation = items.filter(i => i.rotates)
  const day = selected !== null && selected <= info.day ? selected : info.day
  const isToday = day === info.day && info.status !== 'finished'
  const acatist = acatistRotation ? rotationFor(rotation, day) : null
  const dayItems = acatistRotation && rotation.length
    ? [...(acatist ? [acatist] : []), ...items.filter(i => !i.rotates)]
    : items
  const checked = new Set(state.checks[day] ?? [])
  const missed = missedDays(state.checks, info, durationDays)
  const done = daysWithChecks(state.checks, durationDays)
  const pct = Math.round((info.day / durationDays) * 100)

  return (
    <section className="card pp-tracker" aria-labelledby="pp-day-title" data-testid="pp-tracker">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="pp-day-title" className="h-s" data-testid="pp-day">
          {info.status === 'finished' ? `Cele ${durationDays} de zile s-au încheiat` : `Ziua ${info.day} din ${durationDays}`}
        </h2>
        <span className="mute text-[16px]">început pe {fmt(state.start)}</span>
      </div>

      <div className="pp-progress mt-3" role="progressbar" aria-label="Zile parcurse" aria-valuemin={0} aria-valuemax={durationDays} aria-valuenow={info.day} aria-valuetext={`Ziua ${info.day} din ${durationDays}`}>
        <span style={{ width: `${pct}%` }} />
      </div>
      <p className="mute text-[16px] mt-2" data-testid="pp-done">Zile cu bife: {done} din {info.status === 'finished' ? durationDays : info.day}</p>

      <ol className="pp-days mt-4" aria-label="Zilele programului">
        {Array.from({ length: durationDays }, (_, i) => i + 1).map(d => {
          const has = !!state.checks[d]?.length
          const future = d > info.day
          const status = future ? 'urmează' : has ? 'cu bife' : d === info.day && info.status !== 'finished' ? 'azi' : 'fără bife'
          return (
            <li key={d}>
              <button
                type="button" disabled={future} onClick={() => setSelected(d)}
                className="pp-day" data-state={future ? 'future' : has ? 'done' : d === info.day && info.status !== 'finished' ? 'today' : 'missed'}
                aria-current={d === day ? 'date' : undefined} aria-label={`Ziua ${d}: ${status}`}
              >{d}</button>
            </li>
          )
        })}
      </ol>

      {missed.length > 0 && (
        <p className="mute text-[16px] mt-3" data-testid="pp-missed">
          {missed.length === 1 ? 'Ziua fără bife' : 'Zile fără bife'}: {listDays(missed)}. Poți bifa o zi trecută apăsând pe ea sau poți continua de azi.
        </p>
      )}

      <div className="pp-today mt-5">
        <h3 className="eyebrow">{isToday ? 'Azi' : `Ziua ${day}`}</h3>
        {acatist && (
          <p className="mt-2 text-[19px]" data-testid="pp-acatist">
            {isToday ? 'Acatistul de azi' : 'Acatistul zilei'}:{' '}
            {acatist.href ? <Link href={acatist.href} className="gold underline-offset-4 hover:underline">{acatist.label}</Link> : <strong className="font-semibold">{acatist.label}</strong>}
          </p>
        )}
        <ul className="pp-checks mt-3">
          {dayItems.map(it => (
            <li key={it.id}>
              <label className="pp-check">
                <input
                  type="checkbox" checked={checked.has(it.id)}
                  onChange={() => save(toggleCheck(state, day, it.id))}
                />
                <span>
                  {it.label}
                  {it.frequency && <span className="mute"> · {it.frequency}</span>}
                </span>
              </label>
            </li>
          ))}
        </ul>
        {!isToday && info.status !== 'finished' && (
          <button type="button" className="chip mt-3" onClick={() => setSelected(null)}>Înapoi la ziua de azi</button>
        )}
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-3">
        {confirmReset ? (
          <>
            <span className="text-[16px]">Se șterg ziua de început și bifele de pe acest dispozitiv.</span>
            <button type="button" className="btn sm" onClick={() => { save({ v: 1, start: today, checks: {} }); setSelected(null); setConfirmReset(false) }}>Da, reia de azi</button>
            <button type="button" className="chip" onClick={() => setConfirmReset(false)}>Renunță</button>
          </>
        ) : (
          <button type="button" className="chip" onClick={() => setConfirmReset(true)}>Reia de la capăt</button>
        )}
      </div>
      {storageError && <p role="alert" className="mt-3 text-rose">Browserul nu a permis salvarea bifei.</p>}
    </section>
  )
}

'use client'

import Link from 'next/link'
import { useDeferredValue, useMemo, useState } from 'react'
import { normalizeText } from '@/lib/prayer/labels'
import { countLabel, GROUP_META, GROUPS, programPath, type ProgramGroup } from '@/lib/prayer/meta'

export interface BrowserProgram {
  slug: string
  title: string
  group: ProgramGroup
  description: string
  itemCount: number
  durationDays: number
  acatistRotation: boolean
  /** Text normalizat pentru căutare: titlu + rugăciuni + grupă */
  haystack: string
}

/** Câte carduri se arată într-o grupă până la „Arată toate” (scara de 100+ programe). */
const PER_GROUP = 9
const SEARCH_PAGE = 24

function Card({ p }: { p: BrowserProgram }) {
  return (
    <li className="pp-card-wrap">
      <Link href={programPath(p.slug)} className="tile pp-card group" data-testid="pp-card">
        <span className="pp-card-group">{GROUP_META[p.group].label}</span>
        <h3 className="h-s pp-card-title group-hover:text-gold transition-colors">{p.title}</h3>
        <p className="mute text-[16px] pp-card-desc">{p.description}</p>
        <span className="pp-card-meta">
          {countLabel(p.itemCount)} · {p.durationDays} de zile{p.acatistRotation ? ' · câte un acatist pe zi' : ''}
        </span>
      </Link>
    </li>
  )
}

export default function ProgramBrowser({ programs }: { programs: BrowserProgram[] }) {
  const [query, setQuery] = useState('')
  const [group, setGroup] = useState<ProgramGroup | 'ALL'>('ALL')
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [searchLimit, setSearchLimit] = useState(SEARCH_PAGE)
  const deferred = useDeferredValue(query)
  const words = useMemo(() => normalizeText(deferred).split(' ').filter(Boolean), [deferred])

  const visible = useMemo(
    () => programs.filter(p => (group === 'ALL' || p.group === group) && words.every(w => p.haystack.includes(w))),
    [programs, group, words],
  )
  const searching = words.length > 0
  const groups = GROUPS.filter(g => group === 'ALL' || g === group)

  return (
    <div className="flex flex-col gap-5">
      <div className="card flex flex-col gap-3" role="search">
        <label htmlFor="pp-search" className="eyebrow">Caută un program</label>
        <input
          id="pp-search" type="search" value={query} autoComplete="off"
          onChange={e => { setQuery(e.target.value); setSearchLimit(SEARCH_PAGE) }}
          placeholder="ex. sănătate, examen, Spiridon"
          className="pp-input"
        />
        <div className="flex flex-wrap gap-2" aria-label="Grupe">
          <button type="button" className="chip" aria-pressed={group === 'ALL'} onClick={() => setGroup('ALL')}>Toate</button>
          {GROUPS.filter(g => programs.some(p => p.group === g)).map(g => (
            <button key={g} type="button" className="chip" aria-pressed={group === g} onClick={() => setGroup(g)}>
              <span aria-hidden="true">{GROUP_META[g].icon}</span> {GROUP_META[g].label}
            </button>
          ))}
        </div>
        <p className="mute text-[16px]" role="status" data-testid="pp-count">
          {searching || group !== 'ALL' ? `${visible.length === 1 ? 'Un program găsit' : `${visible.length} programe găsite`}` : `${programs.length} programe`}
        </p>
      </div>

      {visible.length === 0 ? (
        <div className="card text-center">
          <p>Niciun program nu se potrivește cu „{query}”.</p>
          <button type="button" className="chip mt-3" onClick={() => { setQuery(''); setGroup('ALL') }}>Arată toate programele</button>
        </div>
      ) : searching ? (
        <section aria-label="Rezultate">
          <ul className="pp-grid">{visible.slice(0, searchLimit).map(p => <Card key={p.slug} p={p} />)}</ul>
          {visible.length > searchLimit && (
            <button type="button" className="btn mt-4" onClick={() => setSearchLimit(n => n + SEARCH_PAGE)}>Arată mai multe ({visible.length - searchLimit})</button>
          )}
        </section>
      ) : (
        groups.map(g => {
          const list = visible.filter(p => p.group === g)
          if (list.length === 0) return null
          const open = expanded.has(g) || group === g
          const shown = open ? list : list.slice(0, PER_GROUP)
          return (
            <section key={g} aria-labelledby={`pp-g-${g}`} className="pp-group">
              <h2 id={`pp-g-${g}`} className="h-m pp-group-title">
                <span className="gold" aria-hidden="true">{GROUP_META[g].icon}</span> {GROUP_META[g].label}
                <span className="mute text-[18px] font-normal"> ({list.length})</span>
              </h2>
              <ul className="pp-grid">{shown.map(p => <Card key={p.slug} p={p} />)}</ul>
              {list.length > shown.length && (
                <button type="button" className="btn sm mt-4" onClick={() => setExpanded(s => new Set(s).add(g))}>
                  Arată toate din „{GROUP_META[g].label}” ({list.length})
                </button>
              )}
            </section>
          )
        })
      )}
    </div>
  )
}

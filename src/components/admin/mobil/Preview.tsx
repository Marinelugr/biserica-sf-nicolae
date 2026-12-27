'use client'
import { useMemo } from 'react'
import PublicGallery from '@/components/PublicGallery'
import { coverOf, GALLERIES, TYPE_LABELS, type DraftDoc } from '@/lib/mobile/draft'
import { textToHtml } from '@/lib/mobile/text'

/** „Așa va arăta pe site”: aceleași clase ca pagina publică (card, rich reading) și aceeași galerie. */
export default function Preview({ doc }: { doc: DraftDoc }) {
  const p = doc.payload
  const html = useMemo(() => (p.textLocked ? '' : textToHtml(p.text)), [p.text, p.textLocked])
  const ready = p.photos.filter(ph => !ph.local && ph.url)
  const cover = coverOf({ photos: ready, coverId: p.coverId })
  const gallery = ready.map(ph => ({ id: ph.id, url: ph.url, thumbnailUrl: ph.thumbnailUrl, caption: null, width: ph.width, height: ph.height }))
  const isBook = doc.type === 'rugaciune' || doc.type === 'acatist'
  if (doc.type === 'galerie') {
    return <div className="m-preview" data-testid="preview"><div className="m-preview-in"><h2 className="eyebrow mb-5">{p.gallery ? GALLERIES[p.gallery].label : 'Galerie'}: poze noi</h2><PublicGallery items={gallery} /></div></div>
  }
  if (doc.type === 'anunt') {
    return (
      <div className="m-preview" data-testid="preview"><div className="m-preview-in">
        <div className="card" style={{ padding: '16px 18px', borderColor: 'var(--gold-d)' }}>
          <div className="eyebrow">Anunț</div>
          <h3 style={{ fontFamily: 'var(--display, Georgia)', fontSize: 22, margin: '6px 0' }}>{doc.title || 'Titlu'}</h3>
          <p style={{ whiteSpace: 'pre-wrap', color: 'var(--ink)' }}>{p.text}</p>
        </div>
      </div></div>
    )
  }
  return (
    <div className="m-preview" data-testid="preview">
      <div className="m-preview-in flex flex-col gap-5">
        <header>
          {(isBook || p.category) && <span className="kicker">{isBook ? TYPE_LABELS[doc.type].noun : p.category}</span>}
          <h1 style={{ fontFamily: 'var(--display, Georgia)', fontSize: 30, lineHeight: 1.15, margin: '6px 0 0', color: 'var(--ink)' }}>{doc.title || 'Titlu'}</h1>
        </header>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {cover && <img src={cover.url} alt="" style={{ width: '100%', height: 'auto', borderRadius: 14 }} />}
        <div className="card">
          {p.textLocked ? <p className="m-hint">Textul rămâne cel de pe site (are formatare de pe calculator).</p> : <div className="rich reading" dangerouslySetInnerHTML={{ __html: html }} />}
        </div>
        {p.videos.map(v => v.url && <video key={v.id} src={v.url} controls playsInline preload="metadata" style={{ width: '100%', borderRadius: 14, background: '#000' }} />)}
        {gallery.length > 0 && (
          <section className="card">
            <h2 className="eyebrow mb-5">Galerie</h2>
            <PublicGallery items={gallery} />
          </section>
        )}
        {p.photos.length > ready.length && <p className="m-hint">{p.photos.length - ready.length} poze încă se încarcă și vor apărea după trimitere.</p>}
      </div>
    </div>
  )
}

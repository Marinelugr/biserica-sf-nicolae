'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import dynamic from 'next/dynamic'
import AdminSidebar from '@/components/admin/AdminSidebar'
import SignToggle from '@/components/admin/media/SignToggle'
import MediaPicker from '@/components/admin/media/MediaPicker'
import MediaGallery from '@/components/admin/MediaGallery'
import { attachPendingMedia } from '@/lib/mediaUpload'
import type { PendingMedia } from '@/lib/pendingMedia'

import { slugifyTitle } from '@/lib/content/slug'

const TipTapEditor = dynamic(() => import('@/components/admin/TipTapEditor'), { ssr: false })

const slugify = slugifyTitle

const sectionBox: React.CSSProperties = { backgroundColor: '#110C07', border: '1px solid #2A1A0A', borderRadius: '8px', padding: '1.5rem', marginBottom: '1.5rem' }
const sectionTitle: React.CSSProperties = { color: '#C9A84C', fontFamily: 'Georgia, serif', fontSize: '1rem', marginBottom: '1.25rem', paddingBottom: '0.75rem', borderBottom: '1px solid #1E1208' }

export default function NouArticolPage() {
  const router = useRouter()
  const [form, setForm] = useState({ titleRo: '', slug: '', category: '', imageUrl: '', published: false, scheduledFor: '', contentRo: '', seoKeywords: '' })
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [pendingMedia, setPendingMedia] = useState<PendingMedia[]>([])
  const [galleryUploading, setGalleryUploading] = useState(false)

  function handleTitleChange(e: React.ChangeEvent<HTMLInputElement>) {
    const title = e.target.value
    setForm(f => ({ ...f, titleRo: title, slug: slugify(title) }))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSaving(true)
    setError('')

    try {
      const res = await fetch('/api/admin/stiri', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      })
      if (!res.ok) {
        const data = await res.json()
        throw new Error(data.error || 'Eroare la salvare')
      }
      const created = await res.json()
      if (pendingMedia.length) {
        try {
          await attachPendingMedia('article', created.id, pendingMedia)
        } catch {
          // Știrea e salvată; pozele (deja în Storage) se pot adăuga din galeria de la editare.
          setError('Știrea a fost salvată, dar pozele nu s-au atașat. Le poți adăuga din galeria de la editare.')
          setTimeout(() => router.push(`/admin/stiri/${created.id}`), 3000)
          return
        }
      }
      router.push(`/admin/stiri/${created.id}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Eroare necunoscută')
      setSaving(false)
    }
  }

  const inp: React.CSSProperties = {
    width: '100%', backgroundColor: '#1A1008', border: '1px solid #2A1A0A',
    borderRadius: '4px', padding: '0.625rem 0.875rem', color: '#F2EBD9',
    fontSize: '1rem', fontFamily: 'Georgia, serif', outline: 'none', boxSizing: 'border-box',
  }
  const lbl: React.CSSProperties = {
    display: 'block', color: '#9B8050', fontSize: '0.875rem',
    marginBottom: '0.375rem', fontFamily: 'Georgia, serif',
  }

  return (
    <div style={{ display: 'flex', flex: 1 }}>
      <AdminSidebar />

      <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
        <header style={{
          backgroundColor: '#0A0704', borderBottom: '1px solid #1E1208',
          padding: '1rem 2rem', display: 'flex', alignItems: 'center', gap: '1rem', flexShrink: 0,
        }}>
          <Link href="/admin/stiri" style={{ color: '#5A4020', fontFamily: 'Georgia, serif', fontSize: '0.9rem', textDecoration: 'none' }}>
            ← Înapoi
          </Link>
          <span style={{ color: '#2A1A0A' }}>|</span>
          <span style={{ color: '#C9A84C', fontFamily: 'Georgia, serif', fontSize: '1rem' }}>
            Articol nou
          </span>
        </header>

        <main style={{ flex: 1, overflowY: 'auto', boxSizing: 'border-box' }} className="p-4 sm:p-8">
          <form onSubmit={handleSubmit}>
            <div style={{ display: 'grid', gap: '1.25rem', maxWidth: '860px' }}>
              <div>
                <label style={lbl}>Titlu *</label>
                <input type="text" value={form.titleRo} onChange={handleTitleChange} required
                  placeholder="Titlul articolului" style={inp} />
              </div>

              <div>
                <label style={lbl}>Slug (URL)</label>
                <input type="text" value={form.slug}
                  onChange={e => setForm(f => ({ ...f, slug: e.target.value }))}
                  style={{ ...inp, color: '#9B8050' }} />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2" style={{ gap: '1rem' }}>
                <div>
                  <label style={lbl}>Categorie</label>
                  <input type="text" value={form.category}
                    onChange={e => setForm(f => ({ ...f, category: e.target.value }))}
                    placeholder="ex: Sfinți, Evenimente..." style={inp} />
                </div>
                <div>
                  <label style={lbl}>Imagine principală</label>
                  <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    <input type="text" value={form.imageUrl}
                      onChange={e => setForm(f => ({ ...f, imageUrl: e.target.value }))}
                      placeholder="https://..." style={{ ...inp, flex: 1 }} />
                    <MediaPicker onPick={items => items.forEach(({ url }) => setForm(f => ({ ...f, imageUrl: url })))} useLabel="Folosește ca copertă" />
                    <SignToggle url={form.imageUrl} onChange={v => setForm(f => ({ ...f, imageUrl: v.url }))} />
                  </div>
                </div>
              </div>

              <div>
                <label style={lbl}>Cuvinte cheie SEO (opțional, separate prin virgulă)</label>
                <input type="text" value={form.seoKeywords}
                  onChange={e => setForm(f => ({ ...f, seoKeywords: e.target.value }))}
                  placeholder="ex: biserică ortodoxă, Sfântul Nicolae, hram, Criuleni" style={inp} />
              </div>

              <div>
                <label style={lbl}>Conținut *</label>
                <TipTapEditor
                  value={form.contentRo}
                  onChange={contentRo => setForm(f => ({ ...f, contentRo }))}
                />
              </div>

              <div style={{ ...sectionBox, marginBottom: 0 }}>
                <div style={sectionTitle}>📷 Galerie foto articol</div>
                <MediaGallery
                  entityType="article"
                  entityId={null}
                  maxPhotos={50}
                  pending={pendingMedia}
                  onPendingChange={setPendingMedia}
                  onUploadingChange={setGalleryUploading}
                />
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <input type="checkbox" id="published" checked={form.published}
                  onChange={e => setForm(f => ({ ...f, published: e.target.checked }))}
                  style={{ width: '1rem', height: '1rem', cursor: 'pointer', accentColor: '#8B1A1A' }} />
                <label htmlFor="published" style={{ ...lbl, marginBottom: 0, cursor: 'pointer' }}>
                  Publicat imediat
                </label>
              </div>

              <div>
                <label style={lbl}>Programează publicarea pentru (opțional)</label>
                <input type="datetime-local" value={form.scheduledFor}
                  onChange={e => setForm(f => ({ ...f, scheduledFor: e.target.value }))}
                  style={{ ...inp, colorScheme: 'dark' }} />
                <p style={{ color: '#5A4020', fontSize: '0.75rem', marginTop: '0.375rem' }}>
                  Ora Chișinău. Lăsat gol = se publică imediat dacă „Publicat imediat” e bifat.
                </p>
              </div>

              {error && (
                <div style={{
                  color: '#C06050', padding: '0.75rem 1rem', backgroundColor: '#1A0808',
                  border: '1px solid #3A1010', borderRadius: '4px', fontFamily: 'Georgia, serif', fontSize: '0.9rem',
                }}>
                  {error}
                </div>
              )}

              <div style={{ display: 'flex', gap: '1rem' }}>
                <button type="submit" disabled={saving || galleryUploading} style={{
                  backgroundColor: saving || galleryUploading ? '#5A1010' : '#8B1A1A',
                  color: '#F2EBD9', border: 'none', borderRadius: '4px',
                  padding: '0.75rem 2rem', fontSize: '1rem', fontFamily: 'Georgia, serif',
                  cursor: saving || galleryUploading ? 'not-allowed' : 'pointer',
                }}>
                  {saving ? 'Se salvează...' : galleryUploading ? 'Se încarcă pozele...' : 'Salvează articolul'}
                </button>
                <Link href="/admin/stiri" style={{
                  backgroundColor: 'transparent', color: '#9B8050', border: '1px solid #2A1A0A',
                  borderRadius: '4px', padding: '0.75rem 2rem', fontSize: '1rem',
                  fontFamily: 'Georgia, serif', textDecoration: 'none', display: 'inline-block',
                }}>
                  Anulează
                </Link>
              </div>
            </div>
          </form>
        </main>
      </div>
    </div>
  )
}

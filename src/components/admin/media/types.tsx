/** Ce primește formularul, indiferent de sursă (calculator, bibliotecă, telefon). */
export interface PickedMedia {
  url: string
  thumbnailUrl?: string
  kind: 'image' | 'video'
  mime?: string
}

/** Element din inbox, așa cum îl întorc rutele /api/admin/media/* (ClientItem pe server). */
export interface InboxItem {
  id: string
  kind: 'image' | 'video'
  mime: string
  url: string
  thumbnailUrl: string | null
  size: number
  width: number | null
  height: number | null
  name: string | null
  status: 'uploading' | 'pending' | 'used' | 'expired' | string
  createdAt: string
  fromPhoneInbox: boolean
}

export type Accept = 'image' | 'media'

export const C = {
  gold: '#C9A84C', ink: '#F2EBD9', muted: '#9B8050', dim: '#5A4020', line: '#2A1A0A', bg: '#110C07',
  bg2: '#0A0704', btn: '#1E1208', red: '#8B1A1A', ok: '#7A9A50', err: '#CA4A4A', warn: '#8B6014',
}

export const smallBtn: React.CSSProperties = {
  backgroundColor: C.btn, color: C.gold, border: `1px solid ${C.line}`, borderRadius: '4px',
  padding: '0.55rem 0.875rem', fontFamily: 'Georgia, serif', fontSize: '0.825rem', cursor: 'pointer',
  whiteSpace: 'nowrap', display: 'inline-flex', alignItems: 'center', gap: '0.4rem',
}

export function Spinner() {
  return (
    <span style={{ display: 'inline-block', width: '12px', height: '12px', border: '2px solid #3A2A0A', borderTopColor: C.gold, borderRadius: '50%', animation: 'mp-spin 0.7s linear infinite', flexShrink: 0 }}>
      <style>{`@keyframes mp-spin { to { transform: rotate(360deg); } }`}</style>
    </span>
  )
}

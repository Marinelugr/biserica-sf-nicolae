// Supabase Storage pentru fișierele de pe telefon. Doar pe server (cheia service role).
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

export const BUCKET = 'images'

export class StorageNotConfigured extends Error {}

function config() {
  const url = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!url || !key || key.startsWith('ADAUGA_')) throw new StorageNotConfigured('Stocarea nu e configurată pe server.')
  return { url: url.replace(/\/+$/, ''), key }
}

let cached: { url: string; client: SupabaseClient } | null = null
function client(): SupabaseClient {
  const { url, key } = config()
  if (!cached || cached.url !== url) cached = { url, client: createClient(url, key, { auth: { persistSession: false } }) }
  return cached.client
}

export function publicUrl(path: string): string {
  return client().storage.from(BUCKET).getPublicUrl(path).data.publicUrl
}

export async function putObject(path: string, body: Buffer, contentType: string): Promise<void> {
  const { error } = await client().storage.from(BUCKET).upload(path, body, { contentType, upsert: false, cacheControl: '31536000' })
  if (error) throw new Error(`upload: ${error.message}`)
}

export async function signedUpload(path: string): Promise<{ signedUrl: string }> {
  const { data, error } = await client().storage.from(BUCKET).createSignedUploadUrl(path)
  if (error || !data) throw new Error(`sign: ${error?.message}`)
  return { signedUrl: data.signedUrl }
}

export async function moveObject(from: string, to: string): Promise<void> {
  const { error } = await client().storage.from(BUCKET).move(from, to)
  if (error) throw new Error(`move: ${error.message}`)
}

export async function removeObjects(paths: string[]): Promise<void> {
  if (!paths.length) return
  const { error } = await client().storage.from(BUCKET).remove(paths)
  if (error) throw new Error(`remove: ${error.message}`)
}

/**
 * Primii octeți și mărimea totală, fără a descărca tot fișierul (cerere cu Range).
 * null = obiectul nu există.
 */
export async function readHead(path: string, bytes: number): Promise<{ head: Uint8Array; size: number } | null> {
  const { url, key } = config()
  const encoded = path.split('/').map(encodeURIComponent).join('/')
  const res = await fetch(`${url}/storage/v1/object/authenticated/${BUCKET}/${encoded}`, {
    headers: { Authorization: `Bearer ${key}`, apikey: key, Range: `bytes=0-${bytes - 1}` },
    cache: 'no-store',
  })
  if (res.status === 404 || res.status === 400) return null
  if (!res.ok) throw new Error(`head: ${res.status}`)
  let all: Uint8Array
  if (res.status === 206 || !res.body) {
    all = new Uint8Array(await res.arrayBuffer())
  } else {
    // Serverul a ignorat Range: citim doar începutul fluxului. cancel() nu se așteaptă
    // (sub fetch-ul din Next poate să nu se rezolve niciodată).
    const chunks: Uint8Array[] = []
    let got = 0
    const reader = res.body.getReader()
    while (got < bytes) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
      got += value.length
    }
    reader.cancel().catch(() => {})
    all = new Uint8Array(got)
    let off = 0
    for (const c of chunks) { all.set(c, off); off += c.length }
  }
  const head = all.subarray(0, bytes)
  const range = res.headers.get('content-range')?.match(/\/(\d+)$/)
  const size = range ? Number(range[1]) : Number(res.headers.get('content-length') ?? head.length)
  return { head, size }
}

/** Descarcă un obiect întreg (folosit la rotirea unei poze). */
export async function downloadObject(path: string): Promise<Buffer> {
  const { data, error } = await client().storage.from(BUCKET).download(path)
  if (error || !data) throw new Error(`download: ${error?.message}`)
  return Buffer.from(await data.arrayBuffer())
}

/** Calea din bucket pentru o adresă publică a noastră; null dacă adresa nu e din bucket. */
export function pathFromPublicUrl(url: string): string | null {
  const prefix = `${config().url}/storage/v1/object/public/${BUCKET}/`
  if (!url.startsWith(prefix)) return null
  const p = decodeURIComponent(url.slice(prefix.length).split('?')[0])
  return p && !p.includes('..') && !p.startsWith('/') ? p : null
}

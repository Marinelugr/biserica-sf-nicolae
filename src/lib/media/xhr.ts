// Trimitere cu progres (fetch nu are progres la upload). Răspunsul se parsează ca JSON doar dacă se poate
// (LiteSpeed poate da HTML la 502/503).

export interface XhrResult { status: number; body: Record<string, unknown> | null }

export function xhrSend(opts: {
  method: 'POST' | 'PUT'
  url: string
  body: XMLHttpRequestBodyInit
  headers?: Record<string, string>
  onProgress?: (fraction: number) => void
  signal?: AbortSignal
}): Promise<XhrResult> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open(opts.method, opts.url)
    for (const [k, v] of Object.entries(opts.headers ?? {})) xhr.setRequestHeader(k, v)
    xhr.upload.onprogress = e => { if (e.lengthComputable) opts.onProgress?.(e.loaded / e.total) }
    xhr.onload = () => {
      let body: Record<string, unknown> | null = null
      try { const parsed = JSON.parse(xhr.responseText); body = parsed && typeof parsed === 'object' ? parsed : null } catch { /* nu e JSON */ }
      resolve({ status: xhr.status, body })
    }
    xhr.onerror = () => reject(new Error('Conexiunea la internet s-a întrerupt.'))
    xhr.onabort = () => reject(Object.assign(new Error('Anulat'), { name: 'AbortError' }))
    opts.signal?.addEventListener('abort', () => xhr.abort())
    xhr.send(opts.body)
  })
}

export function errorText(r: XhrResult): string {
  if (r.body && typeof r.body.error === 'string') return r.body.error
  if (r.status === 413) return 'Fișierul este prea mare pentru server.'
  return `Serverul nu a răspuns (cod ${r.status}). Încearcă din nou.`
}

/**
 * Video: cere un URL semnat, trimite fișierul direct în Storage, apoi cere verificarea.
 * `endpoint` = /api/media/pairing/<token>/video sau /api/admin/media/phone/video.
 */
export async function sendVideo(endpoint: string, file: File, mime: string, onProgress?: (f: number) => void, signal?: AbortSignal) {
  const post = (payload: unknown) => xhrSend({ method: 'POST', url: endpoint, body: JSON.stringify(payload), headers: { 'Content-Type': 'application/json' }, signal })
  const start = await post({ action: 'start', size: file.size, type: mime, name: file.name })
  if (start.status !== 201 || !start.body) return { ok: false as const, status: start.status, error: errorText(start), code: start.body?.code }
  const { itemId, signedUrl } = start.body as { itemId: string; signedUrl: string }
  const put = await xhrSend({
    method: 'PUT', url: signedUrl, body: file, signal, onProgress,
    headers: { 'content-type': mime, 'x-upsert': 'false', 'cache-control': 'max-age=31536000' },
  })
  if (put.status < 200 || put.status >= 300) {
    const tooBig = put.status === 413 || /size|large/i.test(String(put.body?.message ?? put.body?.error ?? ''))
    return { ok: false as const, status: put.status, error: tooBig ? 'Video-ul depășește limita stocării.' : 'Video-ul nu a putut fi trimis. Încearcă din nou.' }
  }
  const done = await post({ action: 'complete', itemId })
  if (done.status !== 200 || !done.body) return { ok: false as const, status: done.status, error: errorText(done), code: done.body?.code }
  return { ok: true as const, item: done.body }
}

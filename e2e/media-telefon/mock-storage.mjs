// Imitație minimă a API-ului Supabase Storage, doar ce folosește aplicația (vezi src/lib/media/storage.server.ts
// și src/app/api/admin/upload): upload, URL semnat de upload + PUT, move, remove, GET public/autentificat cu Range.
// Totul în memorie. Fiecare cerere e jurnalizată (metodă, cale, dacă avea cheia), pentru verificări.
import http from 'node:http'
import { randomBytes } from 'node:crypto'

export function startMockStorage({ port, key, maxBytes = 50 * 1024 * 1024 }) {
  const objects = new Map() // 'bucket/path' → { body, contentType }
  const signTokens = new Map() // token → 'bucket/path'
  const log = []

  const cors = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': '*',
    'Access-Control-Expose-Headers': 'Content-Range, Content-Length',
  }
  const json = (res, status, body) => { res.writeHead(status, { ...cors, 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)) }
  const readBody = req => new Promise((resolve, reject) => {
    const chunks = []
    req.on('data', c => chunks.push(c))
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
  const authed = req => req.headers.authorization === `Bearer ${key}`

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${port}`)
    const p = decodeURIComponent(url.pathname)
    log.push({ method: req.method, path: p, withKey: authed(req), origin: req.headers.origin ?? null })
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return }
    try {
      let m
      if (req.method === 'POST' && (m = p.match(/^\/storage\/v1\/object\/upload\/sign\/(.+)$/))) {
        if (!authed(req)) return json(res, 401, { statusCode: '401', error: 'Unauthorized', message: 'no key' })
        const token = randomBytes(12).toString('hex')
        signTokens.set(token, m[1])
        return json(res, 200, { url: `/object/upload/sign/${m[1]}?token=${token}` })
      }
      if (req.method === 'PUT' && (m = p.match(/^\/storage\/v1\/object\/upload\/sign\/(.+)$/))) {
        const token = url.searchParams.get('token')
        if (signTokens.get(token) !== m[1]) return json(res, 400, { statusCode: '400', error: 'InvalidSignature', message: 'bad token' })
        const body = await readBody(req)
        if (body.length > maxBytes) return json(res, 413, { statusCode: '413', error: 'Payload too large', message: 'The object exceeded the maximum allowed size' })
        if (objects.has(m[1])) return json(res, 409, { statusCode: '409', error: 'Duplicate', message: 'exists' })
        signTokens.delete(token)
        objects.set(m[1], { body, contentType: req.headers['content-type'] || 'application/octet-stream' })
        return json(res, 200, { Key: m[1] })
      }
      if (req.method === 'POST' && p === '/storage/v1/object/move') {
        if (!authed(req)) return json(res, 401, { statusCode: '401', error: 'Unauthorized', message: 'no key' })
        const { bucketId, sourceKey, destinationKey } = JSON.parse(String(await readBody(req)))
        const from = `${bucketId}/${sourceKey}`, to = `${bucketId}/${destinationKey}`
        if (!objects.has(from)) return json(res, 404, { statusCode: '404', error: 'not_found', message: 'Object not found' })
        objects.set(to, objects.get(from)); objects.delete(from)
        return json(res, 200, { message: 'Successfully moved' })
      }
      if (req.method === 'DELETE' && (m = p.match(/^\/storage\/v1\/object\/([^/]+)$/))) {
        if (!authed(req)) return json(res, 401, { statusCode: '401', error: 'Unauthorized', message: 'no key' })
        const { prefixes } = JSON.parse(String(await readBody(req)))
        const removed = []
        for (const pre of prefixes) if (objects.delete(`${m[1]}/${pre}`)) removed.push({ name: pre })
        return json(res, 200, removed)
      }
      if (req.method === 'POST' && (m = p.match(/^\/storage\/v1\/object\/(.+)$/))) {
        if (!authed(req)) return json(res, 401, { statusCode: '401', error: 'Unauthorized', message: 'no key' })
        const body = await readBody(req)
        if (body.length > maxBytes) return json(res, 413, { statusCode: '413', error: 'Payload too large', message: 'too large' })
        if (objects.has(m[1]) && req.headers['x-upsert'] !== 'true') return json(res, 400, { statusCode: '409', error: 'Duplicate', message: 'The resource already exists' })
        objects.set(m[1], { body, contentType: req.headers['content-type'] || 'application/octet-stream' })
        return json(res, 200, { Key: m[1], Id: randomBytes(8).toString('hex') })
      }
      if (req.method === 'GET' && (m = p.match(/^\/storage\/v1\/object\/(public|authenticated)\/(.+)$/))) {
        if (m[1] === 'authenticated' && !authed(req)) return json(res, 400, { statusCode: '403', error: 'Unauthorized', message: 'no key' })
        const obj = objects.get(m[2])
        if (!obj) return json(res, m[1] === 'public' ? 400 : 400, { statusCode: '404', error: 'not_found', message: 'Object not found' })
        const range = req.headers.range?.match(/^bytes=(\d+)-(\d*)$/)
        if (range) {
          const start = Number(range[1]), end = Math.min(range[2] ? Number(range[2]) : obj.body.length - 1, obj.body.length - 1)
          res.writeHead(206, { ...cors, 'Content-Type': obj.contentType, 'Content-Range': `bytes ${start}-${end}/${obj.body.length}`, 'Content-Length': end - start + 1 })
          res.end(obj.body.subarray(start, end + 1))
          return
        }
        res.writeHead(200, { ...cors, 'Content-Type': obj.contentType, 'Content-Length': obj.body.length })
        res.end(obj.body)
        return
      }
      if (req.method === 'GET' && (m = p.match(/^\/storage\/v1\/object\/(.+)$/))) { // download() cu cheia
        if (!authed(req)) return json(res, 400, { statusCode: '403', error: 'Unauthorized', message: 'no key' })
        const obj = objects.get(m[1])
        if (!obj) return json(res, 400, { statusCode: '404', error: 'not_found', message: 'Object not found' })
        res.writeHead(200, { ...cors, 'Content-Type': obj.contentType, 'Content-Length': obj.body.length })
        res.end(obj.body)
        return
      }
      json(res, 404, { statusCode: '404', error: 'not_found', message: `mock: ${req.method} ${p}` })
    } catch (err) {
      json(res, 500, { statusCode: '500', error: 'mock', message: String(err) })
    }
  })

  return new Promise(resolve => server.listen(port, '127.0.0.1', () => resolve({
    objects, log,
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise(r => server.close(r)),
  })))
}

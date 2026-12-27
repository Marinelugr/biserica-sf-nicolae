// Doar pentru teste: registru și Storage în memorie, plus măsurarea semnului pe o poză.
import sharp from 'sharp'

type Row = Record<string, unknown>
const matches = (row: Row, where: Row = {}): boolean => Object.entries(where).every(([k, c]) => {
  const v = row[k]
  if (c === null || typeof c !== 'object') return v === c
  const o = c as { in?: unknown[]; not?: unknown; startsWith?: string }
  if (o.in && !o.in.includes(v)) return false
  if ('not' in o && v === o.not) return false
  return !(o.startsWith !== undefined && !(typeof v === 'string' && v.startsWith(o.startsWith)))
})

export function table(rows: Row[], prefix: string) {
  let n = 0
  const find = (where?: Row) => rows.filter(r => matches(r, where))
  const copy = (r?: Row) => (r ? { ...r } : null) // ca Prisma: rezultatul nu se schimbă la o scriere ulterioară
  return {
    findUnique: async ({ where }: { where: Row }) => copy(find(where)[0]),
    findFirst: async ({ where }: { where: Row }) => copy(find(where)[0]),
    findMany: async ({ where, distinct }: { where?: Row; distinct?: string[] } = {}) => {
      const seen = new Set<unknown>()
      return find(where).filter(r => !distinct || (!seen.has(r[distinct[0]]) && seen.add(r[distinct[0]]))).map(copy)
    },
    count: async ({ where }: { where?: Row } = {}) => find(where).length,
    create: async ({ data }: { data: Row }) => { const r = { id: `${prefix}${String(++n).padStart(8, '0')}`, createdAt: new Date(), ...data }; rows.push(r); return copy(r) },
    update: async ({ where, data }: { where: Row; data: Row }) => copy(Object.assign(find(where)[0], data)),
    updateMany: async ({ where, data }: { where: Row; data: Row }) => { const f = find(where); f.forEach(r => Object.assign(r, data)); return { count: f.length } },
    deleteMany: async ({ where }: { where: Row }) => { const f = find(where); f.forEach(r => rows.splice(rows.indexOf(r), 1)); return { count: f.length } },
  }
}

export function fakeStorage() {
  const files = new Map<string, Buffer>()
  const base = 'https://proiect.supabase.co/storage/v1/object/public/images/'
  return {
    files,
    module: {
      StorageNotConfigured: class extends Error {},
      putObject: async (p: string, b: Buffer) => { files.set(p, b) },
      removeObjects: async (ps: string[]) => { ps.forEach(p => files.delete(p)) },
      moveObject: async (a: string, b: string) => { files.set(b, files.get(a)!); files.delete(a) },
      readHead: async (p: string) => (files.has(p) ? { head: files.get(p)!.subarray(0, 1), size: files.get(p)!.length } : null),
      downloadObject: async (p: string) => files.get(p)!,
      publicUrl: (p: string) => base + p,
      pathFromPublicUrl: (u: string) => (u.startsWith(base) ? u.slice(base.length) : null),
      signedUpload: async () => ({ signedUrl: 'https://x' }),
    },
    at: (url: string) => files.get(url.slice(base.length))!,
  }
}

/** Dreptunghiul în care două randări diferă (= semnul), în fracțiuni din lățime/înălțime; null = identice. */
export async function signBounds(signed: Buffer, plain: Buffer, threshold = 90) {
  const [a, b] = await Promise.all([signed, plain].map(x => sharp(x).flatten({ background: '#777' }).toColourspace('srgb').raw().toBuffer({ resolveWithObject: true })))
  const { width: w, height: h, channels: c } = a.info
  if (b.info.width !== w || b.info.height !== h) throw new Error('dimensiuni diferite')
  let x0 = w, x1 = -1, y0 = h, y1 = -1
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * c
    if (Math.abs(a.data[i] - b.data[i]) + Math.abs(a.data[i + 1] - b.data[i + 1]) + Math.abs(a.data[i + 2] - b.data[i + 2]) > threshold) {
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
  }
  return x1 < 0 ? null : { left: x0 / w, right: (x1 + 1) / w, top: y0 / h, bottom: (y1 + 1) / h, wide: (x1 - x0) / Math.max(1, y1 - y0) }
}

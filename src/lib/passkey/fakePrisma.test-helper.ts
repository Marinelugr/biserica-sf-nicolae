// Prisma în memorie, doar cu operațiile folosite de modulul passkey — DOAR pentru teste.
type Row = Record<string, unknown>

function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([k, v]) => {
    if (k === 'NOT') return !matches(row, v as Row)
    if (v && typeof v === 'object' && !(v instanceof Date) && ('gt' in v || 'lt' in v)) {
      const r = row[k] as Date
      if ('gt' in v && !(r > (v as { gt: Date }).gt)) return false
      if ('lt' in v && !(r < (v as { lt: Date }).lt)) return false
      return true
    }
    if (v instanceof Date) return (row[k] as Date)?.getTime() === v.getTime()
    return row[k] === v
  })
}
const pick = (row: Row, select?: Record<string, boolean>) => select ? Object.fromEntries(Object.keys(select).map(k => [k, row[k]])) : { ...row }

function table(defaults: (data: Row) => Row, unique: string[]) {
  const rows: Row[] = []
  let seq = 0
  return {
    rows,
    async create({ data, select }: { data: Row; select?: Record<string, boolean> }) {
      for (const u of unique) if (rows.some(r => r[u] === data[u])) throw Object.assign(new Error('Unique'), { code: 'P2002' })
      const row = { id: `id${++seq}`, createdAt: new Date(), ...defaults(data), ...data }
      rows.push(row)
      return pick(row, select)
    },
    async findUnique({ where, select }: { where: Row; select?: Record<string, boolean> }) {
      const r = rows.find(x => matches(x, where))
      return r ? pick(r, select) : null
    },
    async findMany({ where, select }: { where?: Row; select?: Record<string, boolean> }) {
      return rows.filter(x => matches(x, where)).map(r => pick(r, select))
    },
    async updateMany({ where, data }: { where: Row; data: Row }) {
      const hit = rows.filter(x => matches(x, where))
      hit.forEach(r => Object.assign(r, data))
      return { count: hit.length }
    },
    async deleteMany({ where }: { where?: Row }) {
      const keep = rows.filter(x => !matches(x, where))
      const count = rows.length - keep.length
      rows.splice(0, rows.length, ...keep)
      return { count }
    },
    async count({ where }: { where?: Row }) { return rows.filter(x => matches(x, where)).length },
  }
}

export function createFakePrisma() {
  const user = table(() => ({ password: null, role: 'admin', name: null }), ['email'])
  const authChallenge = table(() => ({ usedAt: null, userId: null }), ['challengeHash'])
  const passkeyTable = table(() => ({ revokedAt: null, lastUsedAt: null, counter: BigInt(0), transports: [], backedUp: false }), ['credentialId'])
  const passkey = {
    ...passkeyTable,
    async findUnique({ where, include }: { where: Row; include?: { user?: unknown } }) {
      const r = passkeyTable.rows.find(x => matches(x, where))
      if (!r) return null
      if (!include?.user) return { ...r }
      const u = user.rows.find(x => x.id === r.userId)
      return { ...r, user: u ? { id: u.id } : null }
    },
  }
  return {
    user, authChallenge, passkey,
    /** Ca ON DELETE CASCADE: șterge utilizatorul și passkey-urile lui. */
    deleteUser(id: string) {
      user.rows.splice(user.rows.findIndex(r => r.id === id), 1)
      passkeyTable.rows.splice(0, passkeyTable.rows.length, ...passkeyTable.rows.filter(r => r.userId !== id))
    },
  }
}

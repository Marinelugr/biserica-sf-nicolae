// Doar pentru E2E: orice suită pornită cu `node --import ./e2e/acces-public/rls-preload.mjs e2e/<suita>.e2e.mjs` rulează cu accesul public închis.
// Înainte de pornirea bazei PGlite aplică rolurile Supabase și migrarea reală, apoi lucrează ca un rol fără superuser.
import fs from 'node:fs'
import { PGLiteSocketServer } from '@electric-sql/pglite-socket'
const sql = p => fs.readFileSync(new URL(p, import.meta.url), 'utf8')
const start = PGLiteSocketServer.prototype.start
PGLiteSocketServer.prototype.start = async function () {
  await this.db.exec(sql('./supabase-roles.sql'))
  await this.db.exec(sql('../../prisma/securitate/acces-public.sql'))
  const { rows: [r] } = await this.db.query(`SELECT current_user AS u, (SELECT count(*)::int FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND relrowsecurity) AS n`)
  if (r.u !== 'app_owner' || !r.n) throw new Error('RLS nu s-a aplicat în test')
  console.log(`[rls] ${r.n} tabele cu RLS, rol ${r.u}`)
  return start.call(this)
}

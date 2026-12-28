#!/usr/bin/env node
/**
 * Accesul public la bază (docs/securitate-baza-de-date.md): rolurile `anon` și `authenticated` nu pot citi sau scrie nimic,
 * nici în tabelele create ulterior; aplicația citește și scrie normal. Bază PGlite temporară, fără date reale.
 *   npx prisma migrate diff --from-empty --to-schema prisma/schema.prisma --script > /cale/schema.sql
 *   SCHEMA_SQL=/cale/schema.sql [ROLLBACK_SQL=/cale/rollback.sql] node e2e/acces-public.e2e.mjs
 */
import fs from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
const read = p => fs.readFileSync(p, 'utf8')
const up = read('prisma/securitate/acces-public.sql'), check = read('prisma/securitate/verificare.sql')
let failed = 0, total = 0
const ok = (name, pass, extra = '') => { total++; if (!pass) failed++; if (!pass || !name.startsWith('·')) console.log(`${pass ? '✓' : '✗'} ${name} ${extra}`) }
const pg = new PGlite(); await pg.waitReady
await pg.exec(read(process.env.SCHEMA_SQL)); await pg.exec(read('e2e/acces-public/supabase-roles.sql'))
const q = async (sql, p) => (await pg.query(sql, p)).rows
const tables = (await q(`SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' ORDER BY 1`)).map(r => r.relname)
const state = async () => JSON.stringify([
  await q(`SELECT relname, relrowsecurity, (SELECT array_agg(a::text ORDER BY a::text) FROM unnest(relacl) a) acl FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' ORDER BY 1`),
  await q(`SELECT defaclnamespace::regnamespace::text ns, defaclobjtype, (SELECT array_agg(a::text ORDER BY a::text) FROM unnest(defaclacl) a) acl FROM pg_default_acl ORDER BY 1, 2`)])
const attempt = async (role, sql) => {
  await pg.exec(`BEGIN; SET LOCAL ROLE ${role}`)
  try { await pg.query(sql); return 'permis' } catch (e) { return e.code } finally { await pg.exec('ROLLBACK') }
}
const ops = async t => { const [{ c }] = await q(`SELECT attname c FROM pg_attribute WHERE attrelid = $1::regclass AND attnum = 1`, [`public."${t}"`])
  return { citire: `SELECT * FROM "${t}"`, scriere: `INSERT INTO "${t}" DEFAULT VALUES`, modificare: `UPDATE "${t}" SET "${c}" = "${c}"`, stergere: `DELETE FROM "${t}"`, golire: `TRUNCATE "${t}" CASCADE` } }
const before = await state()
ok('înainte: anon citește (testul chiar măsoară ceva)', await attempt('anon', 'SELECT * FROM "User"') === 'permis')
await pg.exec(up)
const after = await state(); await pg.exec(up)
ok('migrarea se poate repeta fără efect', await state() === after)
for (const role of ['anon', 'authenticated']) {
  let denied = 0, n = 0
  for (const t of tables) for (const [name, sql] of Object.entries(await ops(t))) { const r = await attempt(role, sql); n++; if (r === '42501') denied++; ok(`· ${role} ${name} ${t}`, r === '42501', r) }
  ok(`${role}: ${denied}/${n} operații refuzate pe ${tables.length} tabele`, denied === n)
}
ok('verificare.sql nu găsește nimic', (await q(check)).length === 0)
await pg.exec(`CREATE TABLE "TabelNou" (id serial PRIMARY KEY); CREATE FUNCTION functie_noua() RETURNS int LANGUAGE sql SECURITY DEFINER AS 'SELECT 1'`)
ok('tabel nou: refuzat pentru anon', await attempt('anon', 'SELECT * FROM "TabelNou"') === '42501')
ok('funcție nouă: refuzată pentru anon', await attempt('anon', 'SELECT functie_noua()') === '42501')
ok('service_role citește tabelul nou și funcția', await attempt('service_role', 'SELECT functie_noua() FROM "TabelNou"') === 'permis')
ok('verificare.sql semnalează tabelul fără RLS', (await q(check)).some(r => r.obiect === 'TabelNou'))
await pg.exec(up); ok('repetarea migrării îl acoperă', (await q(check)).length === 0)
await pg.exec('DROP TABLE "TabelNou"; DROP FUNCTION functie_noua()')
await q(`INSERT INTO "Setting" (key, value) VALUES ('proba', '1')`)
ok('aplicația scrie și citește', (await q(`UPDATE "Setting" SET value = '2' WHERE key = 'proba' RETURNING value`))[0]?.value === '2' && (await q(`DELETE FROM "Setting" WHERE key = 'proba' RETURNING key`)).length === 1)
if (process.env.ROLLBACK_SQL) { await pg.exec(read(process.env.ROLLBACK_SQL)); ok('ROLLBACK readuce exact starea dinainte', await state() === before) }
await pg.close(); console.log(failed ? `✗ ${failed} din ${total} au picat` : `Toate cele ${total} verificări au trecut`); process.exit(failed ? 1 : 0)

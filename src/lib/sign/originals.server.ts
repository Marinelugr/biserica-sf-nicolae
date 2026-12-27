// Depozitul PRIVAT al originalelor, pe discul TopHost, în afara public_html (nu în Supabase, unde sunt doar 1 GB).
// Numele fișierului e hash-ul lui: aceeași poză se păstrează o singură dată. Originalul poate conține GPS, deci nu se
// servește niciodată; din el se fac doar versiuni procesate.
import { randomBytes } from 'node:crypto'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

export class OriginalsError extends Error {}

const FORBIDDEN = new Set(['public_html', 'public', 'www', 'htdocs', '.next'])
const SAFE = /^(?:[0-9a-f]{2}\/[0-9a-f]{64}(?:\.redus)?|derivate\/[a-z0-9]{8,40}-[a-z]{2,8}-v\d{1,4})\.[a-z]{3,4}$/

/** MEDIA_ORIGINALS_DIR sau ~/parohie-originale. Refuză orice loc servit pe web sau înlocuit la deploy (folderul aplicației). */
export function originalsDir(env: Record<string, string | undefined> = process.env, cwd = process.cwd()): string {
  const dir = env.MEDIA_ORIGINALS_DIR?.trim() || path.join(os.homedir(), 'parohie-originale')
  if (!path.isAbsolute(dir)) throw new OriginalsError('MEDIA_ORIGINALS_DIR trebuie să fie o cale absolută.')
  const full = path.resolve(dir)
  if (full.split(path.sep).some(s => FORBIDDEN.has(s))) throw new OriginalsError('Depozitul originalelor nu poate fi într-un folder public.')
  const app = path.resolve(cwd)
  if (full === app || full.startsWith(app + path.sep)) throw new OriginalsError('Depozitul originalelor nu poate fi în folderul aplicației (se înlocuiește la deploy).')
  return full
}

function locate(rel: string): string {
  if (!SAFE.test(rel)) throw new OriginalsError('Cale nepermisă.')
  return path.join(originalsDir(), rel)
}

export function originalRelPath(hash: string, ext: string, reduced = false): string {
  return `${hash.slice(0, 2)}/${hash}${reduced ? '.redus' : ''}.${ext}`
}

export async function readPrivate(rel: string): Promise<Buffer | null> {
  try { return await fs.readFile(locate(rel)) } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw e
  }
}

/** Scriere atomică (fișier temporar + redenumire), citibilă doar de contul aplicației. */
export async function writePrivate(rel: string, data: Buffer): Promise<void> {
  const file = locate(rel)
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 })
  // un symlink pus din greșeală spre public_html ar ocoli verificarea căii
  const real = await fs.realpath(path.dirname(file))
  if (real.split(path.sep).some(s => FORBIDDEN.has(s))) throw new OriginalsError('Depozitul originalelor nu poate fi într-un folder public.')
  const tmp = `${file}.${randomBytes(6).toString('hex')}.tmp`
  try {
    await fs.writeFile(tmp, data, { mode: 0o600, flag: 'wx' })
    await fs.rename(tmp, file)
  } catch (e) {
    await fs.rm(tmp, { force: true })
    throw e
  }
}

export async function hasPrivate(rel: string): Promise<boolean> {
  return fs.access(locate(rel)).then(() => true, () => false)
}

export async function removePrivate(rel: string): Promise<void> {
  await fs.rm(locate(rel), { force: true })
}

/** Peste limită, originalele noi se păstrează în varianta redusă (max 3000 px). TopHost: cota contului e 12 GB. */
export function originalsLimitBytes(env: Record<string, string | undefined> = process.env): number {
  const mb = Number(env.MEDIA_ORIGINALS_LIMIT_MB)
  return (Number.isFinite(mb) && mb >= 0 && env.MEDIA_ORIGINALS_LIMIT_MB ? mb : 8000) * 1024 * 1024
}

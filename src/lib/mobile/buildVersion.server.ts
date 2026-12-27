import { readFileSync } from 'node:fs'
import path from 'node:path'

let version: string | null = null

/** Id-ul build-ului curent (.next/BUILD_ID, și în bundle-ul standalone): versiunea service worker-ului. */
export function buildVersion(): string {
  if (version === null) {
    try { version = readFileSync(path.join(process.cwd(), '.next', 'BUILD_ID'), 'utf8').trim() } catch { version = 'dev' }
  }
  return version
}

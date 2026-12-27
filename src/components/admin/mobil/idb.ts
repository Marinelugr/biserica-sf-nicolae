// IndexedDB minimal (fără bibliotecă): ciornele și pozele încă netrimise rămân în telefon,
// chiar dacă închizi aplicația sau pierzi semnalul.

const DB = 'pm-mobil'
const VERSION = 1
export const DRAFTS = 'drafts'
export const BLOBS = 'blobs'

/**
 * O poză sau un video încă netrimis. Se păstrează octeții, nu Blob-ul: Safari (navigare privată, unele versiuni) refuză
 * Blob-uri în IndexedDB sau le pierde la citire. `blob` există doar la fișierele puse de versiunea veche a aplicației.
 */
export interface StoredFile { id: string; clientId: string; data?: ArrayBuffer; blob?: Blob; name: string; type: string; lastModified: number }

export async function storeFile(id: string, clientId: string, f: File): Promise<void> {
  await idbPut(BLOBS, { id, clientId, data: await f.arrayBuffer(), name: f.name, type: f.type, lastModified: f.lastModified } satisfies StoredFile)
}

export async function loadFile(id: string): Promise<File | null> {
  const r = await idbGet<StoredFile>(BLOBS, id).catch(() => undefined)
  const data = r?.data ?? await r?.blob?.arrayBuffer().catch(() => undefined)
  return r && data ? new File([data], r.name, { type: r.type, lastModified: r.lastModified }) : null
}

let opening: Promise<IDBDatabase> | null = null

function open(): Promise<IDBDatabase> {
  if (opening) return opening
  opening = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(DRAFTS)) db.createObjectStore(DRAFTS, { keyPath: 'doc.clientId' })
      if (!db.objectStoreNames.contains(BLOBS)) db.createObjectStore(BLOBS, { keyPath: 'id' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => { opening = null; reject(req.error) }
  })
  return opening
}

function wrap<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error) })
}

export async function idbGet<T>(store: string, key: string): Promise<T | undefined> {
  const db = await open()
  return wrap(db.transaction(store).objectStore(store).get(key)) as Promise<T | undefined>
}

export async function idbAll<T>(store: string): Promise<T[]> {
  const db = await open()
  return wrap(db.transaction(store).objectStore(store).getAll()) as Promise<T[]>
}

export async function idbPut(store: string, value: unknown): Promise<void> {
  const db = await open()
  const tx = db.transaction(store, 'readwrite')
  tx.objectStore(store).put(value)
  await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error) })
}

export async function idbDelete(store: string, key: string): Promise<void> {
  const db = await open()
  const tx = db.transaction(store, 'readwrite')
  tx.objectStore(store).delete(key)
  await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error) })
}

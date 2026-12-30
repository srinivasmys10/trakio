// ─── Offline persistence adapter ─────────────────────────────────────────────
// A tiny key/value store over IndexedDB for offline caches, the mutation
// queue, temp-ID mappings and library drafts. Every record lives in one object
// store under `<table>:<key>` so prefix queries are cheap key-range scans.
//
// When IndexedDB is unavailable (SSR, Node tests, private browsing failures)
// the adapter falls back to an in-memory map, so callers never have to guard
// every access. Tests can inject a fresh memory adapter via
// `setOfflineStorageForTests`.

// `runActivities` / `runStreams` hold rich run records and their compressed
// sample streams (src/lib/offline/runActivityStore.ts), kept apart from the
// read cache so lists never load large stream blobs.
// `recordings` holds an in-progress GPS recording (offline/recordingStore.ts).
// `strengthDrafts` holds one in-progress strength session (strengthDraftStore.ts).
export type OfflineTable = 'cache' | 'mutations' | 'tempIds' | 'drafts' | 'meta' | 'runActivities' | 'runStreams' | 'recordings' | 'strengthDrafts'

export interface OfflineEntry<T> {
  key: string
  value: T
}

export interface OfflineStorage {
  get<T>(table: OfflineTable, key: string): Promise<T | null>
  put<T>(table: OfflineTable, key: string, value: T): Promise<void>
  delete(table: OfflineTable, key: string): Promise<void>
  entries<T>(table: OfflineTable, prefix?: string): Promise<OfflineEntry<T>[]>
  deletePrefix(table: OfflineTable, prefix?: string): Promise<void>
  clear(table?: OfflineTable): Promise<void>
  /** Removes every record whose key starts with `${userId}::` across all tables. */
  clearUser(userId: string): Promise<void>
}

const DB_NAME = 'trakio-offline'
const DB_VERSION = 1
const STORE_NAME = 'records'

function cloneValue<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value
  try {
    return typeof structuredClone === 'function' ? structuredClone(value) : (JSON.parse(JSON.stringify(value)) as T)
  } catch {
    return value
  }
}

function fullKey(table: OfflineTable, key: string): string {
  return `${table}:${key}`
}

function splitFullKey(full: string): { table: string; key: string } {
  const index = full.indexOf(':')
  return index === -1
    ? { table: '', key: full }
    : { table: full.slice(0, index), key: full.slice(index + 1) }
}

export function createMemoryOfflineStorage(): OfflineStorage {
  const records = new Map<string, unknown>()

  const storage: OfflineStorage = {
    async get<T>(table: OfflineTable, key: string): Promise<T | null> {
      const raw = records.get(fullKey(table, key))
      return raw === undefined ? null : cloneValue(raw as T)
    },
    async put<T>(table: OfflineTable, key: string, value: T): Promise<void> {
      records.set(fullKey(table, key), cloneValue(value))
    },
    async delete(table: OfflineTable, key: string): Promise<void> {
      records.delete(fullKey(table, key))
    },
    async entries<T>(table: OfflineTable, prefix = ''): Promise<OfflineEntry<T>[]> {
      const base = `${table}:${prefix}`
      const out: OfflineEntry<T>[] = []
      for (const [full, value] of records) {
        if (!full.startsWith(base)) continue
        out.push({ key: full.slice(table.length + 1), value: cloneValue(value as T) })
      }
      return out
    },
    async deletePrefix(table: OfflineTable, prefix = ''): Promise<void> {
      const base = `${table}:${prefix}`
      for (const full of [...records.keys()]) {
        if (full.startsWith(base)) records.delete(full)
      }
    },
    async clear(table?: OfflineTable): Promise<void> {
      if (!table) {
        records.clear()
        return
      }
      const base = `${table}:`
      for (const full of [...records.keys()]) {
        if (full.startsWith(base)) records.delete(full)
      }
    },
    async clearUser(userId: string): Promise<void> {
      const needle = `${userId}::`
      for (const full of [...records.keys()]) {
        const { key } = splitFullKey(full)
        if (key.startsWith(needle)) records.delete(full)
      }
    },
  }
  return storage
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'))
  })
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'))
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'))
  })
}

interface StoredRecord {
  key: string
  value: unknown
}

function isIndexedDbUnavailable(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  if (error.message === 'IndexedDB unavailable') return true
  const name = (error as { name?: string }).name
  return name === 'SecurityError' || name === 'NotSupportedError'
}

class IndexedDbOfflineStorage implements OfflineStorage {
  private dbPromise: Promise<IDBDatabase> | null = null
  private readonly fallback: OfflineStorage
  /** Mutations run in call order so a user-data wipe cannot race an earlier write. */
  private mutations: Promise<unknown> = Promise.resolve()

  constructor(fallback: OfflineStorage) {
    this.fallback = fallback
  }

  private serializeMutation<T>(operation: () => Promise<T>): Promise<T> {
    const run = this.mutations.then(operation, operation)
    this.mutations = run.then(() => undefined, () => undefined)
    return run
  }

  private open(): Promise<IDBDatabase> {
    if (this.dbPromise) return this.dbPromise
    this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
      const factory = typeof indexedDB !== 'undefined' ? indexedDB : null
      if (!factory) {
        reject(new Error('IndexedDB unavailable'))
        return
      }
      const request = factory.open(DB_NAME, DB_VERSION)
      request.onupgradeneeded = () => {
        const db = request.result
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'key' })
        }
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error ?? new Error('Could not open IndexedDB'))
      request.onblocked = () => reject(new Error('IndexedDB open blocked'))
    })
    return this.dbPromise
  }

  private async withDb<T>(
    operation: (db: IDBDatabase) => Promise<T>,
    fallback: () => Promise<T>,
  ): Promise<T> {
    let db: IDBDatabase
    try {
      db = await this.open()
    } catch (error) {
      this.dbPromise = null
      // Only a truly unavailable IndexedDB (SSR, private mode restrictions) may
      // use memory. Other open failures must surface instead of silently
      // splitting data between IndexedDB and memory.
      if (isIndexedDbUnavailable(error)) return fallback()
      throw error
    }
    try {
      return await operation(db)
    } catch (error) {
      const name = (error as { name?: string })?.name
      if (name === 'InvalidStateError' || name === 'AbortError') this.dbPromise = null
      // Operational failures (quota, blocked, closed DB) are real errors: never
      // divert this write/read to memory, which would lose or split account data.
      throw error
    }
  }

  get<T>(table: OfflineTable, key: string): Promise<T | null> {
    return this.withDb(async (db) => {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const result = await requestResult(tx.objectStore(STORE_NAME).get(fullKey(table, key))) as StoredRecord | undefined
      return result ? (result.value as T) : null
    }, () => this.fallback.get<T>(table, key))
  }

  put<T>(table: OfflineTable, key: string, value: T): Promise<void> {
    return this.serializeMutation(() => this.withDb(async (db) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).put({ key: fullKey(table, key), value } satisfies StoredRecord)
      await transactionDone(tx)
    }, () => this.fallback.put(table, key, value)))
  }

  delete(table: OfflineTable, key: string): Promise<void> {
    return this.serializeMutation(() => this.withDb(async (db) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      tx.objectStore(STORE_NAME).delete(fullKey(table, key))
      await transactionDone(tx)
    }, () => this.fallback.delete(table, key)))
  }

  entries<T>(table: OfflineTable, prefix = ''): Promise<OfflineEntry<T>[]> {
    return this.withDb(async (db) => {
      const tx = db.transaction(STORE_NAME, 'readonly')
      const store = tx.objectStore(STORE_NAME)
      const base = `${table}:${prefix}`
      const upper = `${table}:${prefix}\uffff`
      const range = IDBKeyRange.bound(base, upper)
      const out: OfflineEntry<T>[] = []
      await new Promise<void>((resolve, reject) => {
        const request = store.openCursor(range)
        request.onsuccess = () => {
          const cursor = request.result
          if (!cursor) {
            resolve()
            return
          }
          const record = cursor.value as StoredRecord
          const { table: recordTable, key } = splitFullKey(record.key)
          if (recordTable === table) out.push({ key, value: record.value as T })
          cursor.continue()
        }
        request.onerror = () => reject(request.error ?? new Error('IndexedDB cursor failed'))
      })
      return out
    }, () => this.fallback.entries<T>(table, prefix))
  }

  deletePrefix(table: OfflineTable, prefix = ''): Promise<void> {
    return this.serializeMutation(() => this.withDb(async (db) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      const store = tx.objectStore(STORE_NAME)
      const base = `${table}:${prefix}`
      const upper = `${table}:${prefix}\uffff`
      const range = IDBKeyRange.bound(base, upper)
      await new Promise<void>((resolve, reject) => {
        const request = store.openCursor(range)
        request.onsuccess = () => {
          const cursor = request.result
          if (!cursor) {
            resolve()
            return
          }
          cursor.delete()
          cursor.continue()
        }
        request.onerror = () => reject(request.error ?? new Error('IndexedDB cursor failed'))
      })
      await transactionDone(tx)
    }, () => this.fallback.deletePrefix(table, prefix)))
  }

  clear(table?: OfflineTable): Promise<void> {
    return this.serializeMutation(() => this.withDb(async (db) => {
      const tx = db.transaction(STORE_NAME, 'readwrite')
      const store = tx.objectStore(STORE_NAME)
      if (!table) {
        store.clear()
      } else {
        store.delete(IDBKeyRange.bound(`${table}:`, `${table}:\uffff`))
      }
      await transactionDone(tx)
    }, () => this.fallback.clear(table)))
  }

  clearUser(userId: string): Promise<void> {
    return this.serializeMutation(() => this.withDb(async (db) => {
      const needle = `${userId}::`
      const tx = db.transaction(STORE_NAME, 'readwrite')
      const store = tx.objectStore(STORE_NAME)
      await new Promise<void>((resolve, reject) => {
        const request = store.openCursor()
        request.onsuccess = () => {
          const cursor = request.result
          if (!cursor) {
            resolve()
            return
          }
          const record = cursor.value as StoredRecord
          const { key } = splitFullKey(record.key)
          if (key.startsWith(needle)) cursor.delete()
          cursor.continue()
        }
        request.onerror = () => reject(request.error ?? new Error('IndexedDB cursor failed'))
      })
      await transactionDone(tx)
    }, () => this.fallback.clearUser(userId)))
  }
}

let activeStorage: OfflineStorage | null = null
let memoryFallback: OfflineStorage | null = null

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined' && indexedDB !== null
}

export function getOfflineStorage(): OfflineStorage {
  if (activeStorage) return activeStorage
  memoryFallback = memoryFallback ?? createMemoryOfflineStorage()
  activeStorage = hasIndexedDb()
    ? new IndexedDbOfflineStorage(memoryFallback)
    : memoryFallback
  return activeStorage
}

/** Replaces the active adapter (tests) or restores the default with `null`. */
export function setOfflineStorageForTests(storage: OfflineStorage | null): void {
  activeStorage = storage
  if (storage === null) memoryFallback = null
}

export function resetOfflineStorageForTests(): OfflineStorage {
  const storage = createMemoryOfflineStorage()
  setOfflineStorageForTests(storage)
  return storage
}

/** Prefixes every user-scoped key so sign-out cleanup can wipe one account. */
export function userScopedKey(userId: string, key: string): string {
  return `${userId}::${key}`
}

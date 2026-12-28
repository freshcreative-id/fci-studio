const CACHE_DB_NAME = "fci-studio-cache"
const CACHE_STORE_NAME = "studio-state"
const LATEST_RESULT_KEY = "latest-result"
const RESULT_INDEX_KEY = "result-index"
const RESULT_ITEM_PREFIX = "result-item:"
const REFERENCES_KEY = "reference-uploads"
const CACHE_DB_VERSION = 1

const managedBlobUrls = new Set<string>()
const lastPersistedEntryByRefId = new Map<string, unknown>()

async function urlToBlob(url: string): Promise<Blob | null> {
  try {
    const res = await fetch(url)
    if (!res.ok) return null
    return await res.blob()
  } catch {
    return null
  }
}

function registerManagedBlobUrl(blob: Blob): string {
  const url = URL.createObjectURL(blob)
  managedBlobUrls.add(url)
  return url
}

/**
 * Converts `data:image/...` strings and `Blob` values into lightweight `blob:` Object URLs
 * so multi-MB images live in Chromium's native Blob store instead of V8 JS heap.
 */
export async function compactDataUrlsToBlobUrls<T>(value: T): Promise<T> {
  if (typeof value === "string") {
    if (value.startsWith("data:image/")) {
      const blob = await urlToBlob(value)
      if (blob) return registerManagedBlobUrl(blob) as unknown as T
    }
    return value
  }
  if (value instanceof Blob) {
    return registerManagedBlobUrl(value) as unknown as T
  }
  if (Array.isArray(value)) {
    return (await Promise.all(value.map((item) => compactDataUrlsToBlobUrls(item)))) as unknown as T
  }
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(obj)) {
      out[k] = await compactDataUrlsToBlobUrls(v)
    }
    return out as T
  }
  return value
}

async function serializeBlobsForIdb<T>(value: T): Promise<T> {
  if (typeof value === "string") {
    if (value.startsWith("blob:") || value.startsWith("data:image/")) {
      const blob = await urlToBlob(value)
      if (blob) return blob as unknown as T
    }
    return value
  }
  if (Array.isArray(value)) {
    return (await Promise.all(value.map((item) => serializeBlobsForIdb(item)))) as unknown as T
  }
  if (value && typeof value === "object" && !(value instanceof Blob)) {
    const obj = value as Record<string, unknown>
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(obj)) {
      out[k] = await serializeBlobsForIdb(v)
    }
    return out as T
  }
  return value
}

function collectBlobUrls(value: unknown, active: Set<string>) {
  if (typeof value === "string") {
    if (value.startsWith("blob:")) active.add(value)
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) collectBlobUrls(item, active)
    return
  }
  if (value && typeof value === "object" && !(value instanceof Blob)) {
    for (const v of Object.values(value as Record<string, unknown>)) {
      collectBlobUrls(v, active)
    }
  }
}

/**
 * Revokes managed `blob:` URLs that are no longer referenced in `root` (e.g. evicted history).
 */
export function pruneUnusedManagedBlobUrls(root: unknown): void {
  if (managedBlobUrls.size === 0) return
  const active = new Set<string>()
  collectBlobUrls(root, active)
  for (const url of managedBlobUrls) {
    if (!active.has(url)) {
      URL.revokeObjectURL(url)
      managedBlobUrls.delete(url)
    }
  }
}

function revokeAllManagedBlobUrls(): void {
  for (const url of managedBlobUrls) {
    URL.revokeObjectURL(url)
  }
  managedBlobUrls.clear()
}

type ResultIndex = {
  refIds: string[]
  selectedImageIndex?: number
}

function openCacheDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === "undefined" || !("indexedDB" in window)) {
      reject(new Error("IndexedDB is unavailable"))
      return
    }

    const request = window.indexedDB.open(CACHE_DB_NAME, CACHE_DB_VERSION)

    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(CACHE_STORE_NAME)) {
        db.createObjectStore(CACHE_STORE_NAME)
      }
    }

    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error("Failed to open IndexedDB"))
  })
}

function idbGet<T>(store: IDBObjectStore, key: IDBValidKey): Promise<T | undefined> {
  return new Promise((resolve) => {
    const req = store.get(key)
    req.onsuccess = () => resolve(req.result as T | undefined)
    req.onerror = () => resolve(undefined)
  })
}

/**
 * Reads the latest cached studio result from IndexedDB (per-photo sharded keys with legacy fallback).
 */
export async function readCachedStudioResult<T>(): Promise<T | null> {
  try {
    const db = await openCacheDatabase()
    return await new Promise<T | null>((resolve) => {
      const transaction = db.transaction(CACHE_STORE_NAME, "readonly")
      const store = transaction.objectStore(CACHE_STORE_NAME)
      let settled = false
      const finish = (value: T | null) => {
        if (settled) return
        settled = true
        resolve(value)
      }

      transaction.oncomplete = () => db.close()
      transaction.onerror = () => {
        db.close()
        finish(null)
      }
      transaction.onabort = () => {
        db.close()
        finish(null)
      }

      void idbGet<ResultIndex>(store, RESULT_INDEX_KEY).then(async (index) => {
        if (index && Array.isArray(index.refIds)) {
          const historyByRefId: Record<string, unknown> = {}
          const entries = await Promise.all(
            index.refIds.map(async (refId) => ({
              refId,
              entry: await idbGet<unknown>(store, `${RESULT_ITEM_PREFIX}${refId}`),
            }))
          )
          for (const { refId, entry } of entries) {
            if (entry !== undefined) {
              historyByRefId[refId] = await compactDataUrlsToBlobUrls(entry)
            }
          }
          finish({
            historyByRefId,
            selectedImageIndex: index.selectedImageIndex ?? 0,
          } as T)
          return
        }

        const legacy = await idbGet<T>(store, LATEST_RESULT_KEY)
        finish(legacy ? await compactDataUrlsToBlobUrls(legacy) : null)
      })
    })
  } catch {
    return null
  }
}

/**
 * Persists studio results per photo in IndexedDB so large batches never hit single-record limits.
 */
export async function writeCachedStudioResult<T>(value: T): Promise<void> {
  try {
    const payload = value as {
      historyByRefId?: Record<string, unknown>
      selectedImageIndex?: number
    }
    const historyByRefId = payload?.historyByRefId
    if (!historyByRefId || typeof historyByRefId !== "object") {
      return
    }

    const db = await openCacheDatabase()
    const nextRefIds = Object.keys(historyByRefId)

    // Read previous index to prune deleted items cleanly.
    const prevIndex = await new Promise<ResultIndex | undefined>((resolve) => {
      const tx = db.transaction(CACHE_STORE_NAME, "readonly")
      const store = tx.objectStore(CACHE_STORE_NAME)
      const req = store.get(RESULT_INDEX_KEY)
      req.onsuccess = () => resolve(req.result as ResultIndex | undefined)
      req.onerror = () => resolve(undefined)
      tx.onabort = () => resolve(undefined)
    })

    const nextSet = new Set(nextRefIds)
    const staleIds = (prevIndex?.refIds ?? []).filter((id) => !nextSet.has(id))

    // Write only modified photos so large batches never re-serialize untouched history items.
    const savedRefIds: string[] = []
    for (const refId of nextRefIds) {
      const entry = historyByRefId[refId]
      if (lastPersistedEntryByRefId.get(refId) === entry) {
        savedRefIds.push(refId)
        continue
      }
      const serialized = await serializeBlobsForIdb(entry)
      const ok = await new Promise<boolean>((resolve) => {
        const tx = db.transaction(CACHE_STORE_NAME, "readwrite")
        const store = tx.objectStore(CACHE_STORE_NAME)
        store.put(serialized, `${RESULT_ITEM_PREFIX}${refId}`)
        tx.oncomplete = () => resolve(true)
        tx.onerror = () => resolve(false)
        tx.onabort = () => resolve(false)
      })
      if (ok) {
        lastPersistedEntryByRefId.set(refId, entry)
        savedRefIds.push(refId)
      }
    }
    for (const staleId of staleIds) {
      lastPersistedEntryByRefId.delete(staleId)
    }

    await new Promise<void>((resolve) => {
      const tx = db.transaction(CACHE_STORE_NAME, "readwrite")
      const store = tx.objectStore(CACHE_STORE_NAME)
      for (const staleId of staleIds) {
        store.delete(`${RESULT_ITEM_PREFIX}${staleId}`)
      }
      store.delete(LATEST_RESULT_KEY)
      store.put(
        {
          refIds: savedRefIds,
          selectedImageIndex: payload.selectedImageIndex ?? 0,
        } satisfies ResultIndex,
        RESULT_INDEX_KEY
      )
      tx.oncomplete = () => {
        db.close()
        resolve()
      }
      tx.onerror = () => {
        db.close()
        resolve()
      }
      tx.onabort = () => {
        db.close()
        resolve()
      }
    })
  } catch {
    // Ignore storage quota or private-browsing IndexedDB errors.
  }
}

/**
 * Clears all cached studio results from IndexedDB.
 */
export async function clearCachedStudioResult(): Promise<void> {
  lastPersistedEntryByRefId.clear()
  revokeAllManagedBlobUrls()
  try {
    const db = await openCacheDatabase()
    await new Promise<void>((resolve) => {
      const transaction = db.transaction(CACHE_STORE_NAME, "readwrite")
      const store = transaction.objectStore(CACHE_STORE_NAME)
      const keysReq = store.getAllKeys()
      keysReq.onsuccess = () => {
        for (const key of keysReq.result) {
          if (
            key === LATEST_RESULT_KEY ||
            key === RESULT_INDEX_KEY ||
            (typeof key === "string" && key.startsWith(RESULT_ITEM_PREFIX))
          ) {
            store.delete(key)
          }
        }
      }

      transaction.oncomplete = () => {
        db.close()
        resolve()
      }
      transaction.onerror = () => {
        db.close()
        resolve()
      }
      transaction.onabort = () => {
        db.close()
        resolve()
      }
    })
  } catch {
    // Ignore IndexedDB errors when clearing cache.
  }
}

export type CachedReferenceItem = {
  id: string
  file: File
}

export type CachedReferencesPayload = {
  items: CachedReferenceItem[]
  selectedIds: string[]
}

/**
 * Reads cached reference files and their selected IDs from IndexedDB.
 */
export async function readCachedReferences(): Promise<CachedReferencesPayload | null> {
  try {
    const db = await openCacheDatabase()
    return await new Promise<CachedReferencesPayload | null>((resolve) => {
      const transaction = db.transaction(CACHE_STORE_NAME, "readonly")
      const store = transaction.objectStore(CACHE_STORE_NAME)
      const request = store.get(REFERENCES_KEY)

      request.onsuccess = () => resolve((request.result as CachedReferencesPayload | undefined) ?? null)
      request.onerror = () => resolve(null)
      transaction.oncomplete = () => db.close()
      transaction.onerror = () => db.close()
      transaction.onabort = () => {
        db.close()
        resolve(null)
      }
    })
  } catch {
    return null
  }
}

/**
 * Persists uploaded reference files and selection state in IndexedDB.
 */
export async function writeCachedReferences(payload: CachedReferencesPayload): Promise<void> {
  try {
    const db = await openCacheDatabase()
    await new Promise<void>((resolve) => {
      const transaction = db.transaction(CACHE_STORE_NAME, "readwrite")
      const store = transaction.objectStore(CACHE_STORE_NAME)
      store.put(payload, REFERENCES_KEY)

      transaction.oncomplete = () => {
        db.close()
        resolve()
      }
      transaction.onerror = () => {
        db.close()
        resolve()
      }
      transaction.onabort = () => {
        db.close()
        resolve()
      }
    })
  } catch {
    // Ignore IndexedDB quota or private-browsing errors.
  }
}

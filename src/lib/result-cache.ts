const CACHE_DB_NAME = "fci-studio-cache"
const CACHE_STORE_NAME = "studio-state"
const LATEST_RESULT_KEY = "latest-result"
const REFERENCES_KEY = "reference-uploads"
const CACHE_DB_VERSION = 1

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

/**
 * Reads the latest cached studio result from IndexedDB.
 */
export async function readCachedStudioResult<T>(): Promise<T | null> {
  try {
    const db = await openCacheDatabase()
    return await new Promise<T | null>((resolve) => {
      const transaction = db.transaction(CACHE_STORE_NAME, "readonly")
      const store = transaction.objectStore(CACHE_STORE_NAME)
      const request = store.get(LATEST_RESULT_KEY)

      request.onsuccess = () => resolve((request.result as T | undefined) ?? null)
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
 * Persists the latest generated studio result in IndexedDB so it survives page refreshes.
 */
export async function writeCachedStudioResult<T>(value: T): Promise<void> {
  try {
    const db = await openCacheDatabase()
    await new Promise<void>((resolve) => {
      const transaction = db.transaction(CACHE_STORE_NAME, "readwrite")
      const store = transaction.objectStore(CACHE_STORE_NAME)
      store.put(value, LATEST_RESULT_KEY)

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
    // Ignore storage quota or private-browsing IndexedDB errors.
  }
}

/**
 * Clears the cached studio result from IndexedDB.
 */
export async function clearCachedStudioResult(): Promise<void> {
  try {
    const db = await openCacheDatabase()
    await new Promise<void>((resolve) => {
      const transaction = db.transaction(CACHE_STORE_NAME, "readwrite")
      const store = transaction.objectStore(CACHE_STORE_NAME)
      store.delete(LATEST_RESULT_KEY)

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

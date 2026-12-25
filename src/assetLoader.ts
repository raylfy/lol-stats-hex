import { loadLcuAssets } from "./api"

type Waiter = {
  resolve: (value: string) => void
  reject: (reason?: unknown) => void
}

const MAX_ASSET_CACHE_ENTRIES = 600
const MAX_MISSING_CACHE_ENTRIES = 1000

const cache = new Map<string, string>()
const missingPaths = new Set<string>()
const waiters = new Map<string, Waiter[]>()
let queuedPaths = new Set<string>()
let flushTimer: number | null = null

function setCachedAsset(path: string, dataUrl: string) {
  if (cache.has(path)) cache.delete(path)
  cache.set(path, dataUrl)
  while (cache.size > MAX_ASSET_CACHE_ENTRIES) {
    const oldest = cache.keys().next().value
    if (oldest === undefined) break
    cache.delete(oldest)
  }
}

function markMissingAsset(path: string) {
  if (missingPaths.size >= MAX_MISSING_CACHE_ENTRIES) {
    missingPaths.clear()
  }
  missingPaths.add(path)
}

export function loadAssetDataUrl(path: string) {
  const cached = cache.get(path)
  if (cached) {
    // 刷新 LRU 访问顺序
    cache.delete(path)
    cache.set(path, cached)
    return Promise.resolve(cached)
  }
  if (missingPaths.has(path)) {
    return Promise.reject(new Error(`asset not found: ${path}`))
  }

  return new Promise<string>((resolve, reject) => {
    const existingWaiters = waiters.get(path)
    if (existingWaiters) {
      existingWaiters.push({ resolve, reject })
      return
    }

    waiters.set(path, [{ resolve, reject }])
    queuedPaths.add(path)
    scheduleFlush()
  })
}

function scheduleFlush() {
  if (flushTimer !== null) return
  flushTimer = window.setTimeout(flushAssetQueue, 0)
}

async function flushAssetQueue() {
  flushTimer = null
  const paths = Array.from(queuedPaths)
  queuedPaths = new Set()
  if (paths.length === 0) return

  try {
    const result = await loadLcuAssets(paths)
    for (const path of paths) {
      const dataUrl = result[path]
      const pathWaiters = waiters.get(path) || []
      waiters.delete(path)

      if (!dataUrl) {
        markMissingAsset(path)
        pathWaiters.forEach(({ reject }) => reject(new Error(`asset not found: ${path}`)))
        continue
      }

      missingPaths.delete(path)
      setCachedAsset(path, dataUrl)
      pathWaiters.forEach(({ resolve }) => resolve(dataUrl))
    }
  } catch (error) {
    for (const path of paths) {
      const pathWaiters = waiters.get(path) || []
      waiters.delete(path)
      pathWaiters.forEach(({ reject }) => reject(error))
    }
  }
}

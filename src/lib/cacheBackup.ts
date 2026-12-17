const CACHE_NAME = 'todaywell-kv-v1'
const KEY_PREFIX = '/__tw_kv__/'

function hasCaches(): boolean {
  return typeof caches !== 'undefined' && typeof caches.open === 'function'
}

function entryUrl(key: string): string {
  return `${KEY_PREFIX}${encodeURIComponent(key)}`
}

let writeChain: Promise<void> = Promise.resolve()

/** 串行写入，避免连续修改时旧的异步写入覆盖新数据 */
export function backupKvToCache(key: string, value: string): void {
  if (!hasCaches()) return
  const url = entryUrl(key)
  writeChain = writeChain
    .catch(() => {})
    .then(async () => {
      try {
        const cache = await caches.open(CACHE_NAME)
        await cache.put(url, new Response(value))
      } catch {
        /* 忽略缓存写入失败 */
      }
    })
}

export async function readKvFromCache(key: string): Promise<string | null> {
  if (!hasCaches()) return null
  try {
    const cache = await caches.open(CACHE_NAME)
    const hit = await cache.match(entryUrl(key))
    if (!hit) return null
    return await hit.text()
  } catch {
    return null
  }
}

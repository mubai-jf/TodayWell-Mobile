const CACHE_NAME = 'todaywell-kv-v1'
const KEY_PREFIX = '/__tw_kv__/'

function hasCaches(): boolean {
  return typeof caches !== 'undefined' && typeof caches.open === 'function'
}

export function backupKvToCache(key: string, value: string): void {
  if (!hasCaches()) return
  try {
    void caches
      .open(CACHE_NAME)
      .then((cache) => cache.put(`${KEY_PREFIX}${encodeURIComponent(key)}`, new Response(value)))
      .catch(() => {})
  } catch {
    /* 忽略 */
  }
}

export async function readKvFromCache(key: string): Promise<string | null> {
  if (!hasCaches()) return null
  try {
    const cache = await caches.open(CACHE_NAME)
    const hit = await cache.match(`${KEY_PREFIX}${encodeURIComponent(key)}`)
    if (!hit) return null
    return await hit.text()
  } catch {
    return null
  }
}

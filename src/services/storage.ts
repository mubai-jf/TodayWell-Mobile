import { backupKvToCache } from '../lib/cacheBackup'

export interface KvStore {
  get(key: string): string | null
  set(key: string, value: string): void
}

const memory = new Map<string, string>()

export function createMemoryStore(): KvStore {
  const map = new Map<string, string>()
  return {
    get: (key) => (map.has(key) ? (map.get(key) as string) : null),
    set: (key, value) => {
      map.set(key, value)
    },
  }
}

function uniStore(): KvStore {
  const api = (globalThis as { uni?: Record<string, unknown> }).uni
  return {
    get(key) {
      try {
        const raw = (api?.getStorageSync as (k: string) => unknown)(key)
        return typeof raw === 'string' && raw.length > 0 ? raw : null
      } catch {
        return null
      }
    },
    set(key, value) {
      try {
        ;(api?.setStorageSync as (k: string, v: string) => void)(key, value)
      } catch {
        /* 存储失败不影响本次运行 */
      }
      backupKvToCache(key, value)
    },
  }
}

function webStore(): KvStore {
  return {
    get(key) {
      try {
        return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null
      } catch {
        return null
      }
    },
    set(key, value) {
      try {
        if (typeof localStorage !== 'undefined') localStorage.setItem(key, value)
      } catch {
        /* 忽略 */
      }
      backupKvToCache(key, value)
    },
  }
}

const fallback: KvStore = {
  get: (key) => {
    const raw = memory.get(key) ?? null
    return raw
  },
  set: (key, value) => {
    memory.set(key, value)
  },
}

export const defaultStore: KvStore =
  typeof (globalThis as { uni?: unknown }).uni !== 'undefined'
    ? uniStore()
    : typeof localStorage !== 'undefined'
      ? webStore()
      : fallback

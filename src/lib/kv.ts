const memory = new Map<string, string>()

function uniStorage(): { get(k: string): unknown; set(k: string, v: string): void } | null {
  const u = (globalThis as { uni?: { getStorageSync?: (k: string) => unknown; setStorageSync?: (k: string, v: string) => void } }).uni
  if (u && typeof u.getStorageSync === 'function' && typeof u.setStorageSync === 'function') {
    return {
      get: (k) => u.getStorageSync!(k),
      set: (k, v) => u.setStorageSync!(k, v),
    }
  }
  return null
}

export function kvGet(key: string): string | null {
  const us = uniStorage()
  if (us) {
    try {
      const v = us.get(key)
      if (typeof v === 'string' && v.length > 0) return v
      if (v !== '' && v !== undefined && v !== null) return String(v)
      return null
    } catch {
      /* 回退到 localStorage */
    }
  }
  try {
    if (typeof localStorage !== 'undefined') return localStorage.getItem(key)
  } catch {
    /* 忽略 */
  }
  return memory.get(key) ?? null
}

export function kvSet(key: string, value: string): void {
  const us = uniStorage()
  if (us) {
    try {
      us.set(key, value)
      return
    } catch {
      /* 回退到 localStorage */
    }
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value)
      return
    }
  } catch {
    /* 忽略 */
  }
  memory.set(key, value)
}

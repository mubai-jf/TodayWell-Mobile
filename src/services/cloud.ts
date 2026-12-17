import { ref } from 'vue'
import {
  repo,
  getDbKey,
  type AccountViewState,
  type SyncResponse,
} from './repo'
import { defaultStore } from './storage'
import { readKvFromCache } from '../lib/cacheBackup'

export const DEFAULT_SERVER_URL = 'https://demo.tanovo.com/etproxy/yudao'
export const DEFAULT_TENANT_ID = '1'

const AUTH_REGISTER_PATH = '/app-api/todaywell/auth/register'
const AUTH_LOGIN_PATH = '/app-api/todaywell/auth/login'
const AUTH_LOGOUT_PATH = '/app-api/todaywell/auth/logout'
const AUTH_CHANGE_PASSWORD_PATH = '/app-api/todaywell/auth/change-password'
const SYNC_PATH = '/app-api/todaywell/sync'
const REQUEST_TIMEOUT_MS = 10_000
const PERIODIC_INTERVAL_MS = 300_000
const DEBOUNCE_MS = 3_000

export interface CloudSyncView {
  syncing: boolean
  lastSyncAt: number | null
  lastError: string
  conflicts: number
  enabled: boolean
}

export const accountState = ref<AccountViewState>({
  logged_in: false,
  phone: null,
  sync_enabled: false,
})

export const syncView = ref<CloudSyncView>({
  syncing: false,
  lastSyncAt: null,
  lastError: '',
  conflicts: 0,
  enabled: false,
})

export const savedPassword = ref('')

/** 服务端有变化时递增，页面监听后刷新界面 */
export const remoteVersion = ref(0)

let syncRunning = false
let rescheduleAfterSync = false
let debounceTimer: ReturnType<typeof setTimeout> | undefined
let periodicTimer: ReturnType<typeof setInterval> | undefined
let visibilityHandler: (() => void) | null = null
let listenerBound = false
let bootPromise: Promise<void> | null = null

export function getServerUrl(): string {
  const configured = repo.getServerUrl()
  return (configured || DEFAULT_SERVER_URL).replace(/\/+$/, '')
}

export function getTenantId(): string {
  return repo.getTenantId() || DEFAULT_TENANT_ID
}

const AUTH_COOKIE = 'tw_auth_v1'
const AUTH_COOKIE_MAX_AGE = 315360000

interface AuthCookiePayload {
  phone: string
  token: string
  password: string
}

function readAuthCookie(): AuthCookiePayload | null {
  if (typeof document === 'undefined') return null
  try {
    const parts = document.cookie ? document.cookie.split('; ') : []
    const hit = parts.find((p) => p.startsWith(`${AUTH_COOKIE}=`))
    if (!hit) return null
    const parsed = JSON.parse(decodeURIComponent(hit.slice(AUTH_COOKIE.length + 1))) as Partial<AuthCookiePayload>
    if (
      parsed &&
      typeof parsed.phone === 'string' &&
      typeof parsed.token === 'string' &&
      typeof parsed.password === 'string' &&
      parsed.phone.length > 0 &&
      parsed.token.length > 0
    ) {
      return { phone: parsed.phone, token: parsed.token, password: parsed.password }
    }
  } catch {
    /* 忽略损坏 Cookie */
  }
  return null
}

function writeAuthCookie(phone: string, token: string, password: string): void {
  if (typeof document === 'undefined') return
  try {
    const value = encodeURIComponent(JSON.stringify({ phone, token, password }))
    const secure = typeof location !== 'undefined' && location.protocol === 'https:' ? '; Secure' : ''
    document.cookie = `${AUTH_COOKIE}=${value}; Max-Age=${AUTH_COOKIE_MAX_AGE}; Path=/; SameSite=Lax${secure}`
  } catch {
    /* 忽略 Cookie 写入失败 */
  }
}

function clearAuthCookie(): void {
  if (typeof document === 'undefined') return
  try {
    document.cookie = `${AUTH_COOKIE}=; Max-Age=0; Path=/; SameSite=Lax`
  } catch {
    /* 忽略 */
  }
}

const AUTH_URL_PARAM = 'tw_auth'

function readAuthFromUrl(): { phone: string; token: string } | null {
  if (typeof location === 'undefined' || typeof URLSearchParams === 'undefined') return null
  try {
    const raw = new URLSearchParams(location.search).get(AUTH_URL_PARAM)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { phone?: unknown; token?: unknown }
    if (
      parsed &&
      typeof parsed.phone === 'string' &&
      typeof parsed.token === 'string' &&
      parsed.phone.length > 0 &&
      parsed.token.length > 0
    ) {
      return { phone: parsed.phone, token: parsed.token }
    }
  } catch {
    /* 忽略损坏参数 */
  }
  return null
}

function syncAuthToUrl(phone: string | null, token: string | null): void {
  if (
    typeof location === 'undefined' ||
    typeof history === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URLSearchParams === 'undefined' ||
    typeof history.replaceState !== 'function'
  ) {
    return
  }
  try {
    const url = new URL(location.href)
    if (phone && token) {
      url.searchParams.set(AUTH_URL_PARAM, JSON.stringify({ phone, token }))
    } else {
      url.searchParams.delete(AUTH_URL_PARAM)
    }
    history.replaceState(history.state, '', url.toString())
  } catch {
    /* 忽略地址栏更新失败 */
  }
}

export function refreshCloudState(): void {
  accountState.value = repo.getAccountState()
  savedPassword.value = repo.savedPassword()
  const s = repo.getRepoSyncState()
  syncView.value = {
    syncing: syncRunning,
    lastSyncAt: s.last_sync_at,
    lastError: s.last_error,
    conflicts: s.conflicts,
    enabled: s.enabled,
  }
}

export function isEligibleForSync(): boolean {
  const acc = repo.getAccountState()
  return acc.logged_in && acc.sync_enabled && repo.getAuthToken() !== null
}

export function isCloudEligible(): boolean {
  return isEligibleForSync()
}

interface Envelope {
  code?: number
  msg?: string
  data?: unknown
}

async function postJson(
  path: string,
  token: string | null,
  body: unknown,
): Promise<unknown> {
  const url = `${getServerUrl()}${path}`
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : undefined
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'tenant-id': getTenantId(),
  }
  if (token) headers.Authorization = `Bearer ${token}`
  let resp: Response
  try {
    resp = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller?.signal,
    })
  } catch (e) {
    throw new Error(`无法连接服务器：${e instanceof Error ? e.message : String(e)}`)
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
  const text = await resp.text()
  let envelope: Envelope
  try {
    envelope = JSON.parse(text) as Envelope
  } catch {
    throw new Error(`服务器响应不是合法 JSON：${text.slice(0, 80) || '（空响应）'}`)
  }
  const code = typeof envelope.code === 'number' ? envelope.code : -1
  if (code === 0) return envelope.data
  if (code === 401) throw new Error('UNAUTHORIZED')
  const msg = (envelope.msg ?? '').trim()
  throw new Error(msg || `请求失败（code=${code}）`)
}

export function translateCloudError(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err)
  if (text.includes('PHONE_EXISTS') || text.includes('手机号已被注册')) {
    return '该手机号已注册，请直接登录'
  }
  if (text.includes('INVALID_CREDENTIALS') || text.includes('手机号或密码不正确')) {
    return '手机号或密码不正确'
  }
  if (text.includes('INVALID_PHONE') || text.includes('手机号格式不正确')) {
    return '手机号格式不正确'
  }
  if (text.includes('INVALID_PASSWORD') || text.includes('6~32 位')) {
    return '密码需为 6~32 位且不能包含空格'
  }
  if (text.includes('NOT_LOGGED_IN')) return '请先登录'
  if (text.includes('UNAUTHORIZED') || text.includes('账号未登录')) {
    return '登录已过期，请重新登录'
  }
  return text
}

export function isValidPhone(phone: string): boolean {
  return /^1[3-9]\d{9}$/.test(phone)
}

export function isValidPassword(password: string): boolean {
  const len = [...password].length
  return len >= 6 && len <= 32 && !/\s/.test(password)
}

async function authRequest(path: string, phone: string, password: string): Promise<AccountViewState> {
  const p = phone.trim()
  if (!isValidPhone(p)) throw new Error('INVALID_PHONE')
  if (!isValidPassword(password)) throw new Error('INVALID_PASSWORD')
  const data = (await postJson(path, null, { mobile: p, password })) as {
    accessToken?: string
  } | null
  const token = data?.accessToken ?? ''
  if (!token) throw new Error('服务器未返回登录令牌')
  repo.storeSession(p, token, password)
  repo.setSyncEnabled(true)
  writeAuthCookie(p, token, password)
  syncAuthToUrl(p, token)
  refreshCloudState()
  void syncNow()
  return accountState.value
}

export async function registerWithPhone(phone: string, password: string): Promise<AccountViewState> {
  return authRequest(AUTH_REGISTER_PATH, phone, password)
}

export async function loginWithPhone(phone: string, password: string): Promise<AccountViewState> {
  return authRequest(AUTH_LOGIN_PATH, phone, password)
}

export async function logoutCloud(): Promise<void> {
  const token = repo.getAuthToken()
  if (token) {
    try {
      await postJson(AUTH_LOGOUT_PATH, token, {})
    } catch {
      /* 退出尽力而为，不影响本地清理 */
    }
  }
  repo.clearSession()
  clearAuthCookie()
  syncAuthToUrl(null, null)
  if (debounceTimer !== undefined) clearTimeout(debounceTimer)
  refreshCloudState()
}

export async function changePasswordCloud(password: string): Promise<void> {
  if (!isValidPassword(password)) throw new Error('INVALID_PASSWORD')
  const token = repo.getAuthToken()
  if (!token) throw new Error('NOT_LOGGED_IN')
  await postJson(AUTH_CHANGE_PASSWORD_PATH, token, { password })
  repo.setSavedPassword(password)
  const phone = repo.getAccountState().phone
  if (phone) writeAuthCookie(phone, token, password)
  refreshCloudState()
}

export async function setServerUrl(url: string): Promise<void> {
  const trimmed = url.trim()
  repo.setServerUrl(trimmed === DEFAULT_SERVER_URL ? '' : trimmed)
  refreshCloudState()
}

export function setSyncEnabledCloud(enabled: boolean): AccountViewState {
  const state = repo.setSyncEnabled(enabled)
  refreshCloudState()
  if (enabled) void syncNow()
  return state
}

function normalizeSyncResponse(data: unknown): SyncResponse {
  const d = (data ?? {}) as Partial<SyncResponse>
  return {
    cursor: typeof d.cursor === 'number' ? d.cursor : 0,
    entries: Array.isArray(d.entries) ? d.entries : [],
    profile: d.profile ?? null,
    accepted: Array.isArray(d.accepted) ? d.accepted : [],
    conflicts: Array.isArray(d.conflicts) ? d.conflicts : [],
    profile_conflict: d.profile_conflict ?? null,
  }
}

export async function syncNow(): Promise<CloudSyncView> {
  if (syncRunning) return syncView.value
  const acc = repo.getAccountState()
  const token = repo.getAuthToken()
  if (!acc.logged_in || !acc.sync_enabled || !token) {
    refreshCloudState()
    return syncView.value
  }
  syncRunning = true
  refreshCloudState()
  try {
    const { request, snapshot } = repo.prepareSyncRequest()
    const data = await postJson(SYNC_PATH, token, request)
    const resp = normalizeSyncResponse(data)
    const result = repo.applySyncResponse(resp, snapshot, Date.now())
    if (result.remoteChanged) remoteVersion.value++
  } catch (e) {
    const msg = translateCloudError(e)
    repo.recordSyncError(msg)
    if (msg === '登录已过期，请重新登录') {
      repo.clearSession()
      clearAuthCookie()
      syncAuthToUrl(null, null)
    }
  } finally {
    syncRunning = false
    refreshCloudState()
    if (rescheduleAfterSync) {
      rescheduleAfterSync = false
      if (debounceTimer !== undefined) clearTimeout(debounceTimer)
      debounceTimer = setTimeout(() => {
        debounceTimer = undefined
        void syncNow()
      }, 500)
    }
  }
  return syncView.value
}

function scheduleSyncAfterLocalChange(): void {
  if (!isEligibleForSync()) return
  if (syncRunning) {
    rescheduleAfterSync = true
    return
  }
  if (debounceTimer !== undefined) clearTimeout(debounceTimer)
  debounceTimer = setTimeout(() => {
    debounceTimer = undefined
    void syncNow()
  }, DEBOUNCE_MS)
}

async function restoreFromCacheIfNeeded(): Promise<boolean> {
  if (repo.hasAnyData()) return false
  const cached = await readKvFromCache(getDbKey())
  if (!cached) return false
  try {
    const parsed = JSON.parse(cached) as { entries?: unknown; settings?: unknown }
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.entries)) return false
  } catch {
    return false
  }
  defaultStore.set(getDbKey(), cached)
  repo.reloadFromStorage()
  return true
}

async function bootCloud(): Promise<void> {
  const restored = await restoreFromCacheIfNeeded()
  if (restored) remoteVersion.value++
  let acc = repo.getAccountState()
  if (!acc.logged_in) {
    const saved = readAuthCookie()
    if (saved) {
      try {
        repo.storeSession(saved.phone, saved.token, saved.password)
        repo.setSyncEnabled(true)
        syncAuthToUrl(saved.phone, saved.token)
        acc = repo.getAccountState()
      } catch {
        /* Cookie 恢复失败时继续尝试 URL 参数 */
      }
    }
  }
  if (!acc.logged_in) {
    const fromUrl = readAuthFromUrl()
    if (fromUrl) {
      try {
        repo.storeSession(fromUrl.phone, fromUrl.token, '')
        repo.setSyncEnabled(true)
        writeAuthCookie(fromUrl.phone, fromUrl.token, '')
        acc = repo.getAccountState()
      } catch {
        /* URL 恢复失败时保持未登录 */
      }
    }
  } else {
    const token = repo.getAuthToken()
    if (token && acc.phone) {
      writeAuthCookie(acc.phone, token, repo.savedPassword())
      syncAuthToUrl(acc.phone, token)
    }
  }
  refreshCloudState()
  if (isEligibleForSync()) void syncNow()
}

export function initCloud(): void {
  if (!listenerBound) {
    listenerBound = true
    repo.onChange(() => scheduleSyncAfterLocalChange())
  }
  if (!bootPromise) bootPromise = bootCloud()
}

export function startAutoSync(): void {
  initCloud()
  if (periodicTimer !== undefined) clearInterval(periodicTimer)
  periodicTimer = setInterval(() => {
    void syncNow()
  }, PERIODIC_INTERVAL_MS)
  if (typeof document !== 'undefined' && !visibilityHandler) {
    visibilityHandler = () => {
      if (document.visibilityState === 'visible') {
        refreshCloudState()
        if (isEligibleForSync() && !syncRunning) void syncNow()
      }
    }
    document.addEventListener('visibilitychange', visibilityHandler)
  }
  if (isEligibleForSync()) void syncNow()
}

export function stopAutoSync(): void {
  if (periodicTimer !== undefined) {
    clearInterval(periodicTimer)
    periodicTimer = undefined
  }
  if (debounceTimer !== undefined) {
    clearTimeout(debounceTimer)
    debounceTimer = undefined
  }
  if (typeof document !== 'undefined' && visibilityHandler) {
    document.removeEventListener('visibilitychange', visibilityHandler)
    visibilityHandler = null
  }
}

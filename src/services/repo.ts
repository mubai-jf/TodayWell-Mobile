import type {
  BackupFile,
  BackupProfile,
  Entry,
  EntryInput,
  EntryPatch,
  ImportResult,
  ProfileState,
  Title,
} from '../types'
import { todayStr } from '../lib/date'
import {
  XP_DAILY_RECORD,
  XP_TODO_DONE,
  WEEKLY_TODO_XP_LIMIT,
  computeProfileState,
  isTitleLocked,
  levelForXp,
  selectableTitleOrDefault,
  titlesUnlockedAtLevel,
  weekRange,
} from '../lib/profile'
import { defaultStore, type KvStore } from './storage'

export const CATCH_UP_WINDOW_MS = 24 * 60 * 60 * 1000
const DB_KEY = 'tw-mobile-db-v1'

export function getDbKey(): string {
  return DB_KEY
}

export interface DbSettings {
  xp?: number
  selected_title?: string | null
  last_record_bonus_date?: string | null
  server_url?: string
  tenant_id?: string
  auth_token?: string
  auth_phone?: string
  logged_in_phone?: string
  saved_password?: string
  sync_enabled?: boolean
  sync_cursor?: number
  profile_base_rev?: number
  profile_dirty?: boolean
  last_sync_at?: number
  last_sync_error?: string
  last_sync_phone?: string
}

export interface ConflictRecord {
  id: string
  kind: 'entry' | 'profile'
  local_json: string
  server_json: string
  created_at: number
}

export interface DbData {
  entries: Entry[]
  settings: DbSettings
  conflicts: ConflictRecord[]
}

export interface SyncEntryPayload {
  id: string
  kind: Entry['kind']
  date: string
  time: string | null
  title: string
  content: string
  reminder_at: number | null
  reminder_fired: number
  done_at: number | null
  xp_awarded_at: number | null
  deleted_at: number | null
  created_at: number
  updated_at: number
  base_rev: number | null
}

export interface SyncProfilePayload {
  xp: number
  selected_title: string | null
  last_record_bonus_date: string | null
  base_rev: number
}

export interface SyncRequest {
  cursor: number
  entries: SyncEntryPayload[]
  profile: SyncProfilePayload | null
}

export interface RemoteEntry {
  id: string
  kind: Entry['kind']
  date: string
  time?: string | null
  title?: string
  content?: string
  reminder_at?: number | null
  reminder_fired?: number
  done_at?: number | null
  xp_awarded_at?: number | null
  deleted_at?: number | null
  created_at?: number
  updated_at?: number
  server_rev: number
}

export interface RemoteProfile {
  xp?: number
  selected_title?: string | null
  last_record_bonus_date?: string | null
  server_rev: number
}

export interface AcceptedRev {
  id: string
  server_rev: number
}

export interface EntryConflict {
  local_id: string
  server_entry: RemoteEntry
}

export interface SyncResponse {
  cursor: number
  entries: RemoteEntry[]
  profile: RemoteProfile | null
  accepted: AcceptedRev[]
  conflicts: EntryConflict[]
  profile_conflict: RemoteProfile | null
}

export interface ProfileValues {
  xp: number
  selected_title: string | null
  last_record_bonus_date: string | null
}

export interface PushedSnapshot {
  entries: Array<{ id: string; updated_at: number }>
  profile: SyncProfilePayload | null
  profileValues: ProfileValues
}

export interface AccountViewState {
  logged_in: boolean
  phone: string | null
  sync_enabled: boolean
}

export interface RepoSyncState {
  enabled: boolean
  last_sync_at: number | null
  last_error: string
  conflicts: number
  server_url: string
  tenant_id: string
}

export interface ProfileOutcome {
  profile: ProfileState
  leveledUp: boolean
  newTitles: Title[]
}

export interface CreateResult extends ProfileOutcome {
  entry: Entry
}

export interface SetDoneResult extends ProfileOutcome {
  entry: Entry
  xpAwarded: boolean
  quotaExceeded: boolean
}

export interface RepoOptions {
  now?: () => number
  newId?: () => string
}

export function isValidDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false
  const [y, m, d] = date.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d
}

export function isValidTime(time: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(time)
}

function charCount(s: string): number {
  return [...s].length
}

function validateEntry(
  kind: Entry['kind'],
  date: string,
  time: string | null,
  title: string,
  content: string,
): void {
  if (kind !== 'todo' && kind !== 'note') throw new Error('INVALID_KIND')
  if (!isValidDate(date)) throw new Error('INVALID_DATE')
  if (time !== null && !isValidTime(time)) throw new Error('INVALID_TIME')
  if (kind === 'todo' && title.trim().length === 0) throw new Error('TITLE_REQUIRED')
  if (kind === 'todo' && charCount(title) > 200) throw new Error('TITLE_TOO_LONG')
  if (kind === 'note' && content.trim().length === 0) throw new Error('CONTENT_REQUIRED')
  if (kind === 'note' && charCount(content) > 2000) throw new Error('CONTENT_TOO_LONG')
}

function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function sortByDate<T extends Entry>(list: Entry[]): Entry[] {
  return [...list].sort(
    (a, b) =>
      cmpStr(a.date, b.date) ||
      cmpStr(a.time ?? '', b.time ?? '') ||
      a.created_at - b.created_at,
  )
}

function sortByDateKind(list: Entry[]): Entry[] {
  return [...list].sort(
    (a, b) =>
      cmpStr(a.date, b.date) ||
      cmpStr(a.kind, b.kind) ||
      cmpStr(a.time ?? '', b.time ?? '') ||
      a.created_at - b.created_at,
  )
}

function defaultNewId(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto
  if (c && typeof c.randomUUID === 'function') return c.randomUUID()
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = Math.floor(Math.random() * 16)
    const v = ch === 'x' ? r : (r & 0x3) | 0x8
    return v.toString(16)
  })
}

function canonicalEntry(e: Entry): Entry {
  return {
    id: e.id,
    kind: e.kind,
    date: e.date,
    time: e.time,
    title: e.title,
    content: e.content,
    reminder_at: e.reminder_at,
    reminder_fired: e.reminder_fired,
    done_at: e.done_at,
    xp_awarded_at: e.xp_awarded_at,
    deleted_at: e.deleted_at,
    created_at: e.created_at,
    updated_at: e.updated_at,
  }
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function isNumOrNull(v: unknown): v is number | null {
  return v === null || typeof v === 'number'
}

function validBackupEntry(raw: unknown): Entry | null {
  if (!isObject(raw)) return null
  const e = raw
  if (typeof e.id !== 'string' || e.id.trim().length === 0) return null
  if (e.kind !== 'todo' && e.kind !== 'note') return null
  if (typeof e.date !== 'string' || !isValidDate(e.date)) return null
  if (!(e.time === null || typeof e.time === 'string')) return null
  if (typeof e.title !== 'string' || typeof e.content !== 'string') return null
  if (!isNumOrNull(e.reminder_at)) return null
  if (typeof e.reminder_fired !== 'number') return null
  if (!isNumOrNull(e.done_at)) return null
  if (!isNumOrNull(e.xp_awarded_at)) return null
  if (!isNumOrNull(e.deleted_at)) return null
  if (typeof e.created_at !== 'number' || typeof e.updated_at !== 'number') return null
  if (e.kind === 'todo' && e.title.trim().length === 0) return null
  if (e.kind === 'note' && e.content.trim().length === 0) return null
  return {
    id: e.id,
    kind: e.kind,
    date: e.date,
    time: e.time as string | null,
    title: e.title,
    content: e.content,
    reminder_at: e.reminder_at as number | null,
    reminder_fired: e.reminder_fired,
    done_at: e.done_at as number | null,
    xp_awarded_at: e.xp_awarded_at as number | null,
    deleted_at: e.deleted_at as number | null,
    created_at: e.created_at,
    updated_at: e.updated_at,
  }
}

function validBackupProfile(raw: unknown): BackupProfile | null {
  if (!isObject(raw)) return null
  if (typeof raw.xp !== 'number') return null
  const selected = raw.selected_title
  if (!(selected === undefined || selected === null || typeof selected === 'string')) return null
  const last = raw.last_record_bonus_date
  if (!(last === undefined || last === null || typeof last === 'string')) return null
  const p: BackupProfile = {
    xp: raw.xp,
    selected_title: (selected ?? null) as string | null,
  }
  if (last !== undefined) p.last_record_bonus_date = last as string | null
  return p
}

export function validateBackup(raw: unknown): BackupFile {
  if (!isObject(raw)) throw new Error('INVALID_BACKUP')
  if (raw.schemaVersion !== 1) throw new Error('INVALID_BACKUP')
  if (typeof raw.exportedAt !== 'number' || !Array.isArray(raw.entries)) {
    throw new Error('INVALID_BACKUP')
  }
  const entries: Entry[] = []
  for (const item of raw.entries) {
    const e = validBackupEntry(item)
    if (!e) throw new Error('INVALID_BACKUP')
    entries.push(e)
  }
  const file: BackupFile = {
    schemaVersion: 1,
    exportedAt: raw.exportedAt,
    entries,
  }
  if (raw.profile !== undefined) {
    const p = validBackupProfile(raw.profile)
    if (!p) throw new Error('INVALID_BACKUP')
    file.profile = p
  }
  return file
}

export class TodayWellRepo {
  private data: DbData = { entries: [], settings: {}, conflicts: [] }
  private store: KvStore
  private clock: () => number
  private genId: () => string
  private listeners: Array<() => void> = []

  constructor(store: KvStore = defaultStore, options: RepoOptions = {}) {
    this.store = store
    this.clock = options.now ?? (() => Date.now())
    this.genId = options.newId ?? defaultNewId
    this.load()
  }

  onChange(listener: () => void): void {
    this.listeners.push(listener)
  }

  private notifyLocalChange(): void {
    for (const fn of this.listeners) {
      try {
        fn()
      } catch {
        /* 监听器异常不影响本地操作 */
      }
    }
  }

  private load(): void {
    const raw = this.store.get(DB_KEY)
    if (!raw) return
    try {
      const parsed = JSON.parse(raw) as Partial<DbData>
      const entries = Array.isArray(parsed.entries) ? (parsed.entries as Entry[]) : []
      const settings = isObject(parsed.settings) ? (parsed.settings as DbSettings) : {}
      const conflicts = Array.isArray(parsed.conflicts)
        ? (parsed.conflicts as ConflictRecord[])
        : []
      for (const e of entries) {
        if (typeof e.dirty !== 'number') e.dirty = 1
        if (e.base_rev === undefined) e.base_rev = null
      }
      this.data = { entries, settings, conflicts }
    } catch {
      this.data = { entries: [], settings: {}, conflicts: [] }
    }
  }

  private persist(): void {
    this.store.set(DB_KEY, JSON.stringify(this.data))
  }

  /** 从存储重新加载（用于启动时从缓存恢复后刷新内存数据） */
  reloadFromStorage(): void {
    this.load()
    this.notifyLocalChange()
  }

  hasAnyData(): boolean {
    return (
      this.data.entries.length > 0 ||
      Object.keys(this.data.settings).length > 0 ||
      this.data.conflicts.length > 0
    )
  }

  private findActive(id: string): Entry | undefined {
    return this.data.entries.find((e) => e.id === id && e.deleted_at === null)
  }

  private findAny(id: string): Entry | undefined {
    return this.data.entries.find((e) => e.id === id)
  }

  private weeklyDoneCount(nowMs: number): number {
    const [from, to] = weekRange(nowMs)
    return this.data.entries.filter(
      (e) =>
        e.kind === 'todo' &&
        e.xp_awarded_at !== null &&
        e.xp_awarded_at >= from &&
        e.xp_awarded_at < to,
    ).length
  }

  private getProfileAt(nowMs: number): ProfileState {
    const xp = this.data.settings.xp ?? 0
    return computeProfileState(xp, this.data.settings.selected_title, this.weeklyDoneCount(nowMs))
  }

  private levelOutcome(state: ProfileState, leveledUp: boolean): ProfileOutcome {
    return {
      profile: state,
      leveledUp,
      newTitles: leveledUp ? titlesUnlockedAtLevel(state.level) : [],
    }
  }

  getProfile(nowMs: number = this.clock()): ProfileState {
    return this.getProfileAt(nowMs)
  }

  // ---- entries ----

  listMonth(year: number, month: number): Entry[] {
    if (!Number.isInteger(month) || month < 1 || month > 12) throw new Error('INVALID_MONTH')
    const start = `${year}-${String(month).padStart(2, '0')}-01`
    const next = month === 12 ? [year + 1, 1] : [year, month + 1]
    const end = `${next[0]}-${String(next[1]).padStart(2, '0')}-01`
    return sortByDate(
      this.data.entries.filter(
        (e) => e.deleted_at === null && e.date >= start && e.date < end,
      ),
    )
  }

  listByDate(date: string): Entry[] {
    if (!isValidDate(date)) throw new Error('INVALID_DATE')
    return sortByDateKind(
      this.data.entries.filter((e) => e.deleted_at === null && e.date === date),
    )
  }

  listAllActive(): Entry[] {
    return sortByDateKind(this.data.entries.filter((e) => e.deleted_at === null))
  }

  listOverdue(today: string, nowTime: string): Entry[] {
    if (!isValidDate(today)) throw new Error('INVALID_DATE')
    if (!isValidTime(nowTime)) throw new Error('INVALID_TIME')
    return sortByDate(
      this.data.entries.filter(
        (e) =>
          e.deleted_at === null &&
          e.kind === 'todo' &&
          e.done_at === null &&
          (e.date < today || (e.date === today && e.time !== null && e.time <= nowTime)),
      ),
    )
  }

  create(input: EntryInput, nowMs: number = this.clock()): CreateResult {
    const kind = input.kind
    const date = input.date
    const time = kind === 'note' ? null : (input.time ?? null)
    const title = kind === 'note' ? '' : (input.title ?? '')
    const content = kind === 'todo' ? '' : (input.content ?? '')
    validateEntry(kind, date, time, title, content)
    const entry: Entry = {
      id: this.genId(),
      kind,
      date,
      time,
      title,
      content,
      reminder_at: input.reminder_at ?? null,
      reminder_fired: 0,
      done_at: null,
      xp_awarded_at: null,
      deleted_at: null,
      created_at: nowMs,
      updated_at: nowMs,
      base_rev: null,
      dirty: 1,
    }
    this.data.entries.push(entry)
    const outcome = this.onRecordCreated(nowMs, todayStr(new Date(nowMs)))
    this.persist()
    this.notifyLocalChange()
    return { entry, ...outcome }
  }

  update(id: string, patch: EntryPatch, nowMs: number = this.clock()): Entry {
    const current = this.findActive(id)
    if (!current) throw new Error('ENTRY_NOT_FOUND')
    const kind = current.kind
    const date = patch.date ?? current.date
    let time = 'time' in patch ? (patch.time ?? null) : current.time
    if (kind === 'note') time = null
    let title = patch.title ?? current.title
    let content = patch.content ?? current.content
    if (kind === 'note') title = ''
    if (kind === 'todo') content = ''
    validateEntry(kind, date, time, title, content)
    const reminderGiven = 'reminder_at' in patch
    const reminderAt = reminderGiven ? (patch.reminder_at ?? null) : current.reminder_at
    const reminderFired = reminderGiven ? 0 : current.reminder_fired
    const doneAt = 'done_at' in patch ? (patch.done_at ?? null) : current.done_at
    current.date = date
    current.time = time
    current.title = title
    current.content = content
    current.reminder_at = reminderAt
    current.reminder_fired = reminderFired
    current.done_at = doneAt
    current.updated_at = nowMs
    current.dirty = 1
    this.persist()
    this.notifyLocalChange()
    return { ...current }
  }

  remove(id: string, nowMs: number = this.clock()): void {
    const current = this.findActive(id)
    if (!current) throw new Error('ENTRY_NOT_FOUND')
    current.deleted_at = nowMs
    current.updated_at = nowMs
    current.dirty = 1
    this.persist()
    this.notifyLocalChange()
  }

  setDone(id: string, done: boolean, nowMs: number = this.clock()): SetDoneResult {
    const current = this.findActive(id)
    if (!current) throw new Error('ENTRY_NOT_FOUND')
    if (current.kind !== 'todo') throw new Error('NOT_A_TODO')
    current.done_at = done ? nowMs : null
    current.updated_at = nowMs
    current.dirty = 1
    let leveledUp = false
    let xpAwarded = false
    let quotaExceeded = false
    if (done) {
      const xpBefore = this.data.settings.xp ?? 0
      if (this.weeklyDoneCount(nowMs) >= WEEKLY_TODO_XP_LIMIT) {
        quotaExceeded = true
      } else if (current.xp_awarded_at === null) {
        current.xp_awarded_at = nowMs
        this.data.settings.xp = xpBefore + XP_TODO_DONE
        this.data.settings.profile_dirty = true
        xpAwarded = true
        leveledUp = levelForXp(this.data.settings.xp) > levelForXp(xpBefore)
      }
    }
    const state = this.getProfileAt(nowMs)
    this.persist()
    this.notifyLocalChange()
    return {
      entry: { ...current },
      xpAwarded,
      quotaExceeded,
      ...this.levelOutcome(state, leveledUp),
    }
  }

  selectTitle(titleId: string, nowMs: number = this.clock()): ProfileState {
    const xp = this.data.settings.xp ?? 0
    if (isTitleLocked(titleId, xp)) throw new Error('TITLE_LOCKED')
    this.data.settings.selected_title = titleId
    this.data.settings.profile_dirty = true
    this.persist()
    this.notifyLocalChange()
    return this.getProfileAt(nowMs)
  }

  private onRecordCreated(nowMs: number, today: string): ProfileOutcome {
    const settings = this.data.settings
    if (settings.last_record_bonus_date === today) {
      return this.levelOutcome(this.getProfileAt(nowMs), false)
    }
    const xpBefore = settings.xp ?? 0
    settings.xp = xpBefore + XP_DAILY_RECORD
    settings.last_record_bonus_date = today
    settings.profile_dirty = true
    const state = this.getProfileAt(nowMs)
    const leveledUp = state.level > levelForXp(xpBefore)
    return this.levelOutcome(state, leveledUp)
  }

  // ---- reminders ----

  scanDueReminders(nowMs: number = this.clock()): Entry[] {
    const candidates = this.data.entries
      .filter(
        (e) =>
          e.deleted_at === null &&
          e.kind === 'todo' &&
          e.done_at === null &&
          e.reminder_at !== null &&
          e.reminder_fired === 0,
      )
      .sort((a, b) => (a.reminder_at ?? 0) - (b.reminder_at ?? 0))
    const due = candidates.filter(
      (e) =>
        e.reminder_at !== null &&
        e.reminder_at <= nowMs &&
        e.reminder_at >= nowMs - CATCH_UP_WINDOW_MS,
    )
    if (due.length === 0) return []
    for (const e of due) e.reminder_fired = 1
    this.persist()
    return due.map((e) => ({ ...e }))
  }

  // ---- backup ----

  exportBackup(nowMs: number = this.clock()): BackupFile {
    const settings = this.data.settings
    return {
      schemaVersion: 1,
      exportedAt: nowMs,
      entries: this.listAllActive().map(canonicalEntry),
      profile: {
        xp: settings.xp ?? 0,
        selected_title: settings.selected_title ?? null,
        last_record_bonus_date: settings.last_record_bonus_date ?? null,
      },
    }
  }

  importBackup(raw: unknown): ImportResult {
    const file = validateBackup(raw)
    const result: ImportResult = { created: 0, updated: 0, skipped: 0 }
    for (const incoming of file.entries) {
      const local = this.findAny(incoming.id)
      if (!local) {
        this.data.entries.push({ ...incoming, base_rev: null, dirty: 1 })
        result.created++
      } else if (
        (local.deleted_at !== null && incoming.deleted_at === null) ||
        incoming.updated_at > local.updated_at
      ) {
        Object.assign(local, incoming)
        local.base_rev = null
        local.dirty = 1
        result.updated++
      } else {
        result.skipped++
      }
    }
    if (file.profile) {
      const settings = this.data.settings
      settings.xp = file.profile.xp
      settings.selected_title = selectableTitleOrDefault(
        file.profile.selected_title,
        file.profile.xp,
      )
      if (typeof file.profile.last_record_bonus_date === 'string') {
        settings.last_record_bonus_date = file.profile.last_record_bonus_date
      }
      settings.profile_dirty = true
    }
    this.persist()
    this.notifyLocalChange()
    return result
  }

  // ---- account & sync ----

  getAccountState(): AccountViewState {
    const s = this.data.settings
    const phone = (s.logged_in_phone ?? '').trim()
    const token = (s.auth_token ?? '').trim()
    const loggedIn = phone.length > 0 && token.length > 0
    return {
      logged_in: loggedIn,
      phone: loggedIn ? phone : null,
      sync_enabled: loggedIn ? s.sync_enabled === true : false,
    }
  }

  getAuthToken(): string | null {
    const t = (this.data.settings.auth_token ?? '').trim()
    return t.length > 0 ? t : null
  }

  savedPassword(): string {
    return this.data.settings.saved_password ?? ''
  }

  setSavedPassword(password: string): void {
    this.data.settings.saved_password = password
    this.persist()
  }

  private resetSyncProgress(): void {
    for (const e of this.data.entries) {
      e.base_rev = null
      e.dirty = 1
    }
    this.data.conflicts = []
    const s = this.data.settings
    s.sync_cursor = 0
    s.profile_base_rev = 0
    s.profile_dirty = true
    s.last_sync_at = 0
    s.last_sync_error = ''
  }

  storeSession(phone: string, token: string, password: string): AccountViewState {
    const s = this.data.settings
    if ((s.last_sync_phone ?? '') !== phone) {
      this.resetSyncProgress()
      s.last_sync_phone = phone
    }
    s.auth_token = token
    s.auth_phone = phone
    s.logged_in_phone = phone
    s.saved_password = password
    this.persist()
    return this.getAccountState()
  }

  clearSession(): AccountViewState {
    const s = this.data.settings
    s.auth_token = ''
    s.auth_phone = ''
    s.logged_in_phone = ''
    s.saved_password = ''
    s.sync_enabled = false
    this.persist()
    return this.getAccountState()
  }

  setSyncEnabled(enabled: boolean): AccountViewState {
    const state = this.getAccountState()
    if (enabled && !state.logged_in) throw new Error('NOT_LOGGED_IN')
    this.data.settings.sync_enabled = enabled
    this.persist()
    return this.getAccountState()
  }

  getServerUrl(): string {
    return (this.data.settings.server_url ?? '').trim()
  }

  setServerUrl(url: string): void {
    this.data.settings.server_url = url.trim()
    this.persist()
  }

  getTenantId(): string {
    return (this.data.settings.tenant_id ?? '').trim()
  }

  setTenantId(id: string): void {
    this.data.settings.tenant_id = id.trim()
    this.persist()
  }

  getRepoSyncState(): RepoSyncState {
    const s = this.data.settings
    const lastSyncAt = s.last_sync_at ?? 0
    return {
      enabled: this.getAccountState().sync_enabled,
      last_sync_at: lastSyncAt > 0 ? lastSyncAt : null,
      last_error: s.last_sync_error ?? '',
      conflicts: this.data.conflicts.length,
      server_url: this.getServerUrl(),
      tenant_id: this.getTenantId(),
    }
  }

  recordSyncError(message: string): void {
    this.data.settings.last_sync_error = message
    this.persist()
  }

  conflictCount(): number {
    return this.data.conflicts.length
  }

  private localProfileValues(): ProfileValues {
    const s = this.data.settings
    return {
      xp: s.xp ?? 0,
      selected_title: s.selected_title ?? null,
      last_record_bonus_date: s.last_record_bonus_date ?? null,
    }
  }

  prepareSyncRequest(): { request: SyncRequest; snapshot: PushedSnapshot } {
    const s = this.data.settings
    const entries: SyncEntryPayload[] = this.data.entries
      .filter((e) => e.dirty === 1)
      .sort((a, b) => a.updated_at - b.updated_at || cmpStr(a.id, b.id))
      .map((e) => ({
        id: e.id,
        kind: e.kind,
        date: e.date,
        time: e.time,
        title: e.title,
        content: e.content,
        reminder_at: e.reminder_at,
        reminder_fired: e.reminder_fired,
        done_at: e.done_at,
        xp_awarded_at: e.xp_awarded_at,
        deleted_at: e.deleted_at,
        created_at: e.created_at,
        updated_at: e.updated_at,
        base_rev: e.base_rev ?? null,
      }))
    const values = this.localProfileValues()
    const profileBaseRev = s.profile_base_rev ?? 0
    const profileDirty = s.profile_dirty === true
    const pristine =
      values.xp === 0 && values.selected_title === null && values.last_record_bonus_date === null
    const profile: SyncProfilePayload | null =
      profileDirty && !(pristine && profileBaseRev === 0)
        ? { ...values, base_rev: profileBaseRev }
        : null
    const snapshot: PushedSnapshot = {
      entries: entries.map((e) => ({ id: e.id, updated_at: e.updated_at })),
      profile,
      profileValues: values,
    }
    return {
      request: { cursor: s.sync_cursor ?? 0, entries, profile },
      snapshot,
    }
  }

  private saveConflict(kind: 'entry' | 'profile', localJson: string, serverJson: string, nowMs: number): void {
    this.data.conflicts.push({
      id: this.genId(),
      kind,
      local_json: localJson,
      server_json: serverJson,
      created_at: nowMs,
    })
  }

  private adoptRemoteEntry(r: RemoteEntry, opts: { adoptIfExists: boolean } = { adoptIfExists: true }): void {
    const fields = {
      kind: r.kind,
      date: r.date,
      time: r.time ?? null,
      title: r.title ?? '',
      content: r.content ?? '',
      reminder_at: r.reminder_at ?? null,
      reminder_fired: r.reminder_fired ?? 0,
      done_at: r.done_at ?? null,
      xp_awarded_at: r.xp_awarded_at ?? null,
      deleted_at: r.deleted_at ?? null,
      created_at: r.created_at ?? 0,
      updated_at: r.updated_at ?? 0,
      base_rev: r.server_rev,
      dirty: 0,
    }
    const local = this.findAny(r.id)
    if (local) {
      if (opts.adoptIfExists) Object.assign(local, fields)
    } else {
      this.data.entries.push({ id: r.id, ...fields })
    }
  }

  private adoptRemoteProfile(p: RemoteProfile): void {
    const s = this.data.settings
    s.xp = p.xp ?? 0
    s.selected_title =
      typeof p.selected_title === 'string' && p.selected_title.length > 0
        ? p.selected_title
        : null
    s.last_record_bonus_date =
      typeof p.last_record_bonus_date === 'string' && p.last_record_bonus_date.length > 0
        ? p.last_record_bonus_date
        : null
    s.profile_base_rev = p.server_rev
    s.profile_dirty = false
  }

  private static profilesEqual(a: ProfileValues, b: ProfileValues): boolean {
    return (
      a.xp === b.xp &&
      (a.selected_title ?? null) === (b.selected_title ?? null) &&
      (a.last_record_bonus_date ?? null) === (b.last_record_bonus_date ?? null)
    )
  }

  applySyncResponse(
    resp: SyncResponse,
    snapshot: PushedSnapshot,
    nowMs: number = this.clock(),
  ): { remoteChanged: boolean } {
    const settings = this.data.settings
    const accepted = resp.accepted ?? []
    const conflicts = resp.conflicts ?? []
    const remoteEntries = resp.entries ?? []

    for (const a of accepted) {
      const pushed = snapshot.entries.find((x) => x.id === a.id)
      const entry = this.findAny(a.id)
      if (!entry || !pushed) continue
      entry.base_rev = a.server_rev
      if (entry.updated_at === pushed.updated_at) entry.dirty = 0
    }

    const handled = new Set<string>(accepted.map((a) => a.id))

    for (const c of conflicts) {
      const localEntry = this.findAny(c.local_id)
      this.saveConflict('entry', JSON.stringify(localEntry ?? null), JSON.stringify(c.server_entry), nowMs)
      this.adoptRemoteEntry(c.server_entry)
      handled.add(c.local_id)
    }

    for (const r of remoteEntries) {
      if (handled.has(r.id)) continue
      const local = this.findAny(r.id)
      if (local && local.dirty === 1) {
        if (local.base_rev === r.server_rev) continue
        this.saveConflict('entry', JSON.stringify(canonicalEntry(local)), JSON.stringify(r), nowMs)
      }
      this.adoptRemoteEntry(r)
      handled.add(r.id)
    }

    const localAfter = this.localProfileValues()
    if (resp.profile_conflict) {
      this.saveConflict('profile', JSON.stringify(localAfter), JSON.stringify(resp.profile_conflict), nowMs)
      this.adoptRemoteProfile(resp.profile_conflict)
    } else if (resp.profile) {
      if (TodayWellRepo.profilesEqual(localAfter, snapshot.profileValues)) {
        this.adoptRemoteProfile(resp.profile)
      } else if (snapshot.profile) {
        settings.profile_base_rev = resp.profile.server_rev
      } else {
        this.saveConflict('profile', JSON.stringify(localAfter), JSON.stringify(resp.profile), nowMs)
        this.adoptRemoteProfile(resp.profile)
      }
    }

    settings.sync_cursor = resp.cursor ?? 0
    settings.last_sync_at = nowMs
    settings.last_sync_error = ''

    const remoteChanged =
      remoteEntries.length > 0 ||
      resp.profile != null ||
      conflicts.length > 0 ||
      resp.profile_conflict != null

    this.persist()
    return { remoteChanged }
  }
}

export const repo = new TodayWellRepo()

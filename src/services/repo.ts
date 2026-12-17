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

export interface DbSettings {
  xp?: number
  selected_title?: string | null
  last_record_bonus_date?: string | null
}

export interface DbData {
  entries: Entry[]
  settings: DbSettings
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
  private data: DbData = { entries: [], settings: {} }
  private store: KvStore
  private clock: () => number
  private genId: () => string

  constructor(store: KvStore = defaultStore, options: RepoOptions = {}) {
    this.store = store
    this.clock = options.now ?? (() => Date.now())
    this.genId = options.newId ?? defaultNewId
    this.load()
  }

  private load(): void {
    const raw = this.store.get(DB_KEY)
    if (!raw) return
    try {
      const parsed = JSON.parse(raw) as Partial<DbData>
      const entries = Array.isArray(parsed.entries) ? parsed.entries : []
      const settings = isObject(parsed.settings) ? (parsed.settings as DbSettings) : {}
      this.data = { entries: entries as Entry[], settings }
    } catch {
      this.data = { entries: [], settings: {} }
    }
  }

  private persist(): void {
    this.store.set(DB_KEY, JSON.stringify(this.data))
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
    }
    this.data.entries.push(entry)
    const outcome = this.onRecordCreated(nowMs, todayStr(new Date(nowMs)))
    this.persist()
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
    this.persist()
    return { ...current }
  }

  remove(id: string, nowMs: number = this.clock()): void {
    const current = this.findActive(id)
    if (!current) throw new Error('ENTRY_NOT_FOUND')
    current.deleted_at = nowMs
    current.updated_at = nowMs
    this.persist()
  }

  setDone(id: string, done: boolean, nowMs: number = this.clock()): SetDoneResult {
    const current = this.findActive(id)
    if (!current) throw new Error('ENTRY_NOT_FOUND')
    if (current.kind !== 'todo') throw new Error('NOT_A_TODO')
    current.done_at = done ? nowMs : null
    current.updated_at = nowMs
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
        xpAwarded = true
        leveledUp = levelForXp(this.data.settings.xp) > levelForXp(xpBefore)
      }
    }
    const state = this.getProfileAt(nowMs)
    this.persist()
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
    this.persist()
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
      entries: this.listAllActive().map((e) => ({ ...e })),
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
        this.data.entries.push({ ...incoming })
        result.created++
      } else if (
        (local.deleted_at !== null && incoming.deleted_at === null) ||
        incoming.updated_at > local.updated_at
      ) {
        Object.assign(local, incoming)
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
    }
    this.persist()
    return result
  }
}

export const repo = new TodayWellRepo()

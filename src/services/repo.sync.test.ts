import { describe, expect, it } from 'vitest'
import {
  TodayWellRepo,
  type RemoteEntry,
  type RemoteProfile,
  type SyncResponse,
} from './repo'
import { createMemoryStore } from './storage'
import { isValidPassword, isValidPhone } from './cloud'
import type { Entry } from '../types'

const DB_KEY = 'tw-mobile-db-v1'

function setup(seed?: unknown): TodayWellRepo {
  const store = createMemoryStore()
  if (seed !== undefined) store.set(DB_KEY, JSON.stringify(seed))
  let seq = 0
  return new TodayWellRepo(store, { newId: () => `id-${++seq}` })
}

function todoInput(date: string, title: string) {
  return { kind: 'todo' as const, date, title }
}

function emptyResp(overrides: Partial<SyncResponse> = {}): SyncResponse {
  return {
    cursor: 0,
    entries: [],
    profile: null,
    accepted: [],
    conflicts: [],
    profile_conflict: null,
    ...overrides,
  }
}

function remoteEntry(overrides: Partial<RemoteEntry> = {}): RemoteEntry {
  return {
    id: 'a',
    kind: 'todo',
    date: '2026-12-17',
    time: null,
    title: '远端',
    content: '',
    reminder_at: null,
    reminder_fired: 0,
    done_at: null,
    xp_awarded_at: null,
    deleted_at: null,
    created_at: 1,
    updated_at: 1,
    server_rev: 1,
    ...overrides,
  }
}

function remoteProfile(overrides: Partial<RemoteProfile> = {}): RemoteProfile {
  return {
    xp: 0,
    selected_title: null,
    last_record_bonus_date: null,
    server_rev: 1,
    ...overrides,
  }
}

function find(repo: TodayWellRepo, id: string): Entry | undefined {
  return repo.listAllActive().find((e) => e.id === id)
}

describe('sync 推送与拉取应用', () => {
  it('推送成功回写 base_rev、清脏并推进游标与档案', () => {
    const repo = setup()
    const created = repo.create(todoInput('2026-12-17', '写周报'), 100).entry
    const { request, snapshot } = repo.prepareSyncRequest()
    expect(request.cursor).toBe(0)
    expect(request.entries).toHaveLength(1)
    expect(request.entries[0].base_rev).toBeNull()
    expect(request.entries[0].title).toBe('写周报')
    // 创建触发了每日记录 +5，档案会一起推送
    expect(request.profile?.xp).toBe(5)
    expect(request.profile?.base_rev).toBe(0)

    const resp = emptyResp({
      cursor: 5,
      accepted: [{ id: created.id, server_rev: 1 }],
      profile: remoteProfile({ xp: 5, server_rev: 2 }),
    })
    const res = repo.applySyncResponse(resp, snapshot, 200)
    expect(res.remoteChanged).toBe(true)
    const e = find(repo, created.id)!
    expect(e.dirty).toBe(0)
    expect(e.base_rev).toBe(1)
    expect(repo.getRepoSyncState().last_sync_at).toBe(200)
    expect(repo.getRepoSyncState().last_error).toBe('')

    const second = repo.prepareSyncRequest()
    expect(second.request.entries).toHaveLength(0)
    expect(second.request.profile).toBeNull()
    expect(second.request.cursor).toBe(5)
  })

  it('空白档案未同步过不主动推送，有经验才推', () => {
    expect(setup().prepareSyncRequest().request.profile).toBeNull()
    const pristine = setup({ entries: [], settings: { xp: 0, profile_dirty: true } })
    expect(pristine.prepareSyncRequest().request.profile).toBeNull()
    const withXp = setup({
      entries: [],
      settings: { xp: 30, selected_title: 'sprout', profile_dirty: true },
    })
    const p = withXp.prepareSyncRequest().request.profile
    expect(p?.xp).toBe(30)
    expect(p?.selected_title).toBe('sprout')
    expect(p?.base_rev).toBe(0)
  })

  it('推送冲突保存本地副本并采用服务端版本', () => {
    const repo = setup()
    const created = repo.create(todoInput('2026-12-17', '本地标题'), 100).entry
    const { snapshot } = repo.prepareSyncRequest()
    const server = remoteEntry({ id: created.id, title: '服务端标题', server_rev: 7, updated_at: 90 })
    const resp = emptyResp({
      cursor: 7,
      conflicts: [{ local_id: created.id, server_entry: server }],
      entries: [server],
    })
    const res = repo.applySyncResponse(resp, snapshot, 300)
    expect(res.remoteChanged).toBe(true)
    const e = find(repo, created.id)!
    expect(e.title).toBe('服务端标题')
    expect(e.dirty).toBe(0)
    expect(e.base_rev).toBe(7)
    expect(repo.conflictCount()).toBe(1)
  })

  it('拉取新增、覆盖与软删除墓碑', () => {
    const synced: Entry = {
      id: 'a',
      kind: 'todo',
      date: '2026-12-17',
      time: null,
      title: '旧标题',
      content: '',
      reminder_at: null,
      reminder_fired: 0,
      done_at: null,
      xp_awarded_at: null,
      deleted_at: null,
      created_at: 1,
      updated_at: 50,
      base_rev: 1,
      dirty: 0,
    }
    const repo = setup({ entries: [synced], settings: {}, conflicts: [] })
    const { snapshot } = repo.prepareSyncRequest()
    const resp = emptyResp({
      cursor: 3,
      entries: [
        remoteEntry({ id: 'a', title: '远端标题', server_rev: 2, updated_at: 60 }),
        remoteEntry({ id: 'gone', title: '已删除', server_rev: 3, deleted_at: 50 }),
        remoteEntry({ id: 'new', title: '新条目', server_rev: 3, updated_at: 70 }),
      ],
    })
    const res = repo.applySyncResponse(resp, snapshot, 300)
    expect(res.remoteChanged).toBe(true)
    expect(find(repo, 'a')?.title).toBe('远端标题')
    expect(find(repo, 'a')?.base_rev).toBe(2)
    expect(find(repo, 'a')?.dirty).toBe(0)
    expect(find(repo, 'gone')).toBeUndefined()
    expect(repo.exportBackup().entries.map((e) => e.id)).not.toContain('gone')
    expect(find(repo, 'new')?.title).toBe('新条目')
    expect(find(repo, 'new')?.base_rev).toBe(3)
  })

  it('拉取与本地未推送改动冲突时保留冲突副本并采用服务端', () => {
    const local: Entry = {
      id: 'a',
      kind: 'todo',
      date: '2026-12-17',
      time: null,
      title: '本地改',
      content: '',
      reminder_at: null,
      reminder_fired: 0,
      done_at: null,
      xp_awarded_at: null,
      deleted_at: null,
      created_at: 1,
      updated_at: 100,
      base_rev: 1,
      dirty: 1,
    }
    const repo = setup({ entries: [local], settings: {}, conflicts: [] })
    const { snapshot } = repo.prepareSyncRequest()
    const resp = emptyResp({
      cursor: 5,
      entries: [remoteEntry({ id: 'a', title: '远端改', server_rev: 4, updated_at: 90 })],
    })
    repo.applySyncResponse(resp, snapshot, 300)
    expect(find(repo, 'a')?.title).toBe('远端改')
    expect(find(repo, 'a')?.base_rev).toBe(4)
    expect(find(repo, 'a')?.dirty).toBe(0)
    expect(repo.conflictCount()).toBe(1)
  })

  it('档案冲突保存副本并采用服务端档案', () => {
    const repo = setup({
      entries: [],
      settings: {
        xp: 30,
        selected_title: 'sprout',
        profile_dirty: true,
      },
      conflicts: [],
    })
    const { request, snapshot } = repo.prepareSyncRequest()
    expect(request.profile?.xp).toBe(30)
    const serverProfile = remoteProfile({
      xp: 80,
      selected_title: 'new-leaf',
      last_record_bonus_date: '2026-12-16',
      server_rev: 9,
    })
    repo.applySyncResponse(
      emptyResp({
        cursor: 9,
        profile: serverProfile,
        profile_conflict: serverProfile,
      }),
      snapshot,
      300,
    )
    expect(repo.getProfile(300).xp).toBe(80)
    expect(repo.getProfile(300).current_title_id).toBe('new-leaf')
    expect(repo.conflictCount()).toBe(1)
    const state = repo.getRepoSyncState()
    expect(state.last_sync_at).toBe(300)
  })

  it('飞行期间本地再次修改保持脏标记', () => {
    const repo = setup()
    const created = repo.create(todoInput('2026-12-17', 'v1'), 100).entry
    const { snapshot } = repo.prepareSyncRequest()
    repo.update(created.id, { title: 'v2' }, 150)
    repo.applySyncResponse(
      emptyResp({ cursor: 5, accepted: [{ id: created.id, server_rev: 5 }] }),
      snapshot,
      300,
    )
    const e = find(repo, created.id)!
    expect(e.base_rev).toBe(5)
    expect(e.dirty).toBe(1)
  })
})

describe('账号会话与同步进度', () => {
  function markSynced(repo: TodayWellRepo, id: string): void {
    const { snapshot } = repo.prepareSyncRequest()
    repo.applySyncResponse(
      emptyResp({
        cursor: 42,
        accepted: [{ id, server_rev: 3 }],
        profile: remoteProfile({ xp: 5, server_rev: 7 }),
      }),
      snapshot,
      200,
    )
  }

  it('登录态持久化、同步开关、退出保留进度、换号清零', () => {
    const repo = setup()
    const created = repo.create(todoInput('2026-12-17', 't'), 100).entry
    expect(() => repo.setSyncEnabled(true)).toThrow('NOT_LOGGED_IN')

    const s1 = repo.storeSession('13800138000', 'tk-1', 'secret1')
    expect(s1.logged_in).toBe(true)
    expect(s1.phone).toBe('13800138000')
    expect(s1.sync_enabled).toBe(false)
    expect(repo.savedPassword()).toBe('secret1')
    expect(repo.getAuthToken()).toBe('tk-1')

    markSynced(repo, created.id)
    expect(find(repo, created.id)?.dirty).toBe(0)
    expect(find(repo, created.id)?.base_rev).toBe(3)
    expect(repo.getRepoSyncState().last_sync_at).toBe(200)

    const enabled = repo.setSyncEnabled(true)
    expect(enabled.sync_enabled).toBe(true)

    const cleared = repo.clearSession()
    expect(cleared.logged_in).toBe(false)
    expect(cleared.sync_enabled).toBe(false)
    expect(repo.savedPassword()).toBe('')
    expect(() => repo.setSyncEnabled(true)).toThrow('NOT_LOGGED_IN')
    // 退出不丢游标
    expect(repo.prepareSyncRequest().request.cursor).toBe(42)

    // 同账号再登录沿用游标
    repo.storeSession('13800138000', 'tk-2', 'secret2')
    expect(repo.prepareSyncRequest().request.cursor).toBe(42)
    expect(find(repo, created.id)?.dirty).toBe(0)

    // 换账号清零进度
    repo.storeSession('13900139000', 'tk-3', 'secret3')
    expect(repo.prepareSyncRequest().request.cursor).toBe(0)
    expect(find(repo, created.id)?.dirty).toBe(1)
    expect(find(repo, created.id)?.base_rev).toBeNull()
    expect(repo.conflictCount()).toBe(0)
    expect(repo.savedPassword()).toBe('secret3')
  })

  it('手机号与密码校验', () => {
    expect(isValidPhone('13800138000')).toBe(true)
    expect(isValidPhone('123')).toBe(false)
    expect(isValidPhone('12800138000')).toBe(false)
    expect(isValidPhone('1380013800a')).toBe(false)
    expect(isValidPassword('123456')).toBe(true)
    expect(isValidPassword('a'.repeat(32))).toBe(true)
    expect(isValidPassword('12345')).toBe(false)
    expect(isValidPassword('123 45')).toBe(false)
    expect(isValidPassword('a'.repeat(33))).toBe(false)
  })
})

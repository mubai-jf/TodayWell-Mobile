import { beforeEach, describe, expect, it } from 'vitest'
import { CATCH_UP_WINDOW_MS, TodayWellRepo, validateBackup } from './repo'
import { createMemoryStore, type KvStore } from './storage'
import type { Entry } from '../types'

const DB_KEY = 'tw-mobile-db-v1'

const WED = new Date(2026, 11, 16, 10, 0, 0).getTime()
const NEXT_MON = new Date(2026, 11, 21, 9, 0, 0).getTime()
const THU = new Date(2026, 11, 17, 9, 0, 0).getTime()

function setup(seed?: unknown): { repo: TodayWellRepo; store: KvStore } {
  const store = createMemoryStore()
  if (seed !== undefined) store.set(DB_KEY, JSON.stringify(seed))
  let seq = 0
  const repo = new TodayWellRepo(store, { newId: () => `id-${++seq}` })
  return { repo, store }
}

function todoInput(date: string, title: string) {
  return { kind: 'todo' as const, date, title }
}

function noteInput(date: string, content: string) {
  return { kind: 'note' as const, date, content, time: '09:00' }
}

function entry(overrides: Partial<Entry> = {}): Entry {
  return {
    id: 'x',
    kind: 'todo',
    date: '2026-12-16',
    time: null,
    title: '标题',
    content: '',
    reminder_at: null,
    reminder_fired: 0,
    done_at: null,
    xp_awarded_at: null,
    deleted_at: null,
    created_at: 1,
    updated_at: 1,
    ...overrides,
  }
}

describe('repo 条目 CRUD 与校验', () => {
  it('create 校验并填充默认值', () => {
    const { repo } = setup()
    const { entry: e, profile } = repo.create(todoInput('2026-12-16', '写周报'), 1000)
    expect(e.title).toBe('写周报')
    expect(e.content).toBe('')
    expect(e.time).toBeNull()
    expect(e.reminder_fired).toBe(0)
    expect(e.xp_awarded_at).toBeNull()
    expect(e.created_at).toBe(1000)
    expect(e.updated_at).toBe(1000)
    expect(profile.xp).toBe(5)

    expect(() => repo.create(todoInput('2026-12-16', '  '), 1)).toThrow('TITLE_REQUIRED')
    expect(() => repo.create(noteInput('2026-12-16', ''), 1)).toThrow('CONTENT_REQUIRED')
    expect(() => repo.create(todoInput('2026-02-30', 'hi'), 1)).toThrow('INVALID_DATE')
    expect(() =>
      repo.create({ kind: 'event', date: '2026-12-16', title: 'hi' } as never, 1),
    ).toThrow('INVALID_KIND')
    const note = repo.create(noteInput('2026-12-16', '随想'), 1).entry
    expect(note.time).toBeNull()
    expect(note.title).toBe('')
  })

  it('标题与备注长度上限', () => {
    const { repo } = setup()
    expect(() => repo.create(todoInput('2026-12-16', '字'.repeat(201)), 1)).toThrow(
      'TITLE_TOO_LONG',
    )
    expect(() => repo.create(todoInput('2026-12-16', '字'.repeat(200)), 1)).not.toThrow()
    expect(() => repo.create(noteInput('2026-12-16', '记'.repeat(2001)), 1)).toThrow(
      'CONTENT_TOO_LONG',
    )
    expect(() => repo.create(noteInput('2026-12-16', '记'.repeat(2000)), 1)).not.toThrow()
  })

  it('listMonth 按范围过滤并排除软删除', () => {
    const { repo } = setup()
    repo.create(todoInput('2026-11-30', 'a'), 1)
    const b = repo.create(todoInput('2026-12-01', 'b'), 2).entry
    const c = repo.create(todoInput('2026-12-31', 'c'), 3).entry
    repo.create(todoInput('2027-01-01', 'd'), 4)
    repo.remove(b.id, 5)
    expect(repo.listMonth(2026, 12).map((e) => e.id)).toEqual([c.id])
    expect(() => repo.listMonth(2026, 13)).toThrow('INVALID_MONTH')
  })

  it('listByDate 排序并排除软删除', () => {
    const { repo } = setup()
    const t1 = repo.create(todoInput('2026-12-16', 't1'), 10).entry
    const n1 = repo.create(noteInput('2026-12-16', 'n1'), 11).entry
    repo.create(todoInput('2026-12-17', '其他'), 12)
    expect(repo.listByDate('2026-12-16').map((e) => e.id)).toEqual([n1.id, t1.id])
  })

  it('listOverdue 只含未完成逾期待办', () => {
    const { repo } = setup()
    const a = repo.create(todoInput('2026-12-14', '早'), 1).entry
    const b = repo.create(todoInput('2026-12-15', '晚'), 1).entry
    repo.create(noteInput('2026-12-14', '备注'), 1)
    repo.create(todoInput('2026-12-16', '今天'), 1)
    repo.setDone(a.id, true, 200)
    expect(repo.listOverdue('2026-12-16', '08:00').map((e) => e.id)).toEqual([b.id])
  })

  it('listOverdue 今日带时刻且已过点', () => {
    const { repo } = setup()
    const timed = repo.create(
      { ...todoInput('2026-12-16', '带时刻'), time: '09:00' },
      1,
    ).entry
    const later = repo.create(
      { ...todoInput('2026-12-16', '晚一点'), time: '15:00' },
      1,
    ).entry
    repo.create(todoInput('2026-12-16', '无时刻'), 1)
    expect(repo.listOverdue('2026-12-16', '12:00').map((e) => e.id)).toEqual([timed.id])
    expect(repo.listOverdue('2026-12-16', '15:00').map((e) => e.id)).toEqual([
      timed.id,
      later.id,
    ])
  })

  it('update 三态清空与 updated_at', () => {
    const { repo } = setup()
    expect(() => repo.update('missing', {}, 2)).toThrow('ENTRY_NOT_FOUND')
    const t = repo.create(todoInput('2026-12-16', '原'), 100).entry
    const updated = repo.update(t.id, { title: '新' }, 200)
    expect(updated.title).toBe('新')
    expect(updated.updated_at).toBe(200)
    const withRem = repo.update(
      t.id,
      { reminder_at: 999, time: '08:30' },
      300,
    )
    expect(withRem.reminder_at).toBe(999)
    expect(withRem.time).toBe('08:30')
    const cleared = repo.update(t.id, { reminder_at: null, time: null }, 400)
    expect(cleared.reminder_at).toBeNull()
    expect(cleared.time).toBeNull()
    expect(cleared.updated_at).toBe(400)
  })

  it('remove 软删除', () => {
    const { repo } = setup()
    const n = repo.create(noteInput('2026-12-16', 'x'), 1).entry
    repo.remove(n.id, 2)
    expect(repo.listMonth(2026, 12)).toHaveLength(0)
    expect(() => repo.remove(n.id, 3)).toThrow('ENTRY_NOT_FOUND')
  })
})

describe('repo 等级经验与称号', () => {
  it('完成待办加经验一次并遵守每周 15 条额度', () => {
    const { repo } = setup()
    const first = repo.create(todoInput('2026-12-16', 't1'), WED).entry
    // 当天首次记录 +5
    expect(repo.getProfile(WED).xp).toBe(5)
    const r1 = repo.setDone(first.id, true, WED)
    expect(r1.xpAwarded).toBe(true)
    expect(r1.profile.xp).toBe(15)
    expect(r1.leveledUp).toBe(false)
    // 取消再勾不重复加
    repo.setDone(first.id, false, WED)
    const r2 = repo.setDone(first.id, true, WED)
    expect(r2.xpAwarded).toBe(false)
    expect(r2.profile.xp).toBe(15)

    for (let i = 2; i <= 15; i++) {
      const t = repo.create(todoInput('2026-12-16', `t${i}`), WED).entry
      const res = repo.setDone(t.id, true, WED)
      expect(res.xpAwarded).toBe(true)
      expect(res.profile.xp).toBe(15 + 10 * (i - 1))
    }
    expect(repo.getProfile(WED).weekly_done_count).toBe(15)

    const t16 = repo.create(todoInput('2026-12-16', 't16'), WED).entry
    const quota = repo.setDone(t16.id, true, WED)
    expect(quota.quotaExceeded).toBe(true)
    expect(quota.xpAwarded).toBe(false)
    expect(quota.profile.xp).toBe(155)
    expect(quota.entry.done_at).toBe(WED)
    expect(quota.entry.xp_awarded_at).toBeNull()

    // 下周一额度重置
    const reset = repo.setDone(t16.id, true, NEXT_MON)
    expect(reset.quotaExceeded).toBe(false)
    expect(reset.xpAwarded).toBe(true)
    expect(reset.profile.xp).toBe(165)
  })

  it('每日首次记录 +5 且升级会返回新称号', () => {
    const { repo } = setup()
    const n1 = repo.create(noteInput('2026-12-16', 'a'), WED)
    expect(n1.profile.xp).toBe(5)
    expect(n1.leveledUp).toBe(false)
    const n2 = repo.create(noteInput('2026-12-16', 'b'), WED)
    expect(n2.profile.xp).toBe(5)
    const n3 = repo.create(noteInput('2026-12-17', 'c'), THU)
    expect(n3.profile.xp).toBe(10)

    // xp 45 时完成待办 +10 → 55 跨过 Lv2(50)
    const seeded = setup({ entries: [], settings: { xp: 45, last_record_bonus_date: '2026-12-16' } })
    const t = seeded.repo.create(todoInput('2026-12-16', 't1'), WED).entry
    const done = seeded.repo.setDone(t.id, true, WED)
    expect(done.profile.xp).toBe(55)
    expect(done.profile.level).toBe(2)
    expect(done.leveledUp).toBe(true)
    expect(done.newTitles.map((x) => x.id)).toEqual(['new-leaf'])
  })

  it('选择称号校验解锁并持久化', () => {
    const { repo, store } = setup({ entries: [], settings: { xp: 140 } })
    const state = repo.selectTitle('sapling', WED)
    expect(state.current_title_id).toBe('sapling')
    expect(state.level).toBe(3)
    expect(state.unlocked_title_ids).toEqual(['sprout', 'new-leaf', 'sapling'])
    expect(() => repo.selectTitle('vine', WED)).toThrow('TITLE_LOCKED')
    expect(() => repo.selectTitle('nope', WED)).toThrow('TITLE_LOCKED')
    // 重新从存储加载仍保留
    const reloaded = new TodayWellRepo(store)
    expect(reloaded.getProfile(WED).current_title_id).toBe('sapling')
  })
})

describe('repo 提醒扫描', () => {
  it('到点未完成的提醒触发一次', () => {
    const { repo } = setup()
    const due = repo.create(
      { ...todoInput('2026-12-16', '到点'), reminder_at: 1000 },
      WED,
    ).entry
    repo.create({ ...todoInput('2026-12-16', '未来'), reminder_at: 5000 }, WED)
    const done = repo.create(
      { ...todoInput('2026-12-16', '已完成'), reminder_at: 1000 },
      WED,
    ).entry
    repo.setDone(done.id, true, WED)
    const fired = repo.scanDueReminders(2000 + 0) // 2000 与 1000 都在窗口内
    expect(fired.map((e) => e.id)).toEqual([due.id])
    expect(repo.scanDueReminders(2500)).toEqual([])
  })

  it('超过 24 小时窗口不补发', () => {
    const { repo } = setup()
    repo.create({ ...todoInput('2026-12-16', '很久前'), reminder_at: 1000 }, WED)
    expect(repo.scanDueReminders(1000 + CATCH_UP_WINDOW_MS + 1)).toEqual([])
  })
})

describe('repo 备份导入导出', () => {
  function seed(repo: TodayWellRepo) {
    repo.create({ ...todoInput('2026-12-16', '写周报'), time: '09:30' }, 100)
    repo.create(noteInput('2026-12-16', '随想'), 100)
  }

  it('导出再导入恢复条目与档案且不发经验', () => {
    const { repo: src } = setup()
    seed(src)
    expect(src.getProfile(WED).xp).toBe(5)
    const backup = src.exportBackup(999)
    const { repo: dst } = setup()
    const res = dst.importBackup(backup)
    expect(res).toEqual({ created: 2, updated: 0, skipped: 0 })
    expect(dst.listAllActive().find((e) => e.title === '写周报')?.time).toBe('09:30')
    expect(dst.getProfile(WED).xp).toBe(5)
    for (const e of dst.listAllActive()) expect(e.xp_awarded_at).toBeNull()
  })

  it('兼容无 profile 的旧备份并拒绝非法备份', () => {
    const { repo } = setup()
    const res = repo.importBackup({ schemaVersion: 1, exportedAt: 1, entries: [] })
    expect(res).toEqual({ created: 0, updated: 0, skipped: 0 })
    expect(() => validateBackup({ schemaVersion: 2, exportedAt: 1, entries: [] })).toThrow(
      'INVALID_BACKUP',
    )
    expect(() => validateBackup({ schemaVersion: 1 })).toThrow('INVALID_BACKUP')
    const bad = {
      schemaVersion: 1,
      exportedAt: 1,
      entries: [entry({ title: '' })],
    }
    expect(() => validateBackup(bad)).toThrow('INVALID_BACKUP')
  })

  it('按 updated_at 合并，较新的覆盖', () => {
    const { repo } = setup()
    seed(repo)
    const before = repo.listByDate('2026-12-16')
    const todoOld = before.find((e) => e.kind === 'todo')!
    const noteOld = before.find((e) => e.kind === 'note')!
    const res = repo.importBackup({
      schemaVersion: 1,
      exportedAt: 1,
      entries: [
        { ...todoOld, title: '新标题', updated_at: 500 },
        { ...noteOld, content: '旧内容', updated_at: 50 },
        entry({ id: 'c', date: '2026-12-17', title: '新条目', created_at: 100, updated_at: 100 }),
      ],
    })
    expect(res).toEqual({ created: 1, updated: 1, skipped: 1 })
    expect(repo.listByDate('2026-12-16').find((e) => e.id === todoOld.id)?.title).toBe(
      '新标题',
    )
    expect(repo.listByDate('2026-12-16').find((e) => e.id === noteOld.id)?.content).toBe(
      '随想',
    )
    expect(repo.listByDate('2026-12-17').map((e) => e.id)).toEqual(['c'])
  })

  it('完整字段往返一致且软删除条目不导出', () => {
    const { repo: src } = setup({ entries: [], settings: { xp: 140, selected_title: 'sapling' } })
    const t1 = src.create(
      { ...todoInput('2026-12-16', '写周报'), time: '09:30', reminder_at: 123456 },
      100,
    ).entry
    src.setDone(t1.id, true, 200)
    src.create(noteInput('2026-12-16', '第一行\n第二行'), 100)
    const gone = src.create(todoInput('2026-12-15', '已删除'), 100).entry
    src.remove(gone.id, 300)
    src.importBackup({
      schemaVersion: 1,
      exportedAt: 1,
      entries: [],
      profile: { xp: 140, selected_title: 'sapling', last_record_bonus_date: '2026-12-16' },
    })

    const backup = src.exportBackup(999)
    expect(backup.entries).toHaveLength(2)
    const { repo: dst } = setup()
    const res = dst.importBackup(backup)
    expect(res).toEqual({ created: 2, updated: 0, skipped: 0 })
    expect(dst.listAllActive()).toEqual(src.listAllActive())
    expect(dst.getProfile(WED).xp).toBe(140)
    expect(dst.getProfile(WED).current_title_id).toBe('sapling')
  })

  it('导入可恢复导出后本地删除的条目', () => {
    const { repo } = setup()
    seed(repo)
    const backup = repo.exportBackup(1000)
    const target = repo.listByDate('2026-12-16').find((e) => e.kind === 'todo')!
    repo.remove(target.id, 5000)
    const res = repo.importBackup(backup)
    expect(res.updated).toBe(1)
    const restored = repo.listByDate('2026-12-16').find((e) => e.id === target.id)
    expect(restored?.title).toBe('写周报')
    expect(restored?.time).toBe('09:30')
  })

  it('重复导入幂等，本地更新不被旧备份覆盖', () => {
    const { repo } = setup()
    seed(repo)
    const backup = repo.exportBackup(1000)
    repo.importBackup(backup)
    expect(repo.importBackup(backup)).toEqual({ created: 0, updated: 0, skipped: 2 })
    const note = repo.listByDate('2026-12-16').find((e) => e.kind === 'note')!
    repo.update(note.id, { content: '本地新内容' }, 9000)
    const res = repo.importBackup(backup)
    expect(res.skipped).toBe(2)
    expect(repo.listByDate('2026-12-16').find((e) => e.id === note.id)?.content).toBe(
      '本地新内容',
    )
  })

  it('导入档案时未解锁称号回退到最高已解锁', () => {
    const { repo } = setup()
    repo.importBackup({
      schemaVersion: 1,
      exportedAt: 1,
      entries: [],
      profile: { xp: 10, selected_title: 'star-of-today' },
    })
    expect(repo.getProfile(WED).current_title_id).toBe('sprout')
  })
})

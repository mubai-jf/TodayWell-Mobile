import { describe, expect, it } from 'vitest'
import {
  MAX_LEVEL,
  TITLES,
  allTitles,
  computeProfileState,
  isTitleLocked,
  levelForXp,
  levelStartXp,
  nextLevelXp,
  titlesForLevel,
  titlesUnlockedAtLevel,
  weekRange,
} from './profile'

describe('profile 等级与称号', () => {
  it('等级曲线边界', () => {
    expect(levelForXp(0)).toBe(1)
    expect(levelForXp(levelStartXp(2) - 1)).toBe(1)
    expect(levelForXp(levelStartXp(2))).toBe(2)
    expect(levelForXp(levelStartXp(3) - 1)).toBe(2)
    expect(levelForXp(levelStartXp(3))).toBe(3)
    expect(levelStartXp(15)).toBe(3430)
    expect(levelForXp(3429)).toBe(14)
    expect(levelForXp(3430)).toBe(15)
    expect(levelForXp(99999)).toBe(15)
    expect(nextLevelXp(3430)).toBe(3430)
    expect(nextLevelXp(0)).toBe(50)
    let prev = 0
    for (let l = 2; l <= MAX_LEVEL; l++) {
      const cur = levelStartXp(l)
      expect(cur).toBeGreaterThan(prev)
      prev = cur
    }
    expect(TITLES.map((t) => t.min_level)).toEqual([1, 2, 3, 5, 7, 9, 11, 13, 14, 15])
    expect(titlesForLevel(1)).toHaveLength(1)
    expect(titlesForLevel(15)).toHaveLength(10)
    expect(allTitles()).toHaveLength(10)
    expect(titlesUnlockedAtLevel(2).map((t) => t.id)).toEqual(['new-leaf'])
  })

  it('weekRange 是本地时间周一边界', () => {
    const wed = new Date(2026, 11, 16, 10, 0, 0).getTime()
    const mon = new Date(2026, 11, 14, 0, 0, 0).getTime()
    const nextMon = new Date(2026, 11, 21, 0, 0, 0).getTime()
    expect(weekRange(wed)).toEqual([mon, nextMon])
    const sunLate = new Date(2026, 11, 20, 23, 59, 59).getTime()
    expect(weekRange(sunLate)).toEqual([mon, nextMon])
  })

  it('computeProfileState 显示称号与解锁列表', () => {
    const state = computeProfileState(140, 'sapling', 3)
    expect(state.level).toBe(3)
    expect(state.current_title_id).toBe('sapling')
    expect(state.unlocked_title_ids).toEqual(['sprout', 'new-leaf', 'sapling'])
    expect(state.weekly_done_count).toBe(3)
    expect(state.weekly_limit).toBe(15)
    expect(state.is_max_level).toBe(false)
    // 未解锁/缺失的称号回退到最高已解锁
    expect(computeProfileState(140, 'vine', 0).current_title_id).toBe('sapling')
    expect(computeProfileState(0, null, 0).current_title_id).toBe('sprout')
    expect(computeProfileState(99999, null, 0).is_max_level).toBe(true)
  })

  it('称号锁定判断', () => {
    expect(isTitleLocked('sprout', 0)).toBe(false)
    expect(isTitleLocked('sapling', 140)).toBe(false)
    expect(isTitleLocked('vine', 140)).toBe(true)
    expect(isTitleLocked('nope', 99999)).toBe(true)
  })
})

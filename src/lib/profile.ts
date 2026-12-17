import type { ProfileState, Title } from '../types'

export const XP_TODO_DONE = 10
export const XP_DAILY_RECORD = 5
export const WEEKLY_TODO_XP_LIMIT = 15
export const MAX_LEVEL = 15

export interface TitleDef {
  id: string
  name: string
  min_level: number
}

export const TITLES: TitleDef[] = [
  { id: 'sprout', name: '小芽芽', min_level: 1 },
  { id: 'new-leaf', name: '新芽', min_level: 2 },
  { id: 'sapling', name: '小树苗', min_level: 3 },
  { id: 'sunny-seedling', name: '向阳苗', min_level: 5 },
  { id: 'vine', name: '小青藤', min_level: 7 },
  { id: 'bloom', name: '会开花', min_level: 9 },
  { id: 'fruit-tree', name: '小果树', min_level: 11 },
  { id: 'evergreen', name: '常青树', min_level: 13 },
  { id: 'little-sun', name: '小太阳', min_level: 14 },
  { id: 'star-of-today', name: '今日之星', min_level: 15 },
]

export function levelStartXp(level: number): number {
  const l = Math.min(MAX_LEVEL, Math.max(1, Math.trunc(level)))
  let sum = 0
  for (let k = 1; k < l; k++) sum += 50 + (k - 1) * 30
  return sum
}

export function levelForXp(xp: number): number {
  let level = 1
  while (level < MAX_LEVEL && xp >= levelStartXp(level + 1)) level++
  return level
}

export function nextLevelXp(xp: number): number {
  const level = levelForXp(xp)
  if (level >= MAX_LEVEL) return levelStartXp(MAX_LEVEL)
  return levelStartXp(level + 1)
}

export function titlesForLevel(level: number): Title[] {
  return TITLES.filter((t) => t.min_level <= level).map((t) => ({ ...t }))
}

export function allTitles(): Title[] {
  return TITLES.map((t) => ({ ...t }))
}

export function titlesUnlockedAtLevel(level: number): Title[] {
  return TITLES.filter((t) => t.min_level === level).map((t) => ({ ...t }))
}

/** 本地时间自然周（周一 00:00 至下周一 00:00）的毫秒区间 */
export function weekRange(nowMs: number): [number, number] {
  const dt = new Date(nowMs)
  const offset = (dt.getDay() + 6) % 7
  const monday = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() - offset, 0, 0, 0, 0)
  const nextMonday = new Date(
    monday.getFullYear(),
    monday.getMonth(),
    monday.getDate() + 7,
    0,
    0,
    0,
    0,
  )
  return [monday.getTime(), nextMonday.getTime()]
}

export function computeProfileState(
  xp: number,
  selectedTitle: string | null | undefined,
  weeklyDoneCount: number,
): ProfileState {
  const level = levelForXp(xp)
  const unlocked = titlesForLevel(level)
  const ids = unlocked.map((t) => t.id)
  const current =
    selectedTitle && ids.includes(selectedTitle)
      ? selectedTitle
      : (ids[ids.length - 1] ?? 'sprout')
  return {
    xp,
    level,
    level_start_xp: levelStartXp(level),
    next_level_xp: nextLevelXp(xp),
    is_max_level: level >= MAX_LEVEL,
    current_title_id: current,
    unlocked_title_ids: ids,
    titles: allTitles(),
    weekly_done_count: weeklyDoneCount,
    weekly_limit: WEEKLY_TODO_XP_LIMIT,
  }
}

export function selectableTitleOrDefault(
  selected: string | null | undefined,
  xp: number,
): string {
  const level = levelForXp(xp)
  const ids = titlesForLevel(level).map((t) => t.id)
  return selected && ids.includes(selected) ? selected : (ids[ids.length - 1] ?? 'sprout')
}

export function isTitleLocked(titleId: string, xp: number): boolean {
  const def = TITLES.find((t) => t.id === titleId)
  if (!def) return true
  return def.min_level > levelForXp(xp)
}

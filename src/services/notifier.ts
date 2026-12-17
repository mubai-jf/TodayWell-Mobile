import type { Entry } from '../types'

interface PlusPushLike {
  createMessage?: (
    content: string,
    payload?: string,
    options?: Record<string, unknown>,
  ) => void
}

const REMINDER_TITLE = '今日事提醒'

export function isAppRuntime(): boolean {
  return typeof (globalThis as { plus?: unknown }).plus !== 'undefined'
}

function getPush(): PlusPushLike | null {
  const p = (globalThis as { plus?: { push?: PlusPushLike } }).plus
  return p?.push ?? null
}

/** App 端：为待办安排到点本地通知（系统通知栏，支持延迟展示） */
export function scheduleReminderNotification(entry: Entry, nowMs: number = Date.now()): void {
  if (!isAppRuntime()) return
  if (entry.kind !== 'todo' || entry.deleted_at !== null || entry.done_at !== null) return
  if (entry.reminder_at === null || entry.reminder_fired !== 0) return
  const diff = entry.reminder_at - nowMs
  if (diff < 1500) return
  const push = getPush()
  if (!push?.createMessage) return
  try {
    push.createMessage(
      entry.title,
      JSON.stringify({ type: 'todaywell-reminder', id: entry.id }),
      {
        title: REMINDER_TITLE,
        delay: Math.round(diff / 1000),
        sound: 'system',
        cover: false,
      },
    )
  } catch {
    /* 忽略调度失败，前台扫描仍会兜底 */
  }
}

/** App 端：立即弹一条系统通知（前台扫描到点时使用） */
export function fireReminderNotificationNow(entry: Entry): void {
  if (!isAppRuntime()) return
  const push = getPush()
  if (!push?.createMessage) return
  try {
    push.createMessage(
      entry.title,
      JSON.stringify({ type: 'todaywell-reminder', id: entry.id }),
      { title: REMINDER_TITLE, sound: 'system' },
    )
  } catch {
    /* 忽略 */
  }
}

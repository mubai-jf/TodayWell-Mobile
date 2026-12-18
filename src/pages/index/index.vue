<script setup lang="ts">
import { onHide, onShow } from '@dcloudio/uni-app'
import { computed, onUnmounted, ref, watch } from 'vue'
import type { Entry, ProfileState, Title } from '../../types'
import { countKindsByDate, type KindCounts } from '../../lib/calendar'
import { nowTimeStr, parseDateParts, shiftMonth, todayStr } from '../../lib/date'
import { isRestDay } from '../../lib/holidays'
import { dailyQuote, randomEncourage, restDayEncourage } from '../../lib/quotes'
import { fontSize } from '../../lib/prefs'
import { lockPageScroll, unlockPageScroll } from '../../lib/scrollLock'
import { repo } from '../../services/repo'
import { fireReminderNotificationNow, isAppRuntime } from '../../services/notifier'
import {
  accountState,
  remoteVersion,
  startAutoSync,
  stopAutoSync,
  syncNow,
  syncView,
} from '../../services/cloud'
import MonthCalendar from '../../components/MonthCalendar.vue'
import DayPanel from '../../components/DayPanel.vue'
import LevelBadge from '../../components/LevelBadge.vue'
import EntryEditor from '../../components/EntryEditor.vue'
import TitlePanel from '../../components/TitlePanel.vue'
import SettingsPanel from '../../components/SettingsPanel.vue'

const now = new Date()
const today = ref(todayStr(now))
const viewYear = ref(now.getFullYear())
const viewMonth = ref(now.getMonth() + 1)
const selectedDate = ref(todayStr(now))
const quote = ref(dailyQuote(selectedDate.value))

const counts = ref<Record<string, KindCounts>>({})
const dayEntries = ref<Entry[]>([])
const overdue = ref<Entry[]>([])
const profile = ref<ProfileState>(repo.getProfile())

const showTitles = ref(false)
const showSettings = ref(false)
const showYearPicker = ref(false)
const showMonthPicker = ref(false)
const editor = ref<{ kind: 'todo' | 'note'; date: string; entry: Entry | null } | null>(null)
const editorKey = ref(0)
const toast = ref<string | null>(null)
const levelUp = ref<{ level: number; newTitles: Title[] } | null>(null)

let toastTimer: ReturnType<typeof setTimeout> | undefined
let levelUpTimer: ReturnType<typeof setTimeout> | undefined
let tickTimer: ReturnType<typeof setInterval> | undefined

function refresh() {
  today.value = todayStr()
  quote.value = dailyQuote(selectedDate.value)
  counts.value = countKindsByDate(repo.listMonth(viewYear.value, viewMonth.value))
  dayEntries.value = repo.listByDate(selectedDate.value)
  overdue.value =
    selectedDate.value === today.value
      ? repo.listOverdue(today.value, nowTimeStr(new Date()))
      : []
  profile.value = repo.getProfile()
}

function selectDate(date: string) {
  const { year, month } = parseDateParts(date)
  if (year !== viewYear.value || month !== viewMonth.value) {
    viewYear.value = year
    viewMonth.value = month
  }
  selectedDate.value = date
  refresh()
}

function prevMonth() {
  const prev = shiftMonth(viewYear.value, viewMonth.value, -1)
  viewYear.value = prev.year
  viewMonth.value = prev.month
  refresh()
}

function nextMonth() {
  const next = shiftMonth(viewYear.value, viewMonth.value, 1)
  viewYear.value = next.year
  viewMonth.value = next.month
  refresh()
}

const BASE_YEAR = new Date().getFullYear()
const YEARS = Array.from({ length: 201 }, (_, i) => BASE_YEAR - 100 + i)

let pickerScrollLocked = false

watch([showYearPicker, showMonthPicker], ([yearOpen, monthOpen]) => {
  const open = yearOpen || monthOpen
  if (open && !pickerScrollLocked) {
    pickerScrollLocked = true
    lockPageScroll()
  } else if (!open && pickerScrollLocked) {
    pickerScrollLocked = false
    unlockPageScroll()
  }
})

watch(remoteVersion, () => {
  refresh()
})

const canRefreshCloud = computed(
  () => accountState.value.logged_in && accountState.value.sync_enabled,
)

function svgIcon(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

// 用 SVG 线条图标替代 ⚙ / ↻ 字符：iOS Safari 会把 ⚙ 渲染成彩色 emoji，和整体扁平风格不搭
const GEAR_ICON_SRC = svgIcon(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#8b8574" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/>' +
    '<circle cx="12" cy="12" r="3"/>' +
    '</svg>',
)

const REFRESH_ICON_SRC = svgIcon(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#8b8574" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/>' +
    '<path d="M21 3v5h-5"/>' +
    '<path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/>' +
    '<path d="M8 16H3v5"/>' +
    '</svg>',
)

async function refreshFromCloud() {
  if (syncView.value.syncing) return
  await syncNow()
  if (syncView.value.lastError) {
    uni.showToast({ title: `同步失败：${syncView.value.lastError}`, icon: 'none' })
  }
}

onUnmounted(() => {
  if (pickerScrollLocked) {
    pickerScrollLocked = false
    unlockPageScroll()
  }
})

function openYearPicker() {
  showMonthPicker.value = false
  showYearPicker.value = true
}

function openMonthPicker() {
  showYearPicker.value = false
  showMonthPicker.value = true
}

function pickYear(year: number) {
  showYearPicker.value = false
  if (year === viewYear.value) return
  viewYear.value = year
  refresh()
}

function pickMonth(month: number) {
  showMonthPicker.value = false
  if (month === viewMonth.value) return
  viewMonth.value = month
  refresh()
}

function goToday() {
  const d = new Date()
  viewYear.value = d.getFullYear()
  viewMonth.value = d.getMonth() + 1
  selectedDate.value = todayStr(d)
  refresh()
}

function showToast(text: string) {
  toast.value = text
  if (toastTimer !== undefined) clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    toast.value = null
  }, 2500)
}

function showLevelUp(newTitles: Title[]) {
  levelUp.value = { level: profile.value.level, newTitles }
  if (levelUpTimer !== undefined) clearTimeout(levelUpTimer)
  levelUpTimer = setTimeout(() => {
    levelUp.value = null
  }, 3000)
}

function onAdd(kind: 'todo' | 'note') {
  editorKey.value++
  editor.value = { kind, date: selectedDate.value, entry: null }
}

function onEdit(entry: Entry) {
  editorKey.value++
  editor.value = { kind: entry.kind, date: entry.date, entry }
}

function onSaved(info: {
  entry: Entry
  created: boolean
  leveledUp: boolean
  newTitles: Title[]
}) {
  if (info.entry.date !== selectedDate.value) {
    selectDate(info.entry.date)
  } else {
    refresh()
  }
  if (info.created) {
    if (info.leveledUp) showLevelUp(info.newTitles)
    if (isRestDay(info.entry.date)) showToast(restDayEncourage())
  }
}

function onDeleted() {
  refresh()
}

function onToggle(entry: Entry) {
  const markingDone = entry.done_at === null
  try {
    const res = repo.setDone(entry.id, markingDone)
    refresh()
    if (markingDone && res.xpAwarded) showToast(randomEncourage())
    if (res.leveledUp) showLevelUp(res.newTitles)
  } catch {
    uni.showToast({ title: '操作失败，请重试', icon: 'none' })
  }
}

function onSelectTitle(titleId: string) {
  try {
    profile.value = repo.selectTitle(titleId)
  } catch {
    uni.showToast({ title: '这个称呼还没解锁哦', icon: 'none' })
  }
}

function scanDue() {
  const due = repo.scanDueReminders()
  if (due.length === 0) return
  refresh()
  if (isAppRuntime()) {
    for (const e of due) fireReminderNotificationNow(e)
    return
  }
  uni.showModal({
    title: due.length > 1 ? `有 ${due.length} 条到点提醒` : '到点提醒',
    content: due.map((e) => `· ${e.title}`).join('\n'),
    showCancel: false,
    confirmText: '知道了',
  })
}

function tick() {
  const prevToday = today.value
  refresh()
  if (today.value !== prevToday) quote.value = dailyQuote(today.value)
  scanDue()
}

function startTimer() {
  if (tickTimer !== undefined) clearInterval(tickTimer)
  tickTimer = setInterval(tick, 30_000)
}

function stopTimer() {
  if (tickTimer !== undefined) {
    clearInterval(tickTimer)
    tickTimer = undefined
  }
}

onShow(() => {
  refresh()
  scanDue()
  startTimer()
  startAutoSync()
})

onHide(() => {
  stopTimer()
  stopAutoSync()
})

onUnmounted(() => {
  stopTimer()
  stopAutoSync()
  if (toastTimer !== undefined) clearTimeout(toastTimer)
  if (levelUpTimer !== undefined) clearTimeout(levelUpTimer)
})
</script>

<template>
  <view class="page" :class="'font-' + fontSize">
    <view class="topbar">
      <LevelBadge :profile="profile" @open="showTitles = true" />
      <view class="topbar-actions">
        <view
          v-if="canRefreshCloud"
          class="gear sync-refresh"
          :class="{ spinning: syncView.syncing }"
          @click="refreshFromCloud"
        >
          <image class="gear-icon" :src="REFRESH_ICON_SRC" mode="aspectFit" />
        </view>
        <view class="gear" @click="showSettings = true">
          <image class="gear-icon" :src="GEAR_ICON_SRC" mode="aspectFit" />
        </view>
      </view>
    </view>

    <view class="month-nav">
      <view class="nav-btn" @click="prevMonth">‹</view>
      <view class="month-title">
        <view class="picker-btn" @click="openYearPicker">{{ viewYear }} 年 ▾</view>
        <view class="picker-btn" @click="openMonthPicker">{{ viewMonth }} 月 ▾</view>
      </view>
      <view class="nav-btn" @click="nextMonth">›</view>
      <view class="today-btn" @click="goToday">回到今天</view>
    </view>

    <MonthCalendar
      :year="viewYear"
      :month="viewMonth"
      :today="today"
      :selected-date="selectedDate"
      :counts="counts"
      @select="selectDate"
      @prev="prevMonth"
      @next="nextMonth"
    />

    <view class="legend">
      <view class="legend-item"><view class="dot holiday" />法定假日</view>
      <view class="legend-item"><view class="dot workday" />调休补班</view>
      <view class="legend-item"><view class="dot weekend" />周末</view>
    </view>

    <DayPanel
      :date="selectedDate"
      :today="today"
      :day-entries="dayEntries"
      :overdue-todos="overdue"
      @toggle="onToggle"
      @edit="onEdit"
      @add="onAdd"
    />

    <view class="footer">{{ quote }}</view>

    <EntryEditor
      v-if="editor"
      :key="editorKey"
      :kind="editor.kind"
      :date="editor.date"
      :entry="editor.entry"
      @saved="onSaved"
      @deleted="onDeleted"
      @close="editor = null"
    />
    <TitlePanel
      v-if="showTitles"
      :profile="profile"
      @close="showTitles = false"
      @select="onSelectTitle"
    />
    <SettingsPanel v-if="showSettings" @close="showSettings = false" @changed="refresh" />

    <view v-if="showYearPicker" class="picker-mask">
      <view
        class="picker-backdrop"
        @click="showYearPicker = false"
        @touchmove.stop.prevent
      />
      <view class="picker-card" @click.stop @touchmove.stop>
        <view class="picker-head">选择年份</view>
        <scroll-view scroll-y class="year-scroll" :scroll-into-view="'yr-' + viewYear">
          <view
            v-for="y in YEARS"
            :id="'yr-' + y"
            :key="y"
            class="year-item"
            :class="{ sel: y === viewYear }"
            @click="pickYear(y)"
          >
            {{ y }} 年
          </view>
        </scroll-view>
      </view>
    </view>

    <view v-if="showMonthPicker" class="picker-mask">
      <view
        class="picker-backdrop"
        @click="showMonthPicker = false"
        @touchmove.stop.prevent
      />
      <view class="picker-card" @click.stop @touchmove.stop.prevent>
        <view class="picker-head">选择月份</view>
        <view class="month-grid">
          <view
            v-for="m in 12"
            :key="m"
            class="month-item"
            :class="{ sel: m === viewMonth }"
            @click="pickMonth(m)"
          >
            {{ m }} 月
          </view>
        </view>
      </view>
    </view>

    <view v-if="levelUp" class="levelup-toast">
      <text class="lu-title">升到 Lv.{{ levelUp.level }} 啦！</text>
      <text v-if="levelUp.newTitles.length > 0" class="lu-sub">
        解锁新称呼：{{ levelUp.newTitles.map((t) => t.name).join('、') }} · 继续加油呀
      </text>
      <text v-else class="lu-sub">继续加油呀</text>
    </view>

    <view v-if="toast" class="encourage-toast">{{ toast }}</view>
  </view>
</template>

<style scoped>
.page {
  min-height: 100vh;
  padding: calc(env(safe-area-inset-top) + 24rpx) 24rpx calc(env(safe-area-inset-bottom) + 48rpx);
  max-width: 900rpx;
  margin: 0 auto;
}
.topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
  margin-bottom: 18rpx;
}
.topbar-actions {
  display: flex;
  align-items: center;
  gap: 16rpx;
}
.gear {
  width: 76rpx;
  height: 76rpx;
  border-radius: 50%;
  background: #fff;
  border: 2rpx solid var(--line);
  box-shadow: var(--shadow);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 36rpx;
  color: #8b8574;
}
.gear-icon {
  width: 40rpx;
  height: 40rpx;
  display: block;
}
.sync-refresh.spinning {
  animation: refresh-spin 0.9s linear infinite;
}
@keyframes refresh-spin {
  to {
    transform: rotate(360deg);
  }
}
.month-nav {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 18rpx;
  margin-bottom: 18rpx;
}
.nav-btn {
  width: 64rpx;
  height: 64rpx;
  border-radius: 50%;
  background: #fff;
  border: 2rpx solid var(--line);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 40rpx;
  color: #8b8574;
  line-height: 1;
}
.month-title {
  display: flex;
  align-items: center;
  gap: 10rpx;
}
.picker-btn {
  font-size: var(--fs-title);
  font-weight: 700;
  padding: 4rpx 14rpx;
  border-radius: 14rpx;
  background: #fff;
  border: 2rpx solid var(--line);
  box-shadow: var(--shadow);
  line-height: 1.3;
}
.picker-mask {
  position: fixed;
  left: 0;
  top: 0;
  right: 0;
  bottom: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 80;
  padding: 40rpx 32rpx;
  pointer-events: none;
}
.picker-backdrop {
  position: absolute;
  left: 0;
  top: 0;
  right: 0;
  bottom: 0;
  background: rgba(74, 74, 66, 0.32);
  touch-action: none;
  pointer-events: auto;
}
.picker-card {
  position: relative;
  z-index: 1;
  width: 100%;
  max-width: 620rpx;
  background: #fff;
  border-radius: 28rpx;
  padding: 28rpx;
  box-shadow: var(--shadow);
  overscroll-behavior: contain;
  pointer-events: auto;
  touch-action: pan-y;
}
.picker-head {
  font-size: var(--fs-heading);
  font-weight: 700;
  text-align: center;
  margin-bottom: 16rpx;
}
.year-scroll {
  height: 560rpx;
  overscroll-behavior: contain;
}
.year-item {
  padding: 18rpx 0;
  text-align: center;
  font-size: var(--fs-body);
  border-radius: 14rpx;
  color: var(--ink);
}
.year-item.sel {
  background: var(--mint);
  color: var(--mint-ink);
  font-weight: 700;
}
.month-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 14rpx;
}
.month-item {
  width: calc((100% - 42rpx) / 4);
  padding: 20rpx 0;
  text-align: center;
  border-radius: 16rpx;
  background: #fffdf9;
  border: 2rpx solid var(--line);
  font-size: var(--fs-body);
}
.month-item.sel {
  background: var(--mint);
  border-color: var(--mint-deep);
  color: var(--mint-ink);
  font-weight: 700;
}
.today-btn {
  padding: 8rpx 22rpx;
  border-radius: 999rpx;
  background: var(--mint);
  color: var(--mint-ink);
  font-size: var(--fs-small);
  font-weight: 600;
}
.legend {
  display: flex;
  align-items: center;
  gap: 26rpx;
  padding: 14rpx 8rpx 0;
  font-size: var(--fs-tiny);
  color: var(--muted);
}
.legend-item {
  display: flex;
  align-items: center;
  gap: 8rpx;
}
.dot {
  width: 18rpx;
  height: 18rpx;
  border-radius: 6rpx;
  border: 2rpx solid transparent;
}
.dot.holiday {
  background: var(--holiday-bg);
  border-color: var(--holiday-line);
}
.dot.workday {
  background: var(--work-bg);
  border-color: var(--work-line);
}
.dot.weekend {
  background: #f6d9c6;
}
.footer {
  margin-top: 32rpx;
  text-align: center;
  font-size: var(--fs-small);
  color: var(--muted);
  padding: 0 20rpx;
}
.levelup-toast {
  position: fixed;
  left: 32rpx;
  right: 32rpx;
  top: calc(env(safe-area-inset-top) + 24rpx);
  z-index: 200;
  background: #fff;
  border: 2rpx solid var(--mint-deep);
  border-radius: 24rpx;
  box-shadow: var(--shadow);
  padding: 24rpx 28rpx;
  display: flex;
  flex-direction: column;
  gap: 8rpx;
}
.lu-title {
  font-size: var(--fs-heading);
  font-weight: 700;
  color: var(--mint-ink);
}
.lu-sub {
  font-size: var(--fs-small);
  color: #7d7a70;
}
.encourage-toast {
  position: fixed;
  left: 50%;
  bottom: calc(env(safe-area-inset-bottom) + 220rpx);
  transform: translateX(-50%);
  z-index: 200;
  max-width: 82vw;
  background: rgba(74, 74, 66, 0.88);
  color: #fff;
  font-size: var(--fs-body);
  padding: 18rpx 32rpx;
  border-radius: 999rpx;
  text-align: center;
  line-height: 1.5;
}
</style>

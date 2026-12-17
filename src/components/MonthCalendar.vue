<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'
import { monthGrid, type KindCounts } from '../lib/calendar'
import { dayMark } from '../lib/holidays'
import { lunarLabel } from '../lib/lunar'
import { pad2, shiftMonth } from '../lib/date'
import { doneIcon } from '../lib/prefs'
import { DONE_ICON_SRC } from '../lib/doneIcons'

const props = defineProps<{
  year: number
  month: number
  today: string
  selectedDate: string
  counts: Record<string, KindCounts>
}>()

const emit = defineEmits<{
  (e: 'select', date: string): void
  (e: 'prev'): void
  (e: 'next'): void
}>()

interface TouchPoint {
  clientX: number
  clientY: number
}
interface TouchLikeEvent {
  touches?: ArrayLike<TouchPoint>
  changedTouches?: ArrayLike<TouchPoint>
}

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日']

function prevDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(y, m - 1, d - 1)
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`
}

interface Cell {
  key: string
  day: number
  inMonth: boolean
  label: string
  subLabel: string
  highlight: boolean
  todo: number
  todoDone: number
  note: number
  allDone: boolean
  cls: string
}

interface Panel {
  ym: string
  weeks: Cell[][]
}

function buildWeeks(year: number, month: number): Cell[][] {
  const ym = `${year}-${pad2(month)}`
  return monthGrid(year, month).map((week) =>
    week.map((key) => {
      const inMonth = key.slice(0, 7) === ym
      if (!inMonth) {
        return {
          key,
          day: Number(key.slice(8)),
          inMonth: false,
          label: '',
          subLabel: '',
          highlight: false,
          todo: 0,
          todoDone: 0,
          note: 0,
          allDone: false,
          cls: '',
        }
      }
      const mark = dayMark(key)
      let label = ''
      if (mark.type === 'holiday') {
        const pm = dayMark(prevDate(key))
        label = pm.type === 'holiday' && pm.name === mark.name ? '休' : mark.name
      } else if (mark.type === 'workday') {
        label = '班'
      }
      let subLabel = ''
      let highlight = false
      if (!label) {
        const lunar = lunarLabel(key)
        if (lunar) {
          subLabel = lunar.text
          highlight = lunar.highlight
        }
      }
      const c = props.counts[key]
      const todo = c?.todo ?? 0
      const todoDone = c?.done ?? 0
      const note = c?.note ?? 0
      const allDone = todo > 0 && todoDone === todo
      const cls = [
        mark.type === 'weekend' ? 'weekend' : '',
        mark.type === 'holiday' ? 'holiday' : '',
        mark.type === 'workday' ? 'workday' : '',
        key === props.today ? 'today' : '',
        key === props.selectedDate ? 'selected' : '',
      ]
        .filter(Boolean)
        .join(' ')
      return {
        key,
        day: Number(key.slice(8)),
        inMonth: true,
        label,
        subLabel,
        highlight,
        todo,
        todoDone,
        note,
        allDone,
        cls,
      }
    }),
  )
}

const panels = computed<Panel[]>(() => {
  const prev = shiftMonth(props.year, props.month, -1)
  const next = shiftMonth(props.year, props.month, 1)
  const list = [
    { year: prev.year, month: prev.month },
    { year: props.year, month: props.month },
    { year: next.year, month: next.month },
  ]
  return list.map(({ year, month }) => ({
    ym: `${year}-${pad2(month)}`,
    weeks: buildWeeks(year, month),
  }))
})

const offset = ref(0)
const animating = ref(false)
const slide = ref<'prev' | 'center' | 'next'>('center')
let startX = 0
let startY = 0
let startT = 0
let tracking = false
let dragMode: 'none' | 'h' | 'v' = 'none'
let swipedAt = 0
let finishTimer: ReturnType<typeof setTimeout> | undefined

const trackStyle = computed(() => {
  if (slide.value === 'next') return { transform: 'translateX(-66.6667%)' }
  if (slide.value === 'prev') return { transform: 'translateX(0%)' }
  return { transform: `translateX(calc(-33.3333% + ${offset.value}px))` }
})

function onTouchStart(e: TouchLikeEvent) {
  if (animating.value) return
  const t = e.touches?.[0]
  if (!t) return
  startX = t.clientX
  startY = t.clientY
  startT = Date.now()
  tracking = true
  dragMode = 'none'
  slide.value = 'center'
  offset.value = 0
}

function onTouchMove(e: TouchLikeEvent) {
  if (!tracking) return
  const t = e.touches?.[0]
  if (!t) return
  const dx = t.clientX - startX
  const dy = t.clientY - startY
  if (dragMode === 'none') {
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return
    dragMode = Math.abs(dx) >= Math.abs(dy) * 1.2 ? 'h' : 'v'
  }
  if (dragMode !== 'h') return
  offset.value = dx
}

function finishSwipe(commit: boolean) {
  if (!tracking) return
  tracking = false
  if (dragMode !== 'h') {
    dragMode = 'none'
    offset.value = 0
    return
  }
  const dx = offset.value
  const dt = Math.max(1, Date.now() - startT)
  const fast = Math.abs(dx) / dt > 0.45 && Math.abs(dx) > 24
  const far = Math.abs(dx) > 48
  const dir: 'prev' | 'next' | null = commit && (far || fast) ? (dx < 0 ? 'next' : 'prev') : null
  swipedAt = Date.now()
  animating.value = true
  if (finishTimer !== undefined) clearTimeout(finishTimer)
  if (!dir) {
    slide.value = 'center'
    offset.value = 0
    finishTimer = setTimeout(() => {
      animating.value = false
      dragMode = 'none'
    }, 300)
    return
  }
  slide.value = dir
  offset.value = 0
  finishTimer = setTimeout(() => {
    if (dir === 'next') emit('next')
    else emit('prev')
    slide.value = 'center'
    animating.value = false
    offset.value = 0
    dragMode = 'none'
  }, 300)
}

function onTouchEnd() {
  finishSwipe(true)
}

function onTouchCancel() {
  finishSwipe(false)
}

function onCellClick(cell: Cell) {
  if (Date.now() - swipedAt < 350) return
  emit('select', cell.key)
}

onUnmounted(() => {
  if (finishTimer !== undefined) clearTimeout(finishTimer)
})
</script>

<template>
  <view class="calendar">
    <view class="week-head">
      <view v-for="w in WEEKDAYS" :key="w" class="week-head-cell">{{ w }}</view>
    </view>
    <view
      class="calendar-viewport"
      @touchstart="onTouchStart"
      @touchmove="onTouchMove"
      @touchend="onTouchEnd"
      @touchcancel="onTouchCancel"
    >
      <view class="cal-track" :class="{ animating }" :style="trackStyle">
        <view v-for="panel in panels" :key="panel.ym" class="cal-panel">
          <view v-for="(week, wi) in panel.weeks" :key="wi" class="week-row">
            <view
              v-for="cell in week"
              :key="cell.key"
              class="cell"
              :class="[cell.cls, { out: !cell.inMonth }]"
              @click="onCellClick(cell)"
            >
              <image
                v-if="cell.allDone"
                class="crown"
                :src="DONE_ICON_SRC[doneIcon]"
                mode="aspectFit"
              />
              <text class="day">{{ cell.day }}</text>
              <text v-if="cell.label" class="mark">{{ cell.label }}</text>
              <text v-else class="sub" :class="{ highlight: cell.highlight }">
                {{ cell.subLabel }}
              </text>
              <view v-if="cell.todo > cell.todoDone || cell.note > 0" class="dots">
                <text
                  v-if="cell.todo > cell.todoDone"
                  class="cnt todo"
                  :class="{ frac: cell.todoDone > 0 }"
                >
                  {{ cell.todoDone > 0 ? cell.todoDone + '/' + cell.todo : cell.todo }}
                </text>
                <text v-if="cell.note > 0" class="cnt note">{{ cell.note }}</text>
              </view>
            </view>
          </view>
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.calendar {
  background: var(--card);
  border-radius: 24rpx;
  padding: 14rpx 10rpx 16rpx;
  box-shadow: var(--shadow);
  border: 2rpx solid var(--line);
  overflow: hidden;
}
.week-head {
  display: flex;
  padding-bottom: 8rpx;
}
.week-head-cell {
  flex: 1;
  text-align: center;
  font-size: var(--fs-small);
  color: var(--muted);
}
.calendar-viewport {
  overflow: hidden;
  touch-action: pan-y;
}
.cal-track {
  display: flex;
  width: 300%;
  align-items: flex-start;
  will-change: transform;
}
.cal-track.animating {
  transition: transform 0.28s cubic-bezier(0.22, 0.61, 0.36, 1);
}
.cal-panel {
  width: 33.3333%;
  flex: none;
}
.week-row {
  display: flex;
}
.cell {
  flex: 1;
  min-width: 0;
  position: relative;
  margin: 3rpx;
  border-radius: 16rpx;
  padding: 10rpx 10rpx 28rpx;
  min-height: 108rpx;
  border: 2rpx solid transparent;
  text-align: left;
}
.cell.out {
  opacity: 0.28;
}
.cell.weekend .day {
  color: #d08a6a;
}
.cell.holiday {
  background: var(--holiday-bg);
  border-color: var(--holiday-line);
}
.cell.holiday .day {
  color: var(--holiday-ink);
}
.cell.workday {
  background: var(--work-bg);
  border-color: var(--work-line);
}
.cell.workday .day {
  color: var(--work-ink);
}
.cell.today {
  background: var(--mint);
}
.cell.selected {
  border-color: var(--mint-deep);
}
.day {
  display: block;
  font-size: var(--fs-cal-day);
  font-weight: 600;
  line-height: 1.2;
}
.crown {
  position: absolute;
  right: 2rpx;
  top: 2rpx;
  width: 26rpx;
  height: 26rpx;
  transform: rotate(18deg);
  pointer-events: none;
}
.sub,
.mark {
  position: absolute;
  left: 10rpx;
  bottom: 4rpx;
  max-width: 56%;
  font-size: var(--fs-cal-sub);
  line-height: 1.2;
  color: var(--muted);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.mark {
  color: var(--holiday-ink);
  font-weight: 600;
}
.cell.workday .mark {
  color: var(--work-ink);
}
.sub.highlight {
  color: var(--mint-ink);
  font-weight: 600;
}
.cell.weekend .sub {
  color: #c48787;
  font-weight: 600;
}
.cell.weekend .sub.highlight {
  color: #c05f4a;
}
.dots {
  position: absolute;
  right: 4rpx;
  bottom: 4rpx;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2rpx;
}
.cnt {
  min-width: 26rpx;
  height: 26rpx;
  padding: 0 4rpx;
  border-radius: 999rpx;
  font-size: var(--fs-cal-sub);
  line-height: 26rpx;
  text-align: center;
  font-weight: 700;
  border: 1rpx solid transparent;
}
.cnt.todo {
  background: #ecf5d8;
  color: #557426;
  border-color: #c9dfa1;
}
.cnt.todo.frac {
  padding: 0 6rpx;
}
.cnt.note {
  background: #ffe6cc;
  color: #b35c10;
  border-color: #ffc999;
}
</style>

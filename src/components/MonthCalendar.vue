<script setup lang="ts">
import { computed } from 'vue'
import { monthGrid, type KindCounts } from '../lib/calendar'
import { dayMark } from '../lib/holidays'
import { lunarLabel } from '../lib/lunar'
import { pad2 } from '../lib/date'

const props = defineProps<{
  year: number
  month: number
  today: string
  selectedDate: string
  counts: Record<string, KindCounts>
}>()

const emit = defineEmits<{ (e: 'select', date: string): void }>()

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
  total: number
  cls: string
}

const weeks = computed<Cell[][]>(() => {
  const ym = `${props.year}-${pad2(props.month)}`
  return monthGrid(props.year, props.month).map((week) =>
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
          total: 0,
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
      const total = c ? c.todo + c.note : 0
      const cls = [
        mark.type === 'weekend' ? 'weekend' : '',
        mark.type === 'holiday' ? 'holiday' : '',
        mark.type === 'workday' ? 'workday' : '',
        key === props.today ? 'today' : '',
        key === props.selectedDate ? 'selected' : '',
      ]
        .filter(Boolean)
        .join(' ')
      return { key, day: Number(key.slice(8)), inMonth: true, label, subLabel, highlight, total, cls }
    }),
  )
})
</script>

<template>
  <view class="calendar">
    <view class="week-head">
      <view v-for="w in WEEKDAYS" :key="w" class="week-head-cell">{{ w }}</view>
    </view>
    <view v-for="(week, wi) in weeks" :key="wi" class="week-row">
      <view
        v-for="cell in week"
        :key="cell.key"
        class="cell"
        :class="[cell.cls, { out: !cell.inMonth }]"
        @click="emit('select', cell.key)"
      >
        <view class="day-line">
          <text class="day">{{ cell.day }}</text>
          <text v-if="cell.total > 0" class="count">{{ cell.total }}</text>
        </view>
        <text v-if="cell.label" class="mark">{{ cell.label }}</text>
        <text
          v-else
          class="sub"
          :class="{ highlight: cell.highlight, hl: !!cell.subLabel && !cell.highlight }"
        >
          {{ cell.subLabel || ' ' }}
        </text>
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
}
.week-head {
  display: flex;
  padding-bottom: 8rpx;
}
.week-head-cell {
  flex: 1;
  text-align: center;
  font-size: 24rpx;
  color: var(--muted);
}
.week-row {
  display: flex;
}
.cell {
  flex: 1;
  min-width: 0;
  margin: 3rpx;
  border-radius: 16rpx;
  padding: 8rpx 2rpx 6rpx;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  min-height: 108rpx;
  border: 2rpx solid transparent;
  position: relative;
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
.day-line {
  display: flex;
  align-items: center;
  gap: 4rpx;
}
.day {
  font-size: 32rpx;
  font-weight: 600;
  line-height: 1.2;
}
.count {
  min-width: 26rpx;
  height: 26rpx;
  padding: 0 5rpx;
  border-radius: 999rpx;
  background: var(--mint-deep);
  color: #fff;
  font-size: 18rpx;
  line-height: 26rpx;
  text-align: center;
}
.sub,
.mark {
  margin-top: 2rpx;
  font-size: 20rpx;
  line-height: 1.2;
  color: var(--muted);
  max-width: 100%;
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
}
</style>

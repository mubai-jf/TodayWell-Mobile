<script setup lang="ts">
import { computed } from 'vue'
import type { Entry } from '../types'
import { dayMark } from '../lib/holidays'
import { lunarLabel } from '../lib/lunar'
import { overdueSourceLabel, reminderLabel } from '../lib/todos'

const props = defineProps<{
  date: string
  today: string
  dayEntries: Entry[]
  overdueTodos: Entry[]
}>()

const emit = defineEmits<{
  (e: 'toggle', entry: Entry): void
  (e: 'edit', entry: Entry): void
  (e: 'add', kind: 'todo' | 'note'): void
}>()

const WEEK = ['日', '一', '二', '三', '四', '五', '六']

const dateTitle = computed(() => {
  const [y, m, d] = props.date.split('-').map(Number)
  const wd = WEEK[new Date(y, m - 1, d).getDay()]
  return `${m}月${d}日 星期${wd}`
})

const holidayTag = computed(() => {
  const mark = dayMark(props.date)
  if (mark.type === 'holiday') return { text: mark.name, cls: 'hol' }
  if (mark.type === 'workday') return { text: '调休补班', cls: 'over' }
  return null
})

const lunarText = computed(() => {
  if (holidayTag.value) return ''
  const l = lunarLabel(props.date)
  return l ? l.text : ''
})

const displayOverdue = computed<Entry[]>(() => {
  if (props.date === props.today) return props.overdueTodos
  if (props.date < props.today) {
    return props.dayEntries.filter((e) => e.kind === 'todo' && e.done_at === null)
  }
  return []
})

const overdueIds = computed(() => new Set(displayOverdue.value.map((e) => e.id)))

const pendingTodos = computed(() =>
  props.dayEntries.filter(
    (e) => e.kind === 'todo' && e.done_at === null && !overdueIds.value.has(e.id),
  ),
)

const doneTodos = computed(() =>
  props.dayEntries.filter((e) => e.kind === 'todo' && e.done_at !== null),
)

const notes = computed(() => props.dayEntries.filter((e) => e.kind === 'note'))

const isEmpty = computed(
  () => props.dayEntries.length === 0 && displayOverdue.value.length === 0,
)
</script>

<template>
  <view class="day-panel">
    <view class="panel-head">
      <view class="title-line">
        <text class="h3">{{ dateTitle }}</text>
        <text v-if="holidayTag" class="tag" :class="holidayTag.cls">{{ holidayTag.text }}</text>
        <text v-else-if="lunarText" class="lunar">{{ lunarText }}</text>
      </view>
      <text class="hint">{{ date === today ? '今天' : '已选' }}</text>
    </view>

    <view v-if="displayOverdue.length > 0" class="group">
      <view class="group-title">
        逾期待办 <text class="g-count">{{ displayOverdue.length }}</text>
        <text class="group-sub">未完成会带到今天</text>
      </view>
      <view v-for="e in displayOverdue" :key="e.id" class="item">
        <view class="chk" @click="emit('toggle', e)" />
        <view class="item-body" @click="emit('edit', e)">
          <text class="t">{{ e.title }}</text>
          <view class="meta-line">
            <text class="tag over">{{ overdueSourceLabel(e.date, today, e.time) }}</text>
            <text v-if="e.reminder_at !== null" class="remind-tag">
              🔔 {{ reminderLabel(e.reminder_at, e.date) }}
            </text>
          </view>
        </view>
      </view>
    </view>

    <view v-if="pendingTodos.length > 0" class="group">
      <view class="group-title">
        待办 <text class="g-count">{{ pendingTodos.length }}</text>
      </view>
      <view v-for="e in pendingTodos" :key="e.id" class="item">
        <view class="chk" @click="emit('toggle', e)" />
        <view class="item-body" @click="emit('edit', e)">
          <text class="t">{{ e.title }}</text>
          <view v-if="e.time || e.reminder_at !== null" class="meta-line">
            <text v-if="e.time" class="tag">{{ e.time }}</text>
            <text v-if="e.reminder_at !== null" class="remind-tag">
              🔔 {{ reminderLabel(e.reminder_at, e.date) }}
            </text>
          </view>
        </view>
      </view>
    </view>

    <view v-if="doneTodos.length > 0" class="group">
      <view class="group-title">
        已完成 <text class="g-count">{{ doneTodos.length }}</text>
      </view>
      <view v-for="e in doneTodos" :key="e.id" class="item done">
        <view class="chk on" @click="emit('toggle', e)">
          <text class="chk-mark">✓</text>
        </view>
        <view class="item-body" @click="emit('edit', e)">
          <text class="t">{{ e.title }}</text>
          <view v-if="e.reminder_at !== null" class="meta-line">
            <text class="remind-tag">🔔 {{ reminderLabel(e.reminder_at, e.date) }}</text>
          </view>
        </view>
      </view>
    </view>

    <view v-if="notes.length > 0" class="group">
      <view class="group-title">
        备注 <text class="g-count">{{ notes.length }}</text>
      </view>
      <view v-for="e in notes" :key="e.id" class="note" @click="emit('edit', e)">
        <text class="note-text">{{ e.content }}</text>
      </view>
    </view>

    <view v-if="isEmpty" class="empty">这一天还没有记录，点下面记下第一条吧</view>

    <view class="panel-actions">
      <view class="pill p-todo" @click="emit('add', 'todo')">＋ 待办</view>
      <view class="pill p-note" @click="emit('add', 'note')">＋ 备注</view>
    </view>
  </view>
</template>

<style scoped>
.day-panel {
  background: var(--card);
  border-radius: 24rpx;
  border: 2rpx solid var(--line);
  box-shadow: var(--shadow);
  padding: 26rpx 26rpx 28rpx;
  margin-top: 20rpx;
}
.panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10rpx;
}
.title-line {
  display: flex;
  align-items: center;
  gap: 10rpx;
  flex-wrap: wrap;
}
.h3 {
  font-size: var(--fs-heading);
  font-weight: 700;
}
.hint {
  font-size: var(--fs-small);
  color: var(--muted);
}
.lunar {
  font-size: var(--fs-small);
  color: var(--muted);
}
.tag {
  font-size: var(--fs-tiny);
  padding: 2rpx 12rpx;
  border-radius: 999rpx;
  background: #f4efe4;
  color: #8b8574;
}
.tag.hol {
  background: var(--holiday-bg);
  color: var(--holiday-ink);
}
.tag.over {
  background: var(--work-bg);
  color: var(--work-ink);
}
.group {
  margin-top: 22rpx;
}
.group-title {
  font-size: var(--fs-small);
  font-weight: 600;
  color: #7d7a70;
  margin-bottom: 8rpx;
  display: flex;
  align-items: center;
  gap: 10rpx;
}
.g-count {
  min-width: 32rpx;
  height: 32rpx;
  line-height: 32rpx;
  text-align: center;
  border-radius: 999rpx;
  background: #f4efe4;
  color: #8b8574;
  font-size: var(--fs-tiny);
  padding: 0 8rpx;
}
.group-sub {
  font-size: var(--fs-tiny);
  font-weight: 400;
  color: var(--muted);
}
.item {
  display: flex;
  align-items: flex-start;
  gap: 18rpx;
  padding: 16rpx 6rpx;
  border-radius: 16rpx;
}
.item:active {
  background: #fffaf1;
}
.chk {
  position: relative;
  flex: none;
  width: 40rpx;
  height: 40rpx;
  margin-top: 4rpx;
  border-radius: 50%;
  border: 3rpx solid #d8cdb8;
  background: #fff;
  display: flex;
  align-items: center;
  justify-content: center;
}
/* 扩大完成按钮的点击热区（圆圈仍为 40rpx）：四周外扩撑满整行高度、右侧盖住与文字间的空隙，
   小屏上点偏时仍算点完成，不会落到旁边打开编辑 */
.chk::after {
  content: '';
  position: absolute;
  top: -20rpx;
  right: -18rpx;
  bottom: -16rpx;
  left: -16rpx;
}
.chk.on {
  background: var(--mint-deep);
  border-color: var(--mint-deep);
}
.chk-mark {
  color: #fff;
  font-size: 26rpx;
  line-height: 1;
}
.item-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6rpx;
}
.t {
  font-size: var(--fs-body);
  word-break: break-all;
}
.item.done .t {
  color: #b9b4a6;
  text-decoration: line-through;
}
.item.done .chk {
  background: var(--mint-deep);
  border-color: var(--mint-deep);
}
.meta-line {
  display: flex;
  align-items: center;
  gap: 10rpx;
  flex-wrap: wrap;
}
.remind-tag {
  font-size: var(--fs-tiny);
  color: #b08a3e;
}
.note {
  background: #fffaf1;
  border: 2rpx solid #f4ecdc;
  border-radius: 16rpx;
  padding: 18rpx 20rpx;
  margin-top: 10rpx;
}
.note-text {
  font-size: var(--fs-body);
  white-space: pre-wrap;
  word-break: break-all;
  line-height: 1.6;
}
.empty {
  padding: 40rpx 0 24rpx;
  text-align: center;
  color: var(--muted);
  font-size: var(--fs-small);
}
.panel-actions {
  display: flex;
  gap: 20rpx;
  margin-top: 26rpx;
}
.panel-actions .pill {
  flex: 1;
}
</style>

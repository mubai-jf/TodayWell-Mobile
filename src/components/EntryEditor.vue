<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import type { Entry, EntryPatch, Title } from '../types'
import { pad2 } from '../lib/date'
import { lockPageScroll, unlockPageScroll } from '../lib/scrollLock'
import { repo } from '../services/repo'
import { scheduleReminderNotification } from '../services/notifier'

const props = defineProps<{
  kind: 'todo' | 'note'
  date: string
  entry: Entry | null
}>()

const emit = defineEmits<{
  (
    e: 'saved',
    info: { entry: Entry; created: boolean; leveledUp: boolean; newTitles: Title[] },
  ): void
  (e: 'deleted'): void
  (e: 'close'): void
}>()

const ERRORS: Record<string, string> = {
  TITLE_REQUIRED: '请填写待办内容',
  TITLE_TOO_LONG: '内容太长了（最多 200 字）',
  CONTENT_REQUIRED: '写点什么再保存吧',
  CONTENT_TOO_LONG: '内容太长了（最多 2000 字）',
  INVALID_DATE: '日期不正确',
  INVALID_TIME: '时刻不正确',
  ENTRY_NOT_FOUND: '这条记录已经不存在了',
}

onMounted(() => {
  lockPageScroll()
})

onUnmounted(() => {
  unlockPageScroll()
})

function mapError(e: unknown): string {
  const code = e instanceof Error ? e.message : String(e)
  return ERRORS[code] ?? `保存失败：${code}`
}

function defaultReminderMs(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map(Number)
  return new Date(y, m - 1, d, 9, 0, 0, 0).getTime()
}

function toLocalParts(ms: number): { date: string; time: string } {
  const d = new Date(ms)
  return {
    date: `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`,
    time: `${pad2(d.getHours())}:${pad2(d.getMinutes())}`,
  }
}

function currentTime(): string {
  const now = new Date()
  return `${pad2(now.getHours())}:${pad2(now.getMinutes())}`
}

const title = ref(props.entry?.title ?? '')
const content = ref(props.entry?.content ?? '')
const date = ref(props.entry?.date ?? props.date)
const timeVal = ref(props.entry?.time ?? '')

const reminderOn = ref(props.entry ? props.entry.reminder_at !== null : false)
const initialReminder =
  props.entry?.reminder_at != null
    ? toLocalParts(props.entry.reminder_at)
    : toLocalParts(defaultReminderMs(props.date))
const reminderDate = ref(initialReminder.date)
const reminderTime = ref(initialReminder.time)
const reminderTouched = ref(false)

watch([reminderDate, reminderTime], () => {
  reminderTouched.value = true
})

const error = ref('')

const doneAtLabel = computed(() => {
  const ms = props.entry?.done_at
  if (!ms) return ''
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`
})

function onDateChange(e: { detail: { value: string } }) {
  date.value = e.detail.value
}
function onTimeChange(e: { detail: { value: string } }) {
  timeVal.value = e.detail.value
}
function onReminderDateChange(e: { detail: { value: string } }) {
  reminderDate.value = e.detail.value
}
function onReminderTimeChange(e: { detail: { value: string } }) {
  reminderTime.value = e.detail.value
}

function toggleReminder() {
  const turningOn = !reminderOn.value
  reminderOn.value = turningOn
  reminderTouched.value = true
  if (turningOn) {
    reminderDate.value = date.value
    reminderTime.value = timeVal.value || currentTime()
  }
}

function save() {
  error.value = ''
  try {
    if (props.kind === 'todo') {
      const t = title.value.trim()
      if (!t) {
        error.value = '请填写待办内容'
        return
      }
      let reminderAt: number | null = null
      if (reminderOn.value) {
        const [ry, rm, rd] = reminderDate.value.split('-').map(Number)
        const [hh, mm] = (reminderTime.value || '09:00').split(':').map(Number)
        reminderAt = new Date(ry, rm - 1, rd, hh || 0, mm || 0, 0, 0).getTime()
        if (Number.isNaN(reminderAt)) {
          error.value = '提醒时间不正确'
          return
        }
      }
      if (props.entry) {
        const patch: EntryPatch = {
          date: date.value,
          time: timeVal.value || null,
          title: t,
        }
        if (!props.entry || reminderAt !== props.entry.reminder_at || reminderTouched.value) {
          patch.reminder_at = reminderAt
        }
        const saved = repo.update(props.entry.id, patch)
        scheduleReminderNotification(saved)
        emit('saved', { entry: saved, created: false, leveledUp: false, newTitles: [] })
      } else {
        const res = repo.create({
          kind: 'todo',
          date: date.value,
          time: timeVal.value || null,
          title: t,
          reminder_at: reminderAt,
        })
        scheduleReminderNotification(res.entry)
        emit('saved', {
          entry: res.entry,
          created: true,
          leveledUp: res.leveledUp,
          newTitles: res.newTitles,
        })
      }
    } else {
      const text = content.value
      if (!text.trim()) {
        error.value = '写点什么再保存吧'
        return
      }
      if (props.entry) {
        const saved = repo.update(props.entry.id, { content: text })
        emit('saved', { entry: saved, created: false, leveledUp: false, newTitles: [] })
      } else {
        const res = repo.create({ kind: 'note', date: props.date, content: text })
        emit('saved', {
          entry: res.entry,
          created: true,
          leveledUp: res.leveledUp,
          newTitles: res.newTitles,
        })
      }
    }
    emit('close')
  } catch (e) {
    error.value = mapError(e)
  }
}

function remove() {
  if (!props.entry) return
  uni.showModal({
    title: '删除',
    content: props.kind === 'todo' ? '确定删除这条待办吗？' : '确定删除这条备注吗？',
    confirmText: '删除',
    success: (res) => {
      if (!res.confirm) return
      try {
        repo.remove(props.entry!.id)
        emit('deleted')
        emit('close')
      } catch (e) {
        error.value = mapError(e)
      }
    },
  })
}
</script>

<template>
  <view class="modal-mask">
    <view class="modal-backdrop" @click="emit('close')" />
    <view class="modal-card">
      <view class="head-row">
        <text class="h3">
          {{ kind === 'todo' ? (entry ? '编辑待办' : '新建待办') : entry ? '编辑备注' : '新建备注' }}
        </text>
      </view>

      <template v-if="kind === 'todo'">
        <view class="field">
          <view class="field-label-row">
            <text>内容</text>
            <text class="char-count">{{ title.length }}/200</text>
          </view>
          <textarea
            v-model="title"
            class="input title-area"
            maxlength="200"
            placeholder="要做什么？"
            auto-height
          />
        </view>

        <view class="row2">
          <view class="field">
            <text class="label">计划完成日期</text>
            <picker mode="date" :value="date" @change="onDateChange">
              <view class="picker-box">{{ date }}</view>
            </picker>
          </view>
          <view class="field">
            <text class="label">计划完成时刻（可选）</text>
            <view class="time-picker-wrap">
              <picker class="time-picker" mode="time" :value="timeVal || currentTime()" @change="onTimeChange">
                <view class="picker-box" :class="{ placeholder: !timeVal }">
                  {{ timeVal || '不设时刻' }}
                </view>
              </picker>
              <view v-if="timeVal" class="clear-time" @click="timeVal = ''">×</view>
            </view>
          </view>
        </view>

        <view v-if="doneAtLabel" class="done-info">
          <text class="done-check">✓</text>
          <text>完成时间：{{ doneAtLabel }}</text>
        </view>

        <view class="field">
          <view class="field-head">
            <text class="label">到点提醒</text>
            <view class="switch" :class="{ on: reminderOn }" @click="toggleReminder" />
          </view>
          <view v-if="reminderOn" class="row2 rem-row2">
            <view class="field inner-field">
              <text class="label">提醒日期</text>
              <picker mode="date" :value="reminderDate" @change="onReminderDateChange">
                <view class="picker-box">{{ reminderDate }}</view>
              </picker>
            </view>
            <view class="field inner-field">
              <text class="label">提醒时间</text>
              <picker mode="time" :value="reminderTime" @change="onReminderTimeChange">
                <view class="picker-box">{{ reminderTime }}</view>
              </picker>
            </view>
          </view>
          <text v-if="reminderOn" class="tip">应用打开期间到点会弹出提醒</text>
        </view>
      </template>

      <template v-else>
        <view class="field">
          <view class="field-label-row">
            <text>内容</text>
            <text class="char-count">{{ content.length }}/2000</text>
          </view>
          <textarea
            v-model="content"
            class="input textarea"
            maxlength="2000"
            placeholder="记一点随想…"
            auto-height
          />
        </view>
      </template>

      <text v-if="error" class="error">{{ error }}</text>

      <view class="btnrow">
        <view v-if="entry" class="pill ghost danger" @click="remove">删除</view>
        <view class="spacer" />
        <view class="pill ghost" @click="emit('close')">取消</view>
        <view class="pill" :class="kind === 'todo' ? 'p-todo' : 'p-note'" @click="save">
          保存
        </view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.head-row {
  margin-bottom: 24rpx;
}
.h3 {
  font-size: var(--fs-heading);
  font-weight: 700;
}
.field {
  margin-bottom: 24rpx;
}
.field-label-row,
.field-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10rpx;
}
.label {
  display: block;
  font-size: var(--fs-small);
  color: #7d7a70;
  margin-bottom: 10rpx;
}
.field-head .label {
  margin-bottom: 0;
}
.char-count {
  font-size: var(--fs-tiny);
  color: var(--muted);
}
.input {
  width: 100%;
  border: 2rpx solid var(--line);
  border-radius: 16rpx;
  background: #fffdf9;
  padding: 18rpx 20rpx;
  font-size: var(--fs-body);
  line-height: 1.5;
  color: var(--ink);
}
.title-area {
  min-height: 110rpx;
}
.textarea {
  min-height: 220rpx;
}
.row2 {
  display: flex;
  gap: 20rpx;
}
.row2 > .field {
  flex: 1;
  min-width: 0;
}
.rem-row2 {
  margin-top: 8rpx;
}
.inner-field {
  margin-bottom: 0;
}
.picker-box {
  border: 2rpx solid var(--line);
  border-radius: 14rpx;
  background: #fffdf9;
  padding: 14rpx 18rpx;
  font-size: var(--fs-body);
  color: var(--ink);
  text-align: center;
}
.time-picker-wrap {
  display: flex;
  align-items: center;
  gap: 10rpx;
}
.time-picker {
  flex: 1;
  min-width: 0;
}
.picker-box.placeholder {
  color: var(--muted);
}
.clear-time {
  flex: none;
  width: 40rpx;
  height: 40rpx;
  border-radius: 50%;
  background: #f1ebdd;
  color: #8b8574;
  font-size: 28rpx;
  line-height: 38rpx;
  text-align: center;
}
.switch {
  flex: none;
  width: 76rpx;
  height: 42rpx;
  border-radius: 999rpx;
  background: #e6dfd0;
  position: relative;
  transition: background 0.15s;
}
.switch::after {
  content: '';
  position: absolute;
  top: 4rpx;
  left: 4rpx;
  width: 34rpx;
  height: 34rpx;
  border-radius: 50%;
  background: #fff;
  transition: left 0.15s;
}
.switch.on {
  background: var(--mint-deep);
}
.switch.on::after {
  left: 38rpx;
}
.done-info {
  display: flex;
  align-items: center;
  gap: 8rpx;
  font-size: var(--fs-small);
  color: var(--muted);
  margin-bottom: 20rpx;
}
.done-check {
  color: var(--mint-ink);
  font-weight: 700;
}
.tip {
  display: block;
  margin-top: 8rpx;
  font-size: var(--fs-tiny);
  color: var(--muted);
}
.error {
  display: block;
  color: #c06262;
  font-size: var(--fs-small);
  margin-bottom: 16rpx;
}
.btnrow {
  display: flex;
  align-items: center;
  gap: 16rpx;
  margin-top: 12rpx;
}
.spacer {
  flex: 1;
}
</style>

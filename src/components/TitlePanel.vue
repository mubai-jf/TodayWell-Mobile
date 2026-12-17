<script setup lang="ts">
import { computed, onMounted, onUnmounted } from 'vue'
import type { ProfileState } from '../types'
import { lockPageScroll, unlockPageScroll } from '../lib/scrollLock'

const props = defineProps<{ profile: ProfileState }>()
const emit = defineEmits<{
  (e: 'close'): void
  (e: 'select', titleId: string): void
}>()

onMounted(() => {
  lockPageScroll()
})

onUnmounted(() => {
  unlockPageScroll()
})

const p = computed(() => props.profile)
const titleName = computed(
  () => p.value.titles.find((t) => t.id === p.value.current_title_id)?.name ?? '小芽芽',
)
const progress = computed(() => {
  const v = p.value
  if (v.is_max_level) return 1
  const span = v.next_level_xp - v.level_start_xp
  if (span <= 0) return 1
  return Math.min(1, Math.max(0, (v.xp - v.level_start_xp) / span))
})
const ratio = computed(() => `${Math.round(progress.value * 100)}%`)
const quotaExhausted = computed(() => p.value.weekly_done_count >= p.value.weekly_limit)
const remainXp = computed(() => {
  if (p.value.is_max_level) return 0
  return Math.max(0, p.value.next_level_xp - p.value.xp)
})

function isUnlocked(id: string): boolean {
  return p.value.unlocked_title_ids.includes(id)
}

function pick(id: string) {
  if (!isUnlocked(id)) return
  emit('select', id)
}
</script>

<template>
  <view class="modal-mask">
    <view class="modal-backdrop" @click="emit('close')" />
    <view class="modal-card">
      <view class="lvhead">
        <text class="big">Lv.{{ p.level }} {{ titleName }}</text>
        <text class="small">总经验 {{ p.xp }}</text>
      </view>
      <view class="barwrap"><view class="barfill" :style="{ width: ratio }" /></view>
      <view class="lvhead sub">
        <text>Lv.{{ p.level }} {{ titleName }}</text>
        <text v-if="p.is_max_level">已满级</text>
        <text v-else>Lv.{{ p.level + 1 }} 还需 {{ remainXp }} 经验</text>
      </view>

      <view class="quota" :class="{ done: quotaExhausted }">
        <view class="quota-line">
          本周已完成待办计经验：{{ p.weekly_done_count }}/{{ p.weekly_limit }} 次
        </view>
        <view class="quota-rule">
          完成待办 +10 经验（每周最多 {{ p.weekly_limit }} 次）· 每日首次记录 +5 经验
        </view>
        <view v-if="quotaExhausted" class="quota-warn">
          本周经验额度已用完，待办仍可正常完成，下周继续计经验
        </view>
      </view>

      <view class="chips">
        <view
          v-for="t in p.titles"
          :key="t.id"
          class="chip"
          :class="{ locked: !isUnlocked(t.id), sel: t.id === p.current_title_id }"
          @click="pick(t.id)"
        >
          <text class="chip-name">{{ t.name }}</text>
          <text class="chip-lv">Lv.{{ t.min_level }}</text>
          <text v-if="!isUnlocked(t.id)" class="lk">🔒</text>
        </view>
      </view>

      <view class="btnrow">
        <view class="pill ghost" @click="emit('close')">关闭</view>
      </view>
    </view>
  </view>
</template>

<style scoped>
.lvhead {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  margin-bottom: 8rpx;
}
.lvhead .big {
  font-size: var(--fs-title);
  font-weight: 700;
}
.lvhead .small,
.lvhead.sub {
  font-size: var(--fs-small);
  color: var(--muted);
}
.barwrap {
  height: 18rpx;
  border-radius: 999rpx;
  background: #f2ede3;
  overflow: hidden;
  margin: 12rpx 0 8rpx;
}
.barfill {
  height: 100%;
  background: var(--mint-deep);
  border-radius: 999rpx;
}
.quota {
  margin-top: 20rpx;
  background: #fbf7ee;
  border: 2rpx solid var(--line);
  border-radius: 16rpx;
  padding: 18rpx 20rpx;
}
.quota-line {
  font-size: var(--fs-small);
  font-weight: 600;
}
.quota-rule {
  font-size: var(--fs-tiny);
  color: var(--muted);
  margin-top: 6rpx;
}
.quota-warn {
  margin-top: 8rpx;
  font-size: var(--fs-tiny);
  color: var(--work-ink);
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 14rpx;
  margin-top: 24rpx;
}
.chip {
  display: flex;
  align-items: center;
  gap: 8rpx;
  padding: 12rpx 20rpx;
  border-radius: 999rpx;
  background: #fff;
  border: 2rpx solid var(--line);
}
.chip.sel {
  background: var(--mint);
  border-color: var(--mint-deep);
}
.chip.locked {
  opacity: 0.45;
}
.chip-name {
  font-size: var(--fs-small);
  font-weight: 600;
}
.chip-lv {
  font-size: var(--fs-tiny);
  color: var(--muted);
}
.lk {
  font-size: var(--fs-tiny);
}
.btnrow {
  display: flex;
  justify-content: flex-end;
  margin-top: 28rpx;
}
</style>

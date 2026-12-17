<script setup lang="ts">
import { computed } from 'vue'
import type { ProfileState } from '../types'

const props = defineProps<{ profile: ProfileState }>()
const emit = defineEmits<{ (e: 'open'): void }>()

const titleName = computed(
  () => props.profile.titles.find((t) => t.id === props.profile.current_title_id)?.name ?? '小芽芽',
)

const progress = computed(() => {
  const p = props.profile
  if (p.is_max_level) return 1
  const span = p.next_level_xp - p.level_start_xp
  if (span <= 0) return 1
  return Math.min(1, Math.max(0, (p.xp - p.level_start_xp) / span))
})

const ratio = computed(() => `${Math.round(progress.value * 100)}%`)
</script>

<template>
  <view class="level" @click="emit('open')">
    <view class="lvl-dot">{{ profile.level }}</view>
    <view class="lvl-info">
      <view class="lvl-top">
        <text class="lvl-name">Lv.{{ profile.level }} {{ titleName }}</text>
        <text v-if="profile.is_max_level" class="max">已满级</text>
      </view>
      <view class="lvl-bar"><view class="lvl-bar-fill" :style="{ width: ratio }" /></view>
    </view>
  </view>
</template>

<style scoped>
.level {
  display: flex;
  align-items: center;
  gap: 14rpx;
  background: #fff;
  border: 2rpx solid var(--line);
  border-radius: 999rpx;
  padding: 8rpx 24rpx 8rpx 10rpx;
  box-shadow: var(--shadow);
}
.lvl-dot {
  width: 52rpx;
  height: 52rpx;
  border-radius: 50%;
  background: var(--mint);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 26rpx;
  font-weight: 700;
  color: #3e8c68;
}
.lvl-info {
  display: flex;
  flex-direction: column;
  gap: 6rpx;
}
.lvl-top {
  display: flex;
  align-items: center;
  gap: 8rpx;
}
.lvl-name {
  font-size: var(--fs-small);
  font-weight: 600;
}
.lvl-bar {
  width: 140rpx;
  height: 10rpx;
  border-radius: 999rpx;
  background: #efeade;
  overflow: hidden;
}
.lvl-bar-fill {
  height: 100%;
  background: var(--mint-deep);
  border-radius: 999rpx;
}
.max {
  font-size: var(--fs-tiny);
  color: var(--mint-ink);
  background: var(--mint);
  border-radius: 999rpx;
  padding: 0 8rpx;
}
</style>

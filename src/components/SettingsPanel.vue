<script setup lang="ts">
import { ref } from 'vue'
import { pad2 } from '../lib/date'
import { repo } from '../services/repo'

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'changed'): void
}>()

const exportText = ref('')
const importText = ref('')
const message = ref('')
const error = ref('')

function todayFileTag(): string {
  const d = new Date()
  return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}`
}

function generateExport() {
  error.value = ''
  try {
    exportText.value = JSON.stringify(repo.exportBackup(), null, 2)
    message.value = `已生成备份（${repo.listAllActive().length} 条记录）`
  } catch (e) {
    error.value = `生成失败：${e instanceof Error ? e.message : String(e)}`
  }
}

function copyExport() {
  if (!exportText.value) return
  uni.setClipboardData({
    data: exportText.value,
    success: () => {
      uni.showToast({ title: '已复制备份内容', icon: 'none' })
    },
  })
}

function downloadExport() {
  if (!exportText.value) return
  if (typeof document === 'undefined' || typeof URL === 'undefined') return
  const blob = new Blob([exportText.value], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `todaywell-backup-${todayFileTag()}.json`
  a.click()
  URL.revokeObjectURL(url)
}

function runImport() {
  error.value = ''
  message.value = ''
  let raw: unknown
  try {
    raw = JSON.parse(importText.value)
  } catch {
    error.value = '备份格式不正确，请粘贴完整的备份 JSON'
    return
  }
  try {
    const res = repo.importBackup(raw)
    message.value = `导入完成：新增 ${res.created} 条，更新 ${res.updated} 条，跳过 ${res.skipped} 条`
    importText.value = ''
    emit('changed')
  } catch (e) {
    const code = e instanceof Error ? e.message : String(e)
    error.value =
      code === 'INVALID_BACKUP'
        ? '备份格式不正确，请确认是今日事导出的备份文件'
        : `导入失败：${code}`
  }
}

function confirmImport() {
  if (!importText.value.trim()) {
    error.value = '请先粘贴备份 JSON'
    return
  }
  error.value = ''
  uni.showModal({
    title: '导入备份',
    content: '将按 id 合并条目并恢复等级经验，导入过程不会发放经验。确定导入吗？',
    confirmText: '导入',
    success: (res) => {
      if (res.confirm) runImport()
    },
  })
}
</script>

<template>
  <view class="modal-mask" @click.self="emit('close')">
    <view class="modal-card">
      <view class="head-row">
        <text class="h3">备份与设置</text>
        <view class="pill ghost small" @click="emit('close')">关闭</view>
      </view>

      <view class="section">
        <view class="section-title">导出备份</view>
        <text class="desc">包含全部未删除的条目、等级经验、当前称号与每日记录加分日期。</text>
        <view class="btn-row">
          <view class="pill" @click="generateExport">生成备份</view>
          <view v-if="exportText" class="pill" @click="copyExport">复制内容</view>
          <!-- #ifdef H5 -->
          <view v-if="exportText" class="pill" @click="downloadExport">下载文件</view>
          <!-- #endif -->
        </view>
        <textarea
          v-if="exportText"
          class="input json-area"
          :value="exportText"
          disabled
          maxlength="-1"
        />
      </view>

      <view class="section">
        <view class="section-title">导入备份</view>
        <text class="desc">把备份 JSON 粘贴到下面，导入不会重复发放经验。</text>
        <textarea
          v-model="importText"
          class="input json-area"
          placeholder="在这里粘贴备份 JSON…"
          maxlength="-1"
        />
        <view class="btn-row">
          <view class="pill" @click="confirmImport">导入备份</view>
        </view>
      </view>

      <text v-if="message" class="message">{{ message }}</text>
      <text v-if="error" class="error">{{ error }}</text>
    </view>
  </view>
</template>

<style scoped>
.head-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 12rpx;
}
.h3 {
  font-size: 36rpx;
  font-weight: 700;
}
.small {
  padding: 8rpx 22rpx;
  font-size: 24rpx;
}
.section {
  margin-top: 26rpx;
}
.section-title {
  font-size: 30rpx;
  font-weight: 600;
  margin-bottom: 8rpx;
}
.desc {
  display: block;
  font-size: 24rpx;
  color: var(--muted);
  margin-bottom: 14rpx;
}
.btn-row {
  display: flex;
  flex-wrap: wrap;
  gap: 14rpx;
  margin: 14rpx 0;
}
.btn-row .pill {
  padding: 10rpx 24rpx;
  font-size: 26rpx;
}
.input {
  width: 100%;
  border: 2rpx solid var(--line);
  border-radius: 16rpx;
  background: #fffdf9;
  padding: 16rpx 18rpx;
  font-size: 24rpx;
  line-height: 1.5;
  color: var(--ink);
}
.json-area {
  height: 220rpx;
}
.message {
  display: block;
  margin-top: 16rpx;
  font-size: 26rpx;
  color: var(--mint-ink);
}
.error {
  display: block;
  margin-top: 16rpx;
  font-size: 26rpx;
  color: #c06262;
}
</style>

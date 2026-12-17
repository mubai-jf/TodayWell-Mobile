<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { pad2 } from '../lib/date'
import { repo } from '../services/repo'
import { doneIcon, fontSize, setDoneIcon, setFontSize, type DoneIcon, type FontSize } from '../lib/prefs'
import { DONE_ICON_SRC } from '../lib/doneIcons'
import { lockPageScroll, unlockPageScroll } from '../lib/scrollLock'
import { isAppRuntime } from '../services/notifier'
import { listAppBackupNames, readAppBackupByName, saveAppBackup } from '../services/appBackup'
import {
  accountState,
  syncView,
  savedPassword,
  initCloud,
  translateCloudError,
  loginWithPhone,
  registerWithPhone,
  logoutCloud,
  setSyncEnabledCloud,
  syncNow,
  changePasswordCloud,
  isValidPhone,
  isValidPassword,
} from '../services/cloud'

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'changed'): void
}>()

const FONT_OPTIONS: { value: FontSize; label: string }[] = [
  { value: 'small', label: '小' },
  { value: 'medium', label: '中' },
  { value: 'large', label: '大' },
]
const DONE_ICONS: { value: DoneIcon; label: string }[] = [
  { value: 'crown', label: '王冠' },
  { value: 'hundred', label: '100 分打勾' },
  { value: 'sun', label: '小太阳' },
]

const exportText = ref('')
const importText = ref('')
const pickedFileName = ref('')
const helpOpen = ref<'' | 'export' | 'import'>('')
const message = ref('')
const error = ref('')
const isApp = isAppRuntime()
const appBackups = ref<string[]>([])
const appBackupsLoaded = ref(false)

const authOpen = ref(false)
const authMode = ref<'login' | 'register'>('login')
const authPhone = ref('')
const authPassword = ref('')
const authPwdVisible = ref(false)
const authError = ref('')
const authBusy = ref(false)
const pwdShown = ref(false)
const changePwdOpen = ref(false)
const newPwd = ref('')
const newPwdVisible = ref(false)
const pwdError = ref('')
const pwdBusy = ref(false)

initCloud()

onMounted(() => {
  lockPageScroll()
})

onUnmounted(() => {
  unlockPageScroll()
})

function maskPhone(phone: string | null): string {
  if (!phone) return ''
  return `${phone.slice(0, 3)}****${phone.slice(7)}`
}

function formatSyncTime(ms: number): string {
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, '0')
  const now = new Date()
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate()
  return sameDay
    ? `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
    : `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

const syncStatusText = computed(() => {
  const acc = accountState.value
  const s = syncView.value
  if (!acc.sync_enabled) return '同步已关闭'
  if (s.syncing) return '正在同步…'
  if (s.lastError) return `同步失败：${s.lastError}`
  if (s.lastSyncAt) return `已同步 · 上次 ${formatSyncTime(s.lastSyncAt)}`
  return '尚未同步'
})

function openAuth(mode: 'login' | 'register') {
  authMode.value = mode
  authError.value = ''
  authOpen.value = true
}

function switchAuth(mode: 'login' | 'register') {
  authMode.value = mode
  authError.value = ''
}

async function submitAuth() {
  const phone = authPhone.value.trim()
  if (!isValidPhone(phone)) {
    authError.value = '请输入 11 位手机号'
    return
  }
  if (!isValidPassword(authPassword.value)) {
    authError.value = '密码需为 6~32 位且不能包含空格'
    return
  }
  authBusy.value = true
  authError.value = ''
  try {
    if (authMode.value === 'register') {
      await registerWithPhone(phone, authPassword.value)
    } else {
      await loginWithPhone(phone, authPassword.value)
    }
    authOpen.value = false
    authPassword.value = ''
  } catch (e) {
    authError.value = translateCloudError(e)
  } finally {
    authBusy.value = false
  }
}

function onLogout() {
  uni.showModal({
    title: '退出登录',
    content: '退出后本地数据保留，再次登录可继续同步。确定退出吗？',
    confirmText: '退出',
    success: (res) => {
      if (res.confirm) void doLogout()
    },
  })
}

async function doLogout() {
  error.value = ''
  try {
    await logoutCloud()
    pwdShown.value = false
  } catch (e) {
    error.value = translateCloudError(e)
  }
}

function openChangePwd() {
  newPwd.value = ''
  newPwdVisible.value = false
  pwdError.value = ''
  changePwdOpen.value = true
}

async function submitChangePwd() {
  if (!isValidPassword(newPwd.value)) {
    pwdError.value = '密码需为 6~32 位且不能包含空格'
    return
  }
  pwdBusy.value = true
  pwdError.value = ''
  try {
    await changePasswordCloud(newPwd.value)
    changePwdOpen.value = false
    newPwd.value = ''
  } catch (e) {
    pwdError.value = translateCloudError(e)
  } finally {
    pwdBusy.value = false
  }
}

function onToggleSync() {
  error.value = ''
  const acc = accountState.value
  if (acc.sync_enabled) {
    try {
      setSyncEnabledCloud(false)
    } catch (e) {
      error.value = translateCloudError(e)
    }
    return
  }
  if (acc.logged_in) {
    try {
      setSyncEnabledCloud(true)
    } catch (e) {
      error.value = translateCloudError(e)
    }
    return
  }
  openAuth('login')
}

async function onSyncNow() {
  error.value = ''
  try {
    await syncNow()
  } catch (e) {
    error.value = translateCloudError(e)
  }
}

interface ChosenFile {
  file?: File
  name?: string
  path?: string
}

function readFileText(file: ChosenFile, fallbackPath?: string): Promise<string> {
  const f = file.file
  if (f) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result ?? ''))
      reader.onerror = () => reject(new Error('READ_FAILED'))
      reader.readAsText(f, 'utf-8')
    })
  }
  if (!fallbackPath) return Promise.reject(new Error('READ_FAILED'))
  return fetch(fallbackPath).then((r) => r.text())
}

function importFromText(text: string) {
  error.value = ''
  message.value = ''
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    error.value = '备份格式不正确，请确认选择的是今日事导出的备份文件'
    return
  }
  try {
    const res = repo.importBackup(raw)
    message.value = `导入完成：新增 ${res.created} 条，更新 ${res.updated} 条，跳过 ${res.skipped} 条`
    importText.value = ''
    pickedFileName.value = ''
    emit('changed')
  } catch (e) {
    const code = e instanceof Error ? e.message : String(e)
    error.value =
      code === 'INVALID_BACKUP'
        ? '备份格式不正确，请确认是今日事导出的备份文件'
        : `导入失败：${code}`
  }
}

function confirmImportText(text: string, fileName: string) {
  if (!text.trim()) {
    error.value = fileName ? '备份文件是空的' : '请先粘贴备份 JSON'
    return
  }
  error.value = ''
  uni.showModal({
    title: '导入备份',
    content: '将按 id 合并条目并恢复等级经验，导入过程不会发放经验。确定导入吗？',
    confirmText: '导入',
    success: (res) => {
      if (res.confirm) importFromText(text)
    },
  })
}

function confirmImport() {
  confirmImportText(importText.value, '')
}

function toggleHelp(key: 'export' | 'import') {
  helpOpen.value = helpOpen.value === key ? '' : key
}

function chooseImportFile() {  error.value = ''
  message.value = ''
  uni.chooseFile({
    count: 1,
    extension: ['.json'],
    success: (res) => {
      const result = res as unknown as {
        tempFiles?: ChosenFile[]
        tempFilePaths?: string[]
      }
      const chosen = result.tempFiles?.[0] ?? {}
      const fallbackPath = chosen.path || result.tempFilePaths?.[0]
      pickedFileName.value = chosen.name ?? ''
      readFileText(chosen, fallbackPath)
        .then((text) => {
          confirmImportText(text, pickedFileName.value)
        })
        .catch(() => {
          error.value = '读取文件失败，请重试'
        })
    },
    fail: () => {
      /* 用户取消选择 */
    },
  })
}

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

async function saveExportFile() {
  error.value = ''
  message.value = ''
  try {
    if (!exportText.value) {
      exportText.value = JSON.stringify(repo.exportBackup(), null, 2)
    }
    const path = await saveAppBackup(exportText.value)
    message.value = `备份已保存到：${path}`
  } catch (e) {
    error.value = `保存失败：${e instanceof Error ? e.message : String(e)}`
  }
}

async function toggleAppBackups() {
  error.value = ''
  appBackupsLoaded.value = true
  try {
    appBackups.value = await listAppBackupNames()
  } catch (e) {
    error.value = `读取备份列表失败：${e instanceof Error ? e.message : String(e)}`
  }
}

async function pickAppBackup(name: string) {
  error.value = ''
  try {
    const text = await readAppBackupByName(name)
    pickedFileName.value = name
    confirmImportText(text, name)
  } catch (e) {
    error.value = `读取备份文件失败：${e instanceof Error ? e.message : String(e)}`
  }
}
</script>

<template>
  <view class="modal-mask">
    <view class="modal-backdrop" @click="emit('close')" />
    <view class="modal-card">
      <view class="head-row">
        <text class="h3">备份与设置</text>
        <view class="pill ghost small" @click="emit('close')">关闭</view>
      </view>

      <view class="srow">
        <text class="srow-label">字体大小</text>
        <view class="seg">
          <view
            v-for="opt in FONT_OPTIONS"
            :key="opt.value"
            class="seg-btn"
            :class="{ active: fontSize === opt.value }"
            @click="setFontSize(opt.value)"
          >
            {{ opt.label }}
          </view>
        </view>
      </view>
      <view class="srow">
        <text class="srow-label">完成图标</text>
        <view class="seg">
          <view
            v-for="opt in DONE_ICONS"
            :key="opt.value"
            class="seg-btn icon-btn"
            :class="{ active: doneIcon === opt.value }"
            :title="opt.label"
            @click="setDoneIcon(opt.value)"
          >
            <image class="icon-preview" :src="DONE_ICON_SRC[opt.value]" mode="aspectFit" />
          </view>
        </view>
      </view>

      <view class="srow sync-row">
        <view class="sync-label">
          <text class="srow-label">数据同步</text>
          <text class="account-hint">
            {{ accountState.logged_in ? '已登录：' + maskPhone(accountState.phone) : '未登录' }}
          </text>
        </view>
        <view class="sync-right">
          <text v-if="accountState.logged_in" class="link-btn" @click="onLogout">退出</text>
          <view class="switch" :class="{ on: accountState.sync_enabled }" @click="onToggleSync" />
        </view>
      </view>
      <view v-if="accountState.logged_in" class="sync-status">
        <view class="sync-status-line">
          <text class="sync-state-text">{{ syncStatusText }}</text>
          <view
            class="pill ghost sync-now-btn"
            :class="{ disabled: syncView.syncing }"
            @click="onSyncNow"
          >
            {{ syncView.syncing ? '同步中…' : '立即同步' }}
          </view>
        </view>
        <text v-if="syncView.conflicts > 0" class="sync-conflicts">
          冲突 {{ syncView.conflicts }} 条（已采用服务端版本，本地版本已留存）
        </text>
      </view>
      <view v-if="accountState.logged_in" class="srow pwd-row">
        <view class="pwd-info">
          <text class="srow-label">密码</text>
          <view class="pwd-value-line">
            <text class="saved-pwd">
              {{ savedPassword ? (pwdShown ? savedPassword : '••••••') : '未保存' }}
            </text>
            <text v-if="savedPassword" class="pwd-toggle" @click="pwdShown = !pwdShown">
              {{ pwdShown ? '隐藏' : '显示' }}
            </text>
          </view>
        </view>
        <view class="pill ghost pwd-change-btn" @click="openChangePwd">修改密码</view>
      </view>

      <view class="section">
        <view class="section-title-row">
          <text class="section-title">导出备份</text>
          <view
            class="help-icon"
            :class="{ active: helpOpen === 'export' }"
            @click="toggleHelp('export')"
          >
            ?
          </view>
        </view>
        <view v-if="helpOpen === 'export'" class="help-bubble">
          包含全部未删除的条目、等级经验、当前称号与每日记录加分日期。
        </view>
        <view class="btn-row">
          <view class="pill" @click="generateExport">生成备份</view>
          <view v-if="exportText" class="pill" @click="copyExport">复制内容</view>
          <!-- #ifdef H5 -->
          <view v-if="exportText" class="pill" @click="downloadExport">下载文件</view>
          <!-- #endif -->
          <view v-if="isApp" class="pill" @click="saveExportFile">保存为文件</view>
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
        <view class="section-title-row">
          <text class="section-title">导入备份</text>
          <view
            class="help-icon"
            :class="{ active: helpOpen === 'import' }"
            @click="toggleHelp('import')"
          >
            ?
          </view>
        </view>
        <view v-if="helpOpen === 'import'" class="help-bubble">
          选择之前导出的备份 JSON 文件，或把备份文本粘贴到下面；导入不会重复发放经验。
        </view>
        <!-- #ifdef H5 -->
        <view v-if="!isApp" class="btn-row">
          <view class="pill" @click="chooseImportFile">选择备份文件</view>
        </view>
        <text v-if="pickedFileName" class="picked-file">已选择：{{ pickedFileName }}</text>
        <!-- #endif -->
        <view v-if="isApp" class="btn-row">
          <view class="pill" @click="toggleAppBackups">
            {{ appBackupsLoaded ? '刷新应用内备份' : '选择应用内备份' }}
          </view>
        </view>
        <view v-if="isApp && appBackupsLoaded" class="backup-list">
          <view
            v-for="name in appBackups"
            :key="name"
            class="backup-item"
            @click="pickAppBackup(name)"
          >
            {{ name }}
          </view>
          <text v-if="appBackups.length === 0" class="picked-file">暂无应用内备份文件</text>
        </view>
        <textarea
          v-model="importText"
          class="input json-area"
          placeholder="或在这里粘贴备份 JSON…"
          maxlength="-1"
        />
        <view class="btn-row">
          <view class="pill" @click="confirmImport">粘贴导入</view>
        </view>
      </view>

      <text v-if="message" class="message">{{ message }}</text>
      <text v-if="error" class="error">{{ error }}</text>
    </view>

    <view v-if="authOpen" class="modal-mask auth-mask">
      <view class="modal-backdrop" @click="authOpen = false" />
      <view class="modal-card auth-card">
        <view class="head-row">
          <text class="h3">{{ authMode === 'register' ? '注册账号' : '登录账号' }}</text>
        </view>
        <view class="field">
          <text class="label">手机号</text>
          <input
            class="input"
            type="number"
            maxlength="11"
            v-model="authPhone"
            placeholder="请输入 11 位手机号"
          />
        </view>
        <view class="field">
          <text class="label">密码</text>
          <view class="pwd-wrap">
            <input
              class="input pwd-input"
              :password="!authPwdVisible"
              maxlength="32"
              v-model="authPassword"
              placeholder="6~32 位密码"
            />
            <text class="pwd-eye" @click="authPwdVisible = !authPwdVisible">
              {{ authPwdVisible ? '隐藏' : '显示' }}
            </text>
          </view>
        </view>
        <text v-if="authError" class="error">{{ authError }}</text>
        <view class="btnrow">
          <view class="pill ghost" @click="authOpen = false">取消</view>
          <view class="spacer" />
          <view class="pill" :class="{ disabled: authBusy }" @click="submitAuth">
            {{
              authBusy
                ? '请稍候…'
                : authMode === 'register'
                  ? '注册并登录'
                  : '登录并开启同步'
            }}
          </view>
        </view>
        <view class="auth-switch">
          <template v-if="authMode === 'register'">
            <text>已有账号？</text>
            <text class="link-btn" @click="switchAuth('login')">去登录</text>
          </template>
          <template v-else>
            <text>还没有账号？</text>
            <text class="link-btn" @click="switchAuth('register')">立即注册</text>
          </template>
        </view>
      </view>
    </view>

    <view v-if="changePwdOpen" class="modal-mask auth-mask">
      <view class="modal-backdrop" @click="changePwdOpen = false" />
      <view class="modal-card auth-card">
        <view class="head-row">
          <text class="h3">修改密码</text>
        </view>
        <view class="field">
          <text class="label">新密码</text>
          <view class="pwd-wrap">
            <input
              class="input pwd-input"
              :password="!newPwdVisible"
              maxlength="32"
              v-model="newPwd"
              placeholder="6~32 位新密码"
            />
            <text class="pwd-eye" @click="newPwdVisible = !newPwdVisible">
              {{ newPwdVisible ? '隐藏' : '显示' }}
            </text>
          </view>
        </view>
        <text class="pwd-tip">
          当前账号：{{ maskPhone(accountState.phone) }}，修改后下次登录请用新密码
        </text>
        <text v-if="pwdError" class="error">{{ pwdError }}</text>
        <view class="btnrow">
          <view class="pill ghost" @click="changePwdOpen = false">取消</view>
          <view class="spacer" />
          <view class="pill" :class="{ disabled: pwdBusy }" @click="submitChangePwd">
            {{ pwdBusy ? '请稍候…' : '确认修改' }}
          </view>
        </view>
      </view>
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
  font-size: var(--fs-heading);
  font-weight: 700;
}
.small {
  padding: 8rpx 22rpx;
  font-size: var(--fs-small);
}
.srow {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20rpx;
  padding: 20rpx 0;
  border-bottom: 2rpx solid #f6f0e4;
}
.srow-label {
  font-size: var(--fs-body);
  font-weight: 500;
}
.seg {
  display: flex;
  background: #f6f0e4;
  border-radius: 14rpx;
  padding: 4rpx;
  gap: 4rpx;
}
.seg-btn {
  min-width: 88rpx;
  padding: 10rpx 18rpx;
  border-radius: 10rpx;
  font-size: var(--fs-small);
  color: #7d7a70;
  text-align: center;
  display: flex;
  align-items: center;
  justify-content: center;
}
.seg-btn.active {
  background: #fff;
  color: var(--mint-ink);
  font-weight: 600;
  box-shadow: 0 2rpx 8rpx rgba(120, 100, 60, 0.12);
}
.icon-btn {
  padding: 8rpx 16rpx;
}
.icon-preview {
  width: 34rpx;
  height: 34rpx;
}
.section {
  margin-top: 26rpx;
}
.section-title-row {
  display: flex;
  align-items: center;
  gap: 10rpx;
  margin-bottom: 8rpx;
}
.section-title {
  font-size: var(--fs-body);
  font-weight: 600;
}
.help-icon {
  width: 34rpx;
  height: 34rpx;
  border-radius: 50%;
  background: #f4efe4;
  color: #8b8574;
  font-size: var(--fs-tiny);
  line-height: 34rpx;
  text-align: center;
  font-weight: 700;
}
.help-icon.active {
  background: var(--mint);
  color: var(--mint-ink);
}
.help-bubble {
  background: #f8f4ea;
  border: 2rpx solid var(--line);
  border-radius: 14rpx;
  padding: 14rpx 18rpx;
  font-size: var(--fs-small);
  color: #7d7a70;
  line-height: 1.6;
  margin-bottom: 12rpx;
}
.sync-row {
  border-bottom: none;
  padding-bottom: 8rpx;
}
.sync-label {
  display: flex;
  flex-direction: column;
  gap: 4rpx;
}
.account-hint {
  font-size: var(--fs-tiny);
  color: var(--muted);
}
.sync-right {
  display: flex;
  align-items: center;
  gap: 20rpx;
}
.link-btn {
  color: var(--mint-ink);
  font-size: var(--fs-small);
  font-weight: 600;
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
.sync-status {
  background: #fbf7ee;
  border: 2rpx solid var(--line);
  border-radius: 16rpx;
  padding: 16rpx 20rpx;
  margin-bottom: 12rpx;
}
.sync-status-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16rpx;
}
.sync-state-text {
  font-size: var(--fs-small);
  color: #7d7a70;
  flex: 1;
  min-width: 0;
}
.sync-now-btn {
  padding: 8rpx 22rpx;
  font-size: var(--fs-small);
}
.sync-conflicts {
  display: block;
  margin-top: 10rpx;
  font-size: var(--fs-tiny);
  color: var(--work-ink);
}
.server-row {
  margin-bottom: 14rpx;
}
.server-toggle {
  font-size: var(--fs-tiny);
  color: var(--muted);
}
.server-input {
  margin-top: 10rpx;
  font-size: var(--fs-tiny);
}
.auth-mask {
  z-index: 130;
}
.auth-mask .modal-backdrop {
  background: rgba(74, 74, 66, 0.45);
}
.auth-card {
  width: 100%;
  max-width: 640rpx;
}
.field {
  margin-bottom: 22rpx;
}
.label {
  display: block;
  font-size: var(--fs-small);
  color: #7d7a70;
  margin-bottom: 10rpx;
}
.input {
  width: 100%;
  border: 2rpx solid var(--line);
  border-radius: 16rpx;
  background: #fffdf9;
  padding: 16rpx 20rpx;
  font-size: var(--fs-body);
  color: var(--ink);
  height: auto;
}
.pwd-wrap {
  position: relative;
  display: flex;
  align-items: center;
}
.pwd-input {
  flex: 1;
  padding-right: 110rpx;
}
.pwd-eye {
  position: absolute;
  right: 24rpx;
  font-size: var(--fs-small);
  color: var(--mint-ink);
}
.btnrow {
  display: flex;
  align-items: center;
  gap: 16rpx;
  margin-top: 8rpx;
}
.spacer {
  flex: 1;
}
.auth-switch {
  margin-top: 22rpx;
  display: flex;
  justify-content: center;
  gap: 8rpx;
  font-size: var(--fs-small);
  color: var(--muted);
}
.pwd-row {
  border-bottom: none;
  padding: 8rpx 0 18rpx;
  align-items: center;
  gap: 20rpx;
}
.pwd-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 6rpx;
}
.pwd-value-line {
  display: flex;
  align-items: center;
  gap: 14rpx;
  min-width: 0;
}
.saved-pwd {
  flex: 0 1 auto;
  min-width: 0;
  font-size: var(--fs-small);
  color: #7d7a70;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pwd-toggle {
  flex: none;
  font-size: var(--fs-small);
  font-weight: 600;
  color: var(--mint-ink);
  white-space: nowrap;
}
.pwd-change-btn {
  flex: none;
  padding: 8rpx 22rpx;
  font-size: var(--fs-small);
  white-space: nowrap;
}
.pwd-tip {
  display: block;
  font-size: var(--fs-tiny);
  color: var(--muted);
  margin-bottom: 12rpx;
}
.disabled {
  opacity: 0.55;
}
.desc {
  display: block;
  font-size: var(--fs-small);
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
  font-size: var(--fs-small);
}
.input {
  width: 100%;
  border: 2rpx solid var(--line);
  border-radius: 16rpx;
  background: #fffdf9;
  padding: 16rpx 18rpx;
  font-size: var(--fs-small);
  line-height: 1.5;
  color: var(--ink);
}
.json-area {
  height: 220rpx;
}
.picked-file {
  display: block;
  font-size: var(--fs-small);
  color: #7d7a70;
  margin-top: 4rpx;
}
.backup-list {
  margin-top: 6rpx;
  max-height: 300rpx;
  overflow-y: auto;
}
.backup-item {
  padding: 16rpx 18rpx;
  border-radius: 14rpx;
  background: #fffdf9;
  border: 2rpx solid var(--line);
  font-size: var(--fs-small);
  margin-bottom: 10rpx;
  word-break: break-all;
}
.message {
  display: block;
  margin-top: 16rpx;
  font-size: var(--fs-small);
  color: var(--mint-ink);
}
.error {
  display: block;
  margin-top: 16rpx;
  font-size: var(--fs-small);
  color: #c06262;
}
</style>

<script setup lang="ts">
import { onLaunch } from '@dcloudio/uni-app'

onLaunch(() => {})
</script>

<style>
:root,
page {
  --bg: #fff7ec;
  --card: #ffffff;
  --ink: #4a4a42;
  --muted: #a9a79e;
  --mint: #cfefdd;
  --mint-deep: #6fc39a;
  --mint-ink: #2e7a58;
  --butter: #ffdd96;
  --butter-ink: #7e580d;
  --pink: #ffdcdc;
  --pink-ink: #a65a5a;
  --holiday-bg: #fff0f0;
  --holiday-line: #ffd6d6;
  --holiday-ink: #c06262;
  --work-bg: #fff0c9;
  --work-line: #efcf80;
  --work-ink: #9e6b12;
  --line: #eee4d3;
  --shadow: 0 10rpx 30rpx rgba(120, 100, 60, 0.08);
}

page {
  background: var(--bg);
  color: var(--ink);
  font-family: 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', sans-serif;
  font-size: 28rpx;
  line-height: 1.5;
  -webkit-font-smoothing: antialiased;
}

view,
text,
scroll-view,
input,
textarea {
  box-sizing: border-box;
}

.pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 14rpx 30rpx;
  border-radius: 999rpx;
  font-size: 28rpx;
  font-weight: 600;
  border: 2rpx solid var(--line);
  background: #fff;
  color: var(--ink);
}

.pill.p-todo {
  background: var(--mint);
  border-color: var(--mint);
  color: var(--mint-ink);
}

.pill.p-note {
  background: var(--butter);
  border-color: var(--butter);
  color: var(--butter-ink);
}

.pill.ghost {
  background: #fff;
  color: #7d7a70;
}

.pill.danger {
  color: #c06262;
  border-color: #f3cccc;
}

.modal-mask {
  position: fixed;
  left: 0;
  top: 0;
  right: 0;
  bottom: 0;
  background: rgba(74, 74, 66, 0.32);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 100;
  padding: 40rpx 32rpx;
}

.modal-card {
  width: 100%;
  max-height: 86vh;
  overflow-y: auto;
  background: #fff;
  border-radius: 28rpx;
  padding: 36rpx 32rpx;
  box-shadow: var(--shadow);
}
</style>

<template>
  <!-- 计时器（悬浮球上、播放操作台里共用）：没在计时就是一个计时按钮，点开选正计时或几分钟倒计时 -->
  <div class="bt">
    <template v-if="ballTimer.running">
      <span class="bt-time" :class="{ low: low, paused: ballTimer.paused }" :title="ballTimer.label || (ballTimer.total ? '剩余' : '已用')">{{ text }}</span>
      <button class="bt-b" :title="ballTimer.paused ? '继续' : '暂停'" @click.stop="ballTimer.paused ? resumeTimer() : pauseTimer()">
        <i :class="ballTimer.paused ? 'ri-play-fill' : 'ri-pause-fill'"></i>
      </button>
      <button class="bt-b" title="停止" @click.stop="stopTimer"><i class="ri-stop-fill"></i></button>
    </template>
    <template v-else-if="picking">
      <button class="bt-chip" title="正计时" @click.stop="go(0)"><i class="ri-timer-line"></i></button>
      <button v-for="m in PRESETS" :key="m" class="bt-chip" :title="`倒计时 ${m} 分钟`" @click.stop="go(m)">{{ m }}</button>
    </template>
    <button v-else class="bt-b" title="计时" @click.stop="picking = true"><i class="ri-timer-line"></i></button>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { ballTimer, startTimer, pauseTimer, resumeTimer, stopTimer, timerText, remainSec } from '@/shared/core/ballTimer'

/** 雅思小作文 20 分钟、大作文 40 分钟，再给一个整小时 */
const PRESETS = [10, 20, 40, 60]
const picking = ref(false)
// 依赖 now，让文字每次刷新都重算
const text = computed(() => (ballTimer.now, timerText()))
const low = computed(() => (ballTimer.now, ballTimer.total > 0 && remainSec() <= 60))
function go(m: number) {
  startTimer(m)
  picking.value = false
}
</script>

<style scoped>
.bt { display: inline-flex; align-items: center; gap: 2px; }
.bt-time {
  min-width: 3.2em; padding: 0 var(--space-2xs); text-align: center;
  font-size: var(--text-sm); font-weight: 600; font-variant-numeric: tabular-nums; color: var(--c-text);
}
.bt-time.low { color: var(--c-danger); }
.bt-time.paused { color: var(--c-text-3); }
.bt-b, .bt-chip {
  display: inline-flex; align-items: center; justify-content: center;
  height: 28px; border: none; border-radius: var(--radius-full); background: none;
  color: var(--c-text-2); cursor: pointer; font: inherit; font-size: var(--text-xs);
  transition: background var(--dur-base), color var(--dur-base);
}
.bt-b { width: 28px; }
.bt-b i, .bt-chip i { font-size: 16px; }
.bt-chip { min-width: 28px; padding: 0 var(--space-2xs); font-variant-numeric: tabular-nums; }
.bt-b:hover, .bt-chip:hover { background: var(--c-hover); color: var(--c-text); }
</style>

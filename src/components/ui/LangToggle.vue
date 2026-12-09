<template>
  <!-- 三档拨杆：中间＝中英都显示，拨左＝只看中文，拨右＝只看英文。点一下换一档 -->
  <button class="lang-toggle" :class="'pos-' + pos" :title="TITLE[pos]" @click.stop="cycleReadingLang">
    <span class="lt-side" :class="{ dim: !readingLang.zh }">中</span>
    <span class="lt-track"><span class="lt-knob"></span></span>
    <span class="lt-side" :class="{ dim: !readingLang.en }">英</span>
  </button>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { readingLang, cycleReadingLang, readingLangPos } from '@/shared/core/readingLang'

const pos = computed(readingLangPos)
const TITLE = { mid: '中英对照', left: '只看中文', right: '只看英文' }
</script>

<style scoped>
.lang-toggle {
  display: inline-flex; align-items: center; gap: var(--space-2xs, 6px);
  border: none; background: none; cursor: pointer;
  padding: var(--space-2xs, 4px); font: inherit; font-size: var(--text-sm);
}
.lt-side { color: var(--c-text); transition: opacity var(--dur-base), color var(--dur-base); }
.lt-side.dim { opacity: .35; }
.lt-track {
  position: relative; width: 40px; height: 18px;
  border-radius: var(--radius-full); background: var(--c-line);
}
.lt-knob {
  position: absolute; top: 2px; left: 13px;
  width: 14px; height: 14px; border-radius: 50%;
  background: var(--c-accent); box-shadow: var(--c-shadow-sm);
  transition: left var(--dur-slow) var(--ease-std);
}
.lang-toggle.pos-left .lt-knob { left: 2px; }
.lang-toggle.pos-right .lt-knob { left: 24px; }
</style>

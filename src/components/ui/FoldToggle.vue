<template>
  <button
    class="ui-icon-btn ui-fold"
    :class="[`side-${side}`, { folded, labelled: folded && !!label }]"
    type="button"
    :title="title || (folded ? '展开' : '收起')"
    :aria-expanded="!folded"
    @click="$emit('update:folded', !folded)"
  >
    <i :class="icon"></i><span v-if="folded && label">{{ label }}</span>
  </button>
</template>

<script setup lang="ts">
import { computed } from 'vue'

/**
 * 全项目唯一的折叠按钮。
 * 只用一个箭头：指向面板收起的方向，收起后转半圈。样式在 ui.css 的 .ui-fold。
 * side：面板贴哪边（left / right），down 用于上下展开的区块。
 */
const props = withDefaults(
  defineProps<{ folded: boolean; side?: 'left' | 'right' | 'down'; label?: string; icons?: [string, string]; title?: string }>(),
  { side: 'left' }
)
defineEmits<{ (e: 'update:folded', v: boolean): void }>()

const icon = computed(() => {
  if (props.side === 'down') return 'ri-arrow-up-s-line'
  return props.side === 'right' ? 'ri-arrow-right-s-line' : 'ri-arrow-left-s-line'
})
</script>

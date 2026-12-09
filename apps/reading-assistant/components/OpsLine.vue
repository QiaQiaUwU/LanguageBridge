<template>
  <!-- 一行对照：原文词按对齐结果着色，拼错的把输入标在下角（逐句听写、造句练习共用） -->
  <span class="ops">
    <template v-for="(o, k) in ops" :key="k">
      <span v-if="o.kind === 'ok'" class="op ok">{{ o.src }}</span>
      <span v-else-if="o.kind === 'extra'" class="op extra" title="多写">{{ o.typed }}</span>
      <span v-else-if="o.kind === 'miss'" class="op miss" title="漏写">{{ o.src }}</span>
      <span v-else class="op" :class="o.kind" :title="o.kind === 'moved' ? '顺序' : '拼错'">{{ o.src }}<sub>{{ o.typed }}</sub></span>
    </template>
  </span>
</template>

<script setup lang="ts">
import type { AlignOp } from '@/shared/core/studyRecords'
defineProps<{ ops: AlignOp[] }>()
</script>

<style scoped>
.op { display: inline-block; margin-right: .32em; padding: 0 3px; border-radius: var(--radius-sm); position: relative; }
.op sub { font-size: var(--text-2xs); margin-left: 2px; color: var(--c-text-2); }
.op.ok { color: var(--c-success); }
.op.typo { background: var(--c-warn-soft); color: var(--c-warn); }
.op.moved { background: var(--c-accent-soft); color: var(--c-accent); }
.op.miss { background: var(--c-surface-2); color: var(--c-text-3); text-decoration: underline dotted; }
.op.extra { color: var(--c-danger); text-decoration: line-through; }
</style>

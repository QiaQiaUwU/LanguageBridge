<template>
  <!-- 英文关着：看中文写英文。回车跳到下一条 -->
  <!-- 多行框，跟着内容长高：范文一句话常常一行放不下 -->
  <textarea
    v-if="!reveal"
    ref="inputEl"
    class="recall-input"
    :class="{ filled: !!draft.trim() }"
    :value="draft"
    rows="1"
    spellcheck="false"
    autocomplete="off"
    @input="onInput"
    @keydown.enter.exact.prevent="focusNext"
    @click.stop
  ></textarea>
  <!-- 英文打开：写过的逐词批改。原文就在上面，这里只标自己写的哪里不对 -->
  <div v-else-if="result" class="recall-res" :class="state" :title="stateTitle">
    <i :class="ICON[state]"></i>
    <template v-if="state !== 'ok'">
      <span
        v-for="(o, k) in result.ops"
        :key="k"
        class="rr-w"
        :class="'rr-' + o.kind"
        :title="o.kind === 'ok' ? '' : o.kind === 'extra' ? '多写的' : o.kind === 'miss' ? '漏了' : `应为 ${o.src}`"
      >{{ o.kind === 'miss' ? o.src : o.typed }}</span>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch, nextTick, onMounted } from 'vue'
import { judgeRecall } from '@/shared/core/outlineBook'

const props = defineProps<{ answer: string; draft: string; reveal: boolean }>()
const emit = defineEmits<{ (e: 'update:draft', v: string): void }>()

const inputEl = ref<HTMLTextAreaElement | null>(null)

function fit() {
  const el = inputEl.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = el.scrollHeight + 'px'
}
function onInput(e: Event) {
  emit('update:draft', (e.target as HTMLTextAreaElement).value)
  fit()
}
onMounted(fit)
watch(() => [props.draft, props.reveal], () => nextTick(fit))

const result = computed(() => (props.reveal && props.draft.trim() ? judgeRecall(props.answer, props.draft) : null))
const state = computed<'ok' | 'close' | 'wrong'>(() => (result.value?.ok ? 'ok' : result.value?.close ? 'close' : 'wrong'))
const ICON = { ok: 'ri-check-line', close: 'ri-error-warning-line', wrong: 'ri-close-line' }
const stateTitle = computed(() => ({ ok: '对', close: '拼写有误', wrong: '不对' })[state.value])

/** 按页面上的顺序找下一个输入框 */
function focusNext() {
  const all = Array.from(document.querySelectorAll<HTMLTextAreaElement>('textarea.recall-input'))
  const k = all.indexOf(inputEl.value as HTMLTextAreaElement)
  const next = all[k + 1]
  if (next) { next.focus(); next.scrollIntoView({ block: 'nearest', behavior: 'smooth' }) }
}
</script>

<style scoped>
.recall-input {
  display: block; width: 100%; box-sizing: border-box;
  margin: 4px 0 2px; padding: 5px 10px;
  border: none; border-bottom: 1.5px dashed var(--c-line);
  background: transparent; color: var(--c-text);
  font: inherit; font-size: 15.5px; line-height: 1.6;
  outline: none; transition: border-color var(--dur-base, .15s);
  resize: none; overflow: hidden;
}
.recall-input:focus { border-bottom-color: var(--c-accent); border-bottom-style: solid; }
.recall-input.filled { border-bottom-style: solid; }
.recall-res {
  display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 6px;
  margin: 2px 0 4px; font-size: 14px; line-height: 1.7;
}
.recall-res > i { align-self: center; font-size: 16px; }
.recall-res.ok > i { color: var(--c-success); }
.recall-res.close > i { color: var(--c-warn); }
.recall-res.wrong > i { color: var(--c-danger); }
.rr-w { color: var(--c-text-2); }
.rr-typo, .rr-moved { color: var(--c-warn); text-decoration: underline wavy; text-underline-offset: 3px; }
.rr-extra { color: var(--c-danger); text-decoration: line-through; }
.rr-miss { color: var(--c-danger); border-bottom: 1px dashed var(--c-danger); opacity: .75; }
</style>

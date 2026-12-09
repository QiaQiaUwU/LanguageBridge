<template>
  <div class="sc">
    <p v-if="translate" class="sc-prompt">{{ sentence.zh }}</p>

    <button v-if="!translate || judged" class="sc-play" :class="{ playing }" title="重播（Ctrl）· 慢放（Ctrl+Shift）" @click="play()">
      <svg viewBox="0 0 24 24" width="26" height="26"><path fill="currentColor" d="M3 10v4h4l5 5V5L7 10H3zm13.5 2a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4zM14 3.2v2.1a7 7 0 0 1 0 13.4v2.1a9 9 0 0 0 0-17.6z"/></svg>
    </button>

    <p v-if="!translate && showZh && sentence.zh" class="sc-zh">{{ sentence.zh }}</p>

    <!-- 照 SentenceDictation.vue 的 sd-slots：打一个词填一格，打对变绿、打错变红（正在打的那个词不判） -->
    <div class="sc-slots">
      <span
        v-for="(s, k) in slots"
        :key="k"
        class="sc-slot"
        :class="[s.state, { filled: s.typed, target: s.target }]"
        :style="{ minWidth: Math.max(1.6, s.word.length * 0.62) + 'em' }"
      >{{ s.typed ? s.typed : hintLevel > 0 ? s.word.slice(0, hintLevel) : '' }}</span>
    </div>

    <textarea
      ref="inputEl"
      v-model="typed"
      class="sc-input"
      :readonly="judged"
      rows="2"
      spellcheck="false"
      autocomplete="off"
      @keydown="onKey"
    ></textarea>

    <div v-if="judged" class="sc-judge">
      <span class="sc-score" :class="score >= 90 ? 'good' : score >= 60 ? 'mid' : 'bad'">{{ score }}</span>
      <p class="sc-ops">
        <template v-for="(o, k) in ops" :key="k">
          <span v-if="o.kind === 'ok'" class="op ok" :class="{ target: isTarget(o.src) }">{{ o.src }}</span>
          <span v-else-if="o.kind === 'extra'" class="op extra" title="多写">{{ o.typed }}</span>
          <span v-else-if="o.kind === 'miss'" class="op miss" :class="{ target: isTarget(o.src) }" title="漏写">{{ o.src }}</span>
          <span v-else class="op bad" :class="{ target: isTarget(o.src) }" :title="o.kind === 'moved' ? '顺序' : '拼错'">{{ o.src }}<sub>{{ o.typed }}</sub></span>
          {{ ' ' }}
        </template>
      </p>
    </div>

    <div class="sc-acts">
      <label v-if="!translate" class="sc-check"><input v-model="showZh" type="checkbox" />中文提示</label>
      <button class="ghost-btn" title="Shift+Enter" @click="hint">提示</button>
      <button class="start-btn" title="Enter" @click="submit">{{ judged ? '下一句' : '提交' }}</button>
    </div>
  </div>
</template>

<script setup lang="ts">
/**
 * 学完一组单词后，听写用到这组单词的那句课文。
 * 照阅读助手的「逐句听写」做：自动播放、Ctrl 重播、Ctrl+Shift 慢放、Shift+Enter 逐个露字母、
 * Enter 提交后按词对照着色（同一套 alignWords / scoreOps），再按 Enter 下一句。
 * 刚学的那几个词（targets）在对照里加粗；它们拼错或漏写，算这几个词错 —— 交给学习页去回炉。
 */
import { ref, computed, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { alignWords, scoreOps, tokenize } from '@/shared/core/wordAlign'
import { playSentence, stopAll } from '@/shared/core/audio'
import { getStudySettings } from '@/shared/core/studySettings'
import { tokenIsWord, type PlanSentence } from '@/shared/core/studyPlan'
import type { AlignOp } from '@/shared/core/studyRecords'

const props = defineProps<{ sentence: PlanSentence; no: number; total: number; mode?: 'listen' | 'translate'; label?: string }>()
const translate = computed(() => props.mode === 'translate')
const emit = defineEmits<{ (e: 'done', r: { score: number; wrongTargets: string[] }): void }>()

const settings = getStudySettings()
const typed = ref('')
const judged = ref(false)
const ops = ref<AlignOp[]>([])
const score = ref(0)
const hintLevel = ref(0)
const playing = ref(false)
const showZh = ref(false)
const inputEl = ref<HTMLTextAreaElement | null>(null)

const words = computed(() => tokenize(props.sentence.en))
const typedTokens = computed(() => tokenize(typed.value))
const normTok = (w: string) => w.toLowerCase().replace(/[^a-z0-9']/g, '')
/** 跟 SentenceDictation.vue 的 slots 同一套：第 i 格放打的第 i 个词；打完（后面有空格或下一个词）才判对错 */
const slots = computed(() => words.value.map((word, i) => {
  const got = typedTokens.value[i] || ''
  const done = i < typedTokens.value.length - 1 || /\s$/.test(typed.value) || judged.value
  const state = !got ? '' : normTok(got) === normTok(word) ? 'ok' : done ? 'bad' : ''
  return { word, typed: got, state, target: isTarget(word) }
}))
const isTarget = (w?: string) => !!w && props.sentence.targets.some(t => tokenIsWord(w, t) || w.toLowerCase() === t.toLowerCase())
const wrongTargets = computed(() => {
  if (!judged.value) return []
  const bad = new Set<string>()
  for (const o of ops.value) {
    if (o.kind === 'ok' || o.kind === 'extra' || !o.src) continue
    for (const t of props.sentence.targets) if (tokenIsWord(o.src, t) || o.src.toLowerCase() === t.toLowerCase()) bad.add(t)
  }
  return [...bad]
})

async function play(rate = settings.sentenceSoundSpeed || 1) {
  playing.value = true
  try { await playSentence(props.sentence.en, rate, Math.max(0, Math.min(1, (settings.sentenceSoundVolume ?? 100) / 100))) } catch { /* 读不出来也能接着写 */ }
  playing.value = false
}

function hint() {
  hintLevel.value = hintLevel.value >= 3 ? 0 : hintLevel.value + 1
  inputEl.value?.focus()
}

function submit() {
  if (judged.value) {
    emit('done', { score: score.value, wrongTargets: wrongTargets.value })
    return
  }
  ops.value = alignWords(props.sentence.en, typed.value.trim())
  score.value = scoreOps(ops.value)
  judged.value = true
  // 翻译交卷后读一遍原句，对照着听
  if (translate.value) play()
}

function skip() {
  if (!judged.value) submit()      // 跳过 = 交白卷：对照照样给看，刚学的词算错
  else emit('done', { score: score.value, wrongTargets: wrongTargets.value })
}

function onKey(e: KeyboardEvent) {
  if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); hint(); return }
  if (e.key === 'Enter') { e.preventDefault(); submit(); return }
  if (e.key === 'Escape') { e.preventDefault(); skip(); return }
}

/** Ctrl 单按重播、Ctrl+Shift 慢放：跟阅读助手一样，在 keyup 时判断，免得跟 Ctrl+C 之类冲突 */
let ctrlAlone = false
function onWinDown(e: KeyboardEvent) {
  if (e.key === 'Control') ctrlAlone = true
  else if (e.key !== 'Shift') ctrlAlone = false
}
function onWinUp(e: KeyboardEvent) {
  if (e.key === 'Control' && ctrlAlone && (!translate.value || judged.value)) {
    ctrlAlone = false
    play(e.shiftKey ? 0.7 : undefined)
  }
}

onMounted(() => {
  window.addEventListener('keydown', onWinDown, true)
  window.addEventListener('keyup', onWinUp, true)
  nextTick(() => inputEl.value?.focus())
  if (!translate.value) play()
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onWinDown, true)
  window.removeEventListener('keyup', onWinUp, true)
  stopAll()
})
</script>

<style scoped lang="scss">
/* 版式和 token 跟 SentenceDictation.vue 的 sd-* 一致 */
.sc { width: 100%; display: flex; flex-direction: column; align-items: center; gap: var(--space-sm); padding: var(--space-xl) var(--space-md) 0; text-align: center; }
.sc-prompt { margin: 0; font-size: var(--text-xl); color: var(--c-text); max-width: 46rem; line-height: 1.5; }
.sc-play {
  width: 64px; height: 64px; border-radius: var(--radius-full); border: none;
  background: var(--c-surface-2); color: var(--c-text); cursor: pointer;
  display: flex; align-items: center; justify-content: center;
  transition: transform var(--dur-fast);
  &:active { transform: scale(.94); }
  &.playing { animation: sc-pulse 1.2s ease-in-out infinite; }
}
@keyframes sc-pulse { 50% { box-shadow: 0 0 0 12px var(--c-accent-soft); } }
.sc-zh { margin: 0; color: var(--c-text-2); }
.sc-slots { display: flex; flex-wrap: wrap; justify-content: center; gap: var(--space-xs) var(--space-sm); max-width: 46rem; }
.sc-slot {
  display: inline-block; height: 1.6em; border-bottom: 2px solid var(--c-line);
  color: var(--c-text-3); font-size: var(--text-base); text-align: left;
  transition: border-color var(--dur-base), color var(--dur-base);
  &.filled { border-color: var(--c-accent); color: var(--c-text); }
  &.ok { color: var(--c-success); border-color: var(--c-success); }
  &.bad { color: var(--c-danger); border-color: var(--c-danger); }
  &.target { font-weight: 700; }
}
.sc-input {
  width: min(46rem, 100%); box-sizing: border-box; resize: none;
  padding: var(--space-sm); border: 1px solid var(--c-line); border-radius: var(--radius-lg);
  background: var(--c-surface); color: var(--c-text);
  font: inherit; font-size: var(--text-lg); line-height: 1.6; text-align: center; outline: none;
  transition: border-color var(--dur-base), box-shadow var(--dur-base);
  &:focus { border-color: var(--c-accent); box-shadow: 0 0 0 3px var(--c-accent-soft); }
}
.sc-judge { display: flex; align-items: flex-start; gap: var(--space-sm); max-width: 46rem; }
.sc-score { flex-shrink: 0; min-width: 2.6em; font-size: var(--text-xl); font-weight: 700; font-variant-numeric: tabular-nums;
  &.good { color: var(--c-success); } &.mid { color: var(--c-warn); } &.bad { color: var(--c-danger); } }
.sc-ops { margin: 0; font-size: var(--text-lg); line-height: 2; text-align: left; }
.op.ok { color: var(--c-text); }
.op.extra { color: var(--c-text-3); text-decoration: line-through; }
.op.miss { color: var(--c-danger); opacity: .75; text-decoration: underline dotted; }
.op.bad { color: var(--c-danger); sub { font-size: var(--text-2xs); color: var(--c-text-2); margin-left: 2px; } }
.op.target { font-weight: 700; }
.sc-acts { display: flex; gap: var(--space-xs); align-items: center; flex-wrap: wrap; justify-content: center; }
.sc-check { font-size: var(--text-sm); color: var(--c-text-2); display: flex; align-items: center; gap: var(--space-2xs); }
</style>

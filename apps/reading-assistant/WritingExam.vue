<template>
  <div class="we">
    <header class="we-head">
      <BackLink label="返回" @back="leave" />
      <div class="we-title">{{ question.title || title }}</div>
      <span v-if="phase === 'write' && ballTimer.running" class="we-clock" :class="{ low: timeLow }" :title="ballTimer.total ? '剩余' : '已用'">
        <i class="ri-timer-line"></i>{{ clock }}
      </span>
      <button v-if="phase === 'write'" class="ghost-btn small primary" @click="submit()">交卷</button>
    </header>

    <!-- 准备：看题目、选限时 -->
    <main v-if="phase === 'ready'" class="we-main we-ready">
      <span v-if="loading" class="ui-spin"></span>
      <template v-else-if="reference.length">
        <section class="we-q">
          <span class="chip">{{ question.task === 1 ? 'Task 1' : 'Task 2' }}</span>
          <h2 class="we-q-title">{{ question.title }}</h2>
          <p v-if="question.prompt" class="we-q-prompt">{{ question.prompt }}</p>
          <p v-if="question.hint" class="we-q-hint" title="范文模板">{{ question.hint }}</p>
        </section>
        <div class="we-set">
          <label>限时
            <select v-model.number="limitMin">
              <option v-for="m in LIMITS" :key="m" :value="m">{{ m ? `${m} 分钟` : '不限时' }}</option>
            </select>
          </label>
        </div>
        <p v-if="draft" class="we-line">{{ countWords(draft) }} 词</p>
        <div class="we-btns">
          <button class="start-btn" @click="begin(!!draft)">{{ draft ? '继续' : '开始' }}</button>
          <button v-if="draft" class="ghost-btn" @click="begin(false)">重新开始</button>
        </div>
      </template>
      <EmptyState v-else />
    </main>

    <!-- 写：题目在上，下面是考场的答题纸 -->
    <main v-else-if="phase === 'write'" class="we-main we-write">
      <section class="we-q compact">
        <span class="chip">{{ question.task === 1 ? 'Task 1' : 'Task 2' }}</span>
        <p class="we-q-title">{{ question.title }}</p>
        <p v-if="question.prompt" class="we-q-prompt">{{ question.prompt }}</p>
      </section>
      <textarea
        ref="sheetEl"
        v-model="essay"
        class="we-sheet"
        spellcheck="false"
        autocomplete="off"
        @input="saveDraft"
      ></textarea>
      <div class="we-foot">
        <span class="we-words" :class="{ short: words < minWords }" :title="`至少 ${minWords} 词`">{{ words }} 词</span>
      </div>
    </main>

    <!-- 结果：分数、四项、总评、改句、漏掉的；下面是自己写的和范文 -->
    <main v-else-if="phase === 'result' && record" class="we-main we-result">
      <section class="we-score">
        <div v-if="record.score" class="we-band" :class="bandClass(record.score.overall)">{{ record.score.overall.toFixed(1) }}</div>
        <span v-else-if="scoring" class="ui-spin" title="打分中"></span>
        <div class="we-score-meta">
          <span>{{ record.date }}</span>
          <span>{{ fmtDur(record.durationSec) }}{{ record.limitMin ? ` / ${record.limitMin} 分钟` : '' }}</span>
          <span :class="{ short: record.words < minWords }">{{ record.words }} 词</span>
        </div>
        <div class="we-score-btns">
          <button v-if="!record.score && !scoring" class="ghost-btn small" :disabled="!aiOk" :title="aiOk ? '' : '未配置 AI'" @click="score">打分</button>
          <button v-if="!readonlyRecord" class="ghost-btn small" @click="again">再写</button>
        </div>
      </section>

      <template v-if="record.score">
        <ul class="we-crit">
          <li v-for="c in record.score.criteria" :key="c.name">
            <span class="we-crit-band" :class="bandClass(c.band)">{{ c.band.toFixed(1) }}</span>
            <div class="we-crit-body">
              <p class="we-crit-name">{{ c.name }}</p>
              <p class="we-crit-text">{{ c.comment }}</p>
            </div>
          </li>
        </ul>
        <p v-if="record.score.summary" class="we-summary">{{ record.score.summary }}</p>

        <section v-if="record.score.corrections.length" class="we-block">
          <h3 class="we-h">改句</h3>
          <div v-for="(c, k) in record.score.corrections" :key="k" class="we-fix">
            <p class="we-fix-from">{{ c.original }}</p>
            <p class="we-fix-to">{{ c.better }}</p>
            <p v-if="c.why" class="we-fix-why">{{ c.why }}</p>
          </div>
        </section>

        <section v-if="record.score.missing.length" class="we-block">
          <h3 class="we-h">对照范文</h3>
          <ul class="we-miss">
            <li v-for="(m, k) in record.score.missing" :key="k">{{ m }}</li>
          </ul>
        </section>
      </template>

      <section class="we-block">
        <h3 class="we-h">我的作文</h3>
        <p v-for="(p, k) in paragraphsOf(record.essay)" :key="k" class="we-essay">{{ p }}</p>
      </section>

      <section v-if="reference.length" class="we-block">
        <h3 class="we-h we-h-row">范文<FoldToggle v-model:folded="refFolded" side="down" /></h3>
        <template v-if="!refFolded">
          <div v-for="(p, k) in reference" :key="k" class="we-ref">
            <p v-if="p.label" class="we-ref-label">{{ p.label }}</p>
            <p class="we-essay">{{ p.en }}</p>
            <p v-if="p.zh" class="we-ref-zh">{{ p.zh }}</p>
          </div>
        </template>
      </section>
    </main>
  </div>
</template>

<script setup lang="ts">
/**
 * 范文限时默写：把笔记里的一篇范文藏起来，看题目限时写一整篇，交卷后 AI 按雅思评分标准打分，对照范文指出漏掉的。
 *
 * 入口是阅读页里范文小标题旁边的计时按钮（/writing/:id/:si）。计时用悬浮球上的计时器（同一个），时间到自动交卷。
 * 写到一半离开会存草稿；结果进学习记录（WritingRecord，/writing/record/:rid）；作文和评分报给 AI 助手，可以接着问。
 * 找范文、取题目、打分解析在 shared/core/writingExam.ts。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useReaderStore } from './stores/readerStore'
import { useAgentChatStore } from '@/shared/stores/agentChatStore'
import { readJson } from '@/shared/core/safeStorage'
import { saveStudyRecord, getStudyRecord, newRecordId, todayStr, type WritingRecord } from '@/shared/core/studyRecords'
import { ballTimer, startTimer, stopTimer, elapsedMs, timerText, remainSec, onTimerEnd } from '@/shared/core/ballTimer'
import { essayOf, questionOf, countWords, buildScorePrompt, parseScore, type EssayQuestion } from '@/shared/core/writingExam'
import { askAi } from '@/shared/core/aiClient'
import { isAiConfigured } from '@/shared/core/aiSettings'
import { extractJson } from '@/shared/core/scenarioLearning'
import { toast } from '@/shared/core/toast'

const route = useRoute()
const router = useRouter()
const reader = useReaderStore()
const agentChat = useAgentChatStore()

const readonlyRecord = computed(() => route.name === 'WritingRecord')
const record = ref<WritingRecord | null>(null)
const articleId = computed(() => String(route.params.id || record.value?.articleId || ''))
const section = computed(() => Number(route.params.si ?? record.value?.section ?? -1))
const article = computed(() => reader.articles.find(a => a.id === articleId.value) || null)
const title = computed(() => article.value?.title || record.value?.articleTitle || '限时写作')
const reference = computed(() => (article.value ? essayOf(article.value, section.value) : []))
const question = computed<EssayQuestion>(() => record.value?.question
  || (article.value ? questionOf(article.value, section.value) : { title: '', prompt: '', task: 2, hint: '' }))
const minWords = computed(() => (question.value.task === 1 ? 150 : 250))
const aiOk = computed(() => isAiConfigured())

/* ---------- 状态 ---------- */
type Phase = 'ready' | 'write' | 'result'
const phase = ref<Phase>('ready')
const loading = ref(true)
const essay = ref('')
const startedAt = ref(0)
const scoring = ref(false)
const refFolded = ref(true)
const sheetEl = ref<HTMLTextAreaElement | null>(null)
const words = computed(() => countWords(essay.value))

/** 限时：小作文 20、大作文 40，记住上次选的 */
const LIMITS = [20, 40, 60, 0]
const LIMIT_KEY = 'lb-writing-limit'
const limitMin = ref(40)
watch(limitMin, v => localStorage.setItem(LIMIT_KEY, String(v)))

const clock = computed(() => (ballTimer.now, timerText()))
const timeLow = computed(() => (ballTimer.now, ballTimer.total > 0 && remainSec() <= 60))

/* ---------- 草稿：写到一半离开，下次接着写 ---------- */
const DRAFT_KEY = computed(() => `lb-writing-draft:${articleId.value}:${section.value}`)
const draft = ref('')
function saveDraft() {
  if (phase.value === 'write') localStorage.setItem(DRAFT_KEY.value, essay.value)
}
function clearDraft() { localStorage.removeItem(DRAFT_KEY.value); draft.value = '' }

/* ---------- 写 ---------- */
let offEnd: (() => void) | null = null
function begin(keep: boolean) {
  essay.value = keep ? draft.value : ''
  if (!keep) clearDraft()
  phase.value = 'write'
  startedAt.value = Date.now()
  // 计时用悬浮球上那一个：限时就倒计时，不限时正计时
  startTimer(limitMin.value, question.value.title)
  offEnd?.()
  offEnd = onTimerEnd(() => { if (phase.value === 'write') submit(true) })
  nextTick(() => sheetEl.value?.focus())
}

/** 交卷。时间到自动交卷时不再问 */
async function submit(auto = false) {
  if (phase.value !== 'write') return
  if (!auto && !confirm(words.value < minWords.value ? `只写了 ${words.value} 词，交卷？` : '交卷？')) return
  const used = Math.round((ballTimer.running ? elapsedMs() : Date.now() - startedAt.value) / 1000)
  stopTimer()
  offEnd?.()
  const rec: WritingRecord = {
    id: newRecordId('write'),
    type: 'writing',
    articleId: articleId.value,
    articleTitle: article.value?.title || '',
    section: section.value,
    question: { ...question.value },
    date: todayStr(),
    createdAt: new Date().toISOString(),
    durationSec: limitMin.value ? Math.min(used, limitMin.value * 60) : used,
    limitMin: limitMin.value,
    essay: essay.value.trim(),
    words: words.value
  }
  record.value = rec
  phase.value = 'result'
  clearDraft()
  try { await saveStudyRecord(JSON.parse(JSON.stringify(rec))) } catch (e) { toast('保存失败：' + errText(e), 'error') }
  if (rec.essay && aiOk.value) score()
}

/* ---------- AI 打分 ---------- */
let lastReply = ''
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))
async function score() {
  const rec = record.value
  if (!rec || scoring.value) return
  if (!rec.essay) { toast('没有写内容', 'error'); return }
  scoring.value = true
  try {
    const prompt = buildScorePrompt(rec.question, rec.essay, reference.value, rec.limitMin, rec.durationSec)
    lastReply = await askAi(prompt, undefined, 4000, 180_000, true)
    const sc = parseScore(extractJson(lastReply))
    if (!sc) {
      console.warn('[限时写作] AI 的回复里解析不出分数：', lastReply)
      toast('AI 返回的内容里没有分数', 'error')
      return
    }
    record.value = { ...rec, score: sc }
    await saveStudyRecord(JSON.parse(JSON.stringify(record.value)))
  } catch (e) {
    console.warn('[限时写作] 打分失败：', e, lastReply)
    toast('打分失败：' + errText(e), 'error')
  } finally {
    scoring.value = false
  }
}

function again() {
  record.value = null
  phase.value = 'ready'
  draft.value = ''
}

/* ---------- 给 AI 助手的页面内容：题目、自己写的、范文、分数，问它就能接着讲 ---------- */
function reportContext() {
  const q = question.value
  const lines = [`当前页面：范文限时默写（${q.task === 1 ? '雅思小作文 Task 1' : '雅思大作文 Task 2'}）`, `题目：${q.title}${q.prompt ? ' ' + q.prompt : ''}`]
  const rec = record.value
  if (phase.value === 'write') lines.push(`正在写，已写 ${words.value} 词（还没交卷，不要剧透范文）`)
  if (rec) {
    lines.push(`学生写的（${rec.words} 词）：\n${rec.essay}`)
    lines.push(`范文：\n${reference.value.map(p => (p.label ? p.label + ': ' : '') + p.en).join('\n')}`)
    if (rec.score) lines.push(`打分：总分 ${rec.score.overall}；${rec.score.criteria.map(c => `${c.name} ${c.band}`).join('，')}。${rec.score.summary}`)
  }
  agentChat.setPageContext(lines.join('\n'))
}
watch(() => [phase.value, record.value?.score, record.value?.id], reportContext)

/* ---------- 工具 ---------- */
function paragraphsOf(t: string) { return t.split(/\n\s*\n|\n/).map(x => x.trim()).filter(Boolean) }
function bandClass(v: number) { return v >= 7 ? 'b-high' : v >= 6 ? 'b-mid' : 'b-low' }
function fmtDur(s: number) { const m = Math.floor(s / 60); return m ? `${m} 分 ${s % 60} 秒` : `${s} 秒` }

function leave() {
  if (phase.value === 'write') {
    saveDraft()
    if (!confirm('退出？已写的会保存')) return
    stopTimer()
  }
  if (readonlyRecord.value) router.push('/study-notes')
  else {
    reader.selectArticle(articleId.value)
    router.push('/reading')
  }
}

onMounted(async () => {
  if (!reader.articles.length) await reader.loadArticles()
  if (readonlyRecord.value) {
    const r = await getStudyRecord(String(route.params.rid || ''))
    if (r && r.type === 'writing') { record.value = r; phase.value = 'result' }
    loading.value = false
    reportContext()
    return
  }
  try { limitMin.value = Number(readJson(LIMIT_KEY, null as any)) || (question.value.task === 1 ? 20 : 40) } catch { /* 忽略 */ }
  if (!LIMITS.includes(limitMin.value)) limitMin.value = question.value.task === 1 ? 20 : 40
  draft.value = localStorage.getItem(DRAFT_KEY.value) || ''
  loading.value = false
  reportContext()
})
onBeforeUnmount(() => {
  saveDraft()
  offEnd?.()
  agentChat.setPageContext('')
})
</script>

<style scoped>
.we { min-height: 100%; display: flex; flex-direction: column; background: var(--c-bg); color: var(--c-text); }
.we-head {
  display: flex; align-items: center; gap: var(--space-sm);
  padding: var(--space-sm) var(--space-md); border-bottom: 1px solid var(--c-line-soft);
}
.we-title { flex: 1; min-width: 0; font-size: var(--text-base); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.we-clock { display: inline-flex; align-items: center; gap: var(--space-2xs); font-weight: 600; font-variant-numeric: tabular-nums; color: var(--c-text-2); }
.we-clock.low { color: var(--c-danger); }

.we-main {
  flex: 1; width: min(860px, 100%); margin: 0 auto; box-sizing: border-box;
  padding: var(--space-xl) var(--space-md);
  display: flex; flex-direction: column; gap: var(--space-md);
}
.we-ready { align-items: center; justify-content: center; min-height: 70vh; gap: var(--space-lg); }
.we-line { margin: 0; color: var(--c-text-2); font-size: var(--text-sm); }
.we-btns { display: flex; gap: var(--space-sm); }
.we-set { display: flex; gap: var(--space-md); font-size: var(--text-sm); color: var(--c-text-2); }
.we-set label { display: inline-flex; align-items: center; gap: var(--space-xs); }
.we-set select { border: 1px solid var(--c-line); border-radius: var(--radius-sm); background: var(--c-surface); color: var(--c-text); padding: 2px 6px; font: inherit; }

/* 题目卡片 */
.we-q { display: flex; flex-direction: column; align-items: center; gap: var(--space-xs); text-align: center; max-width: 640px; }
.we-q-title { margin: 0; font-size: var(--text-xl); font-weight: 600; line-height: 1.5; }
.we-q-prompt { margin: 0; font-size: var(--text-base); line-height: 1.7; color: var(--c-text-2); }
.we-q-hint { margin: 0; font-size: var(--text-sm); color: var(--c-text-3); }
.we-q.compact { align-items: flex-start; text-align: left; max-width: none; gap: var(--space-2xs); }
.we-q.compact .we-q-title { font-size: var(--text-base); }

/* 答题纸：大、行距宽，像考场的作文纸 */
.we-write { padding-top: var(--space-md); }
.we-sheet {
  flex: 1; min-height: 56vh; width: 100%; box-sizing: border-box; resize: vertical;
  padding: var(--space-md) var(--space-lg); border: 1px solid var(--c-line); border-radius: var(--radius-lg);
  background: var(--c-surface); color: var(--c-text);
  font: inherit; font-size: var(--text-base); line-height: 2;
  outline: none; transition: border-color var(--dur-base), box-shadow var(--dur-base);
}
.we-sheet:focus { border-color: var(--c-accent); box-shadow: 0 0 0 3px var(--c-accent-soft); }
.we-foot { display: flex; justify-content: flex-end; }
.we-words { font-size: var(--text-sm); color: var(--c-text-2); font-variant-numeric: tabular-nums; }
.short { color: var(--c-warn); }

/* 结果 */
.we-result { padding-top: var(--space-lg); }
.we-score { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-md); }
.we-band { font-size: 40px; font-weight: 800; font-variant-numeric: tabular-nums; line-height: 1; }
.we-score-meta { flex: 1; display: flex; flex-wrap: wrap; gap: var(--space-2xs) var(--space-sm); font-size: var(--text-sm); color: var(--c-text-2); }
.we-score-btns { display: flex; gap: var(--space-xs); }
.b-high { color: var(--c-success); }
.b-mid { color: var(--c-accent); }
.b-low { color: var(--c-warn); }

.we-crit { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: var(--space-sm) var(--space-md); }
.we-crit li { display: flex; gap: var(--space-sm); align-items: flex-start; }
.we-crit-band { flex-shrink: 0; min-width: 2.4em; font-size: var(--text-lg); font-weight: 700; font-variant-numeric: tabular-nums; }
.we-crit-body { min-width: 0; }
.we-crit-name { margin: 0; font-size: var(--text-sm); font-weight: 600; }
.we-crit-text { margin: 2px 0 0; font-size: var(--text-sm); line-height: 1.7; color: var(--c-text-2); }
.we-summary { margin: 0; font-size: var(--text-base); line-height: 1.8; }

.we-block { display: flex; flex-direction: column; gap: var(--space-xs); padding-top: var(--space-sm); border-top: 1px solid var(--c-line-soft); }
.we-h { margin: 0; font-size: var(--text-sm); font-weight: 600; color: var(--c-text-2); }
.we-h-row { display: flex; align-items: center; justify-content: space-between; }
.we-fix { display: flex; flex-direction: column; gap: 2px; padding: var(--space-2xs) 0; }
.we-fix-from { margin: 0; font-size: var(--text-sm); color: var(--c-text-3); text-decoration: line-through; text-decoration-color: color-mix(in srgb, var(--c-danger) 50%, transparent); }
.we-fix-to { margin: 0; font-size: var(--text-sm); color: var(--c-success); }
.we-fix-why { margin: 0; font-size: var(--text-xs); color: var(--c-text-2); line-height: 1.6; }
.we-miss { margin: 0; padding-left: 1.2em; font-size: var(--text-sm); line-height: 1.8; color: var(--c-text-2); }
.we-essay { margin: 0; font-size: var(--text-base); line-height: 1.9; }
.we-ref { display: flex; flex-direction: column; gap: 2px; padding: var(--space-2xs) 0; }
.we-ref-label { margin: 0; font-size: var(--text-xs); font-weight: 600; color: var(--c-text-3); }
.we-ref-zh { margin: 0; font-size: var(--text-sm); line-height: 1.7; color: var(--c-text-3); }
</style>

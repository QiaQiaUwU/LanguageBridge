<template>
  <div class="sm" :class="{ picking: phase === 'ready' && !setFolded }">
    <!-- 顶栏：返回 · 标题 · 进度 · 设置（照逐句听写的样子） -->
    <header class="sm-head">
      <BackLink label="返回" @back="leave" />
      <button v-if="phase === 'run'" class="ghost-btn small" title="结束并看结果" @click="finish(true)">结束</button>
      <div class="sm-title">{{ title }}</div>
      <span v-if="phase === 'run'" class="sm-count">{{ cursor + 1 }} / {{ items.length }}</span>
      <FoldToggle v-if="phase !== 'result' && !readonlyRecord" v-model:folded="setFolded" side="down" />
    </header>
    <div v-if="phase === 'run'" class="sm-bar"><div class="sm-bar-fill" :style="{ width: progressPct + '%' }"></div></div>

    <!-- 出题设置：按小标题勾词伙，改完点「出题」换一套 -->
    <section v-if="!setFolded && phase !== 'result'" class="sm-settings">
      <div class="sm-set-row">
        <label>题数
          <input class="sm-num" type="number" min="1" :max="MAX_COUNT" :value="mk.count" @change="setCount" />
        </label>
        <label class="sm-check"><input v-model="mk.marks" type="checkbox" />划线词</label>
        <label class="sm-check"><input v-model="mk.slots" type="checkbox" />词数提示</label>
        <span class="sm-picked" title="已选词伙"><i class="ri-checkbox-multiple-line"></i>{{ pickedPhrases.length }}</span>
      </div>
      <!-- 词伙：按书的目录分层（大作文 › 话题 › 教育 › 核心词伙 › 小标题），可以跨章多选；有下级的能折叠 -->
      <div v-if="tree.length" class="sm-picks">
        <div
          v-for="x in shownTree"
          :key="x.key"
          class="sm-pick"
          :class="{ group: x.kind === 'path', chapter: x.kind === 'chapter', on: pickState(x) === 'all' }"
          :style="{ '--d': x.depth }"
          :title="x.title"
        >
          <FoldToggle v-if="x.hasKids" class="sm-fold" side="down" :folded="folded.has(x.key)" @update:folded="toggleFold(x.key)" />
          <span v-else class="sm-fold-gap"></span>
          <label class="sm-pick-main">
            <input type="checkbox" :checked="pickState(x) === 'all'" :indeterminate.prop="pickState(x) === 'some'" @change="togglePickRow(x)" />
            <span class="sm-pick-name">{{ x.title }}</span>
          </label>
          <span class="sm-pick-cnt" title="词伙">{{ x.count }}</span>
        </div>
      </div>
      <EmptyState v-else />
    </section>

    <!-- 准备 -->
    <main v-if="phase === 'ready'" class="sm-main sm-ready">
      <span v-if="loading || generating" class="ui-spin"></span>
      <template v-else-if="draftLeft">
        <p class="sm-line">从第 {{ firstLeft + 1 }} 题开始 · 共 {{ draft?.items.length }} 题</p>
        <div class="sm-btns">
          <button class="start-btn" @click="resume">继续</button>
          <button class="ghost-btn" @click="restart">重新开始</button>
        </div>
      </template>
      <!-- 选好范围直接开始：这几个小标题下以前错的题 + 新题（先练还没覆盖到的词伙，不够才让 AI 出） -->
      <template v-else-if="pickedPhrases.length || bank.length">
        <p class="sm-line sm-plan">
          <span :title="`难度：${levelInfo(level).name}`"><i class="ri-bar-chart-line"></i>{{ level }}</span>
          <span v-if="planWrong" title="错题"><i class="ri-error-warning-line"></i>{{ planWrong }}</span>
          <span title="新题"><i class="ri-add-circle-line"></i>{{ roundN - planWrong }}</span>
        </p>
        <button class="start-btn" :disabled="!canStart" :title="canStart ? '' : '未配置 AI'" @click="beginRound">开始</button>
      </template>
      <EmptyState v-else />
    </main>

    <!-- 做题：卡片上摆提示，下面写 -->
    <!-- 做题：答题区在页面中间。只给中文，该用哪个词伙要自己想；提交后才亮出来 -->
    <main v-else-if="phase === 'run' && cur" class="sm-main sm-run">
      <div class="sm-stage">
        <p class="sm-prompt-text">{{ cur.prompt }}</p>

        <div v-if="mk.slots" class="sm-slots">
          <span
            v-for="(s, k) in slots"
            :key="k"
            class="sm-slot"
            :class="[s.state, { filled: s.typed }]"
            :style="{ minWidth: Math.max(1.6, s.word.length * 0.62) + 'em' }"
          >{{ s.typed ? s.typed : hintLevel > 0 ? s.word.slice(0, hintLevel) : '' }}</span>
        </div>

        <textarea
          ref="inputEl"
          v-model="typed"
          class="sm-input"
          :readonly="judged"
          rows="3"
          spellcheck="false"
          autocomplete="off"
          @keydown="onInputKey"
        ></textarea>

        <div v-if="judged" class="sm-judge">
          <div class="sm-score" :class="scoreClass(cur.accuracy)">{{ cur.accuracy }}</div>
          <div class="sm-judge-body">
            <p class="sm-ops"><OpsLine :ops="cur.ops" /></p>
            <div v-if="cur.uses?.length" class="sm-uses left" title="这句该用的词伙">
              <span v-for="u in cur.uses" :key="u" class="chip">{{ u }}</span>
            </div>
          </div>
        </div>

        <div class="sm-ctrl">
          <div class="sm-ctrl-side">
            <button class="ui-icon-btn" title="上一题" :disabled="cursor === 0" @click="go(-1)"><i class="ri-arrow-left-s-line"></i></button>
          </div>
          <div class="sm-ctrl-main">
            <button class="ghost-btn" :class="{ on: hintLevel > 0 }" :title="hintLevel >= 3 ? '收起' : '多露一个字母'" @click="hint">
              <i class="ri-lightbulb-line"></i>{{ hintLevel ? `提示 ${hintLevel}` : '提示' }}
            </button>
            <button class="start-btn sm-submit" @click="submit">
              {{ judged ? (cursor + 1 < items.length ? '下一题' : '结算') : '提交' }}
              <kbd>Enter</kbd>
            </button>
          </div>
          <div class="sm-ctrl-side right">
            <span v-if="runningScore != null" class="sm-live-score" title="已做题目的平均正确率">均 {{ runningScore }}</span>
            <button class="ui-icon-btn" title="下一题" :disabled="cursor + 1 >= items.length" @click="go(1)"><i class="ri-arrow-right-s-line"></i></button>
          </div>
        </div>
      </div>
      <p class="sm-keys">Enter 提交 · Shift+Enter 提示 · Ctrl+← → 换题 · Esc 退出</p>
    </main>

    <!-- 结算：每道题一行，没写对的下面挂 AI 批改 -->
    <main v-else-if="phase === 'result' && record" class="sm-main sm-result">
      <div class="sm-sum">
        <div class="sm-big" :class="scoreClass(record.accuracy)">{{ record.accuracy }}</div>
        <div class="sm-sum-grid">
          <span>{{ record.date }}</span>
          <span>{{ fmtDur(record.durationSec) }}</span>
          <span class="k-ok" title="对"><i class="ri-check-line"></i>{{ okCount }}</span>
          <span class="k-bad" title="错"><i class="ri-close-line"></i>{{ wrongItems.length }}</span>
          <span v-if="record.level" :title="`难度：${levelInfo(record.level).name}`"><i class="ri-bar-chart-line"></i>{{ record.level }}<template v-if="record.nextLevel && record.nextLevel !== record.level"><i :class="record.nextLevel > record.level ? 'ri-arrow-right-up-line' : 'ri-arrow-right-down-line'" :title="`下一轮：${levelInfo(record.nextLevel).name}`"></i>{{ record.nextLevel }}</template></span>
        </div>
        <div class="sm-sum-btns">
          <div class="seg">
            <button :class="{ on: resultView === 'all' }" @click="resultView = 'all'">全部</button>
            <button :class="{ on: resultView === 'wrong' }" @click="resultView = 'wrong'">错题</button>
          </div>
          <button v-if="!readonlyRecord && draftLeft" class="ghost-btn small" :title="`剩 ${draft?.items.length} 题`" @click="resume">继续</button>
          <button v-if="!readonlyRecord && wrongItems.length" class="ghost-btn small" @click="retryWrong">重练错题</button>
          <button v-if="!readonlyRecord" class="ghost-btn small" title="错题 + 新题再来一轮" :disabled="!canStart" @click="beginRound">再练</button>
          <button v-if="unreviewed.length && !reviewing" class="ghost-btn small" :disabled="!aiOk" :title="aiOk ? '' : '未配置 AI'" @click="runReview">批改</button>
          <span v-if="reviewing" class="ui-spin" title="批改中"></span>
          <button class="ghost-btn small" @click="exportText">导出</button>
        </div>
      </div>

      <ol class="sm-list">
        <li v-for="(it, k) in shownItems" :key="k" class="sm-row" :class="{ perfect: isOk(it) }">
          <span class="sm-no">{{ record.items.indexOf(it) + 1 }}</span>
          <div class="sm-row-body">
            <p class="sm-row-prompt">{{ it.prompt }}</p>
            <div v-if="it.uses?.length" class="sm-uses left">
              <span v-for="u in it.uses" :key="u" class="chip">{{ u }}</span>
            </div>
            <p class="sm-ops"><OpsLine :ops="it.ops" /></p>
            <p v-if="it.accuracy < 100" class="sm-mine">{{ it.skipped ? '跳过' : it.typed }}</p>
            <!-- 换了种说法但语法意思都对：满分，标一下和参考句差在哪，顺便学语法 -->
            <div v-if="it.review" class="sm-review" :class="{ ok: it.review.ok }">
              <i :class="it.review.ok ? 'ri-check-double-line' : 'ri-quill-pen-line'" :title="it.review.ok ? '这样写也对' : 'AI 批改'"></i>
              <div class="sm-review-body">
                <p v-if="it.review.explain" class="sm-review-text">{{ it.review.explain }}</p>
                <p v-if="it.review.better && !it.review.ok" class="sm-better">{{ it.review.better }}</p>
                <!-- 参考句里有、自己没用上的句式：讲怎么用 -->
                <p v-if="it.review.grammar" class="sm-grammar"><i class="ri-book-open-line" title="语法点"></i>{{ it.review.grammar }}</p>
              </div>
            </div>
          </div>
          <span v-if="it.hints" class="sm-row-hint" title="提示次数"><i class="ri-lightbulb-line"></i>{{ it.hints }}</span>
          <span class="sm-row-score" :class="scoreClass(finalScore(it))" :title="it.review ? 'AI 批改' : ''">{{ finalScore(it) }}</span>
        </li>
      </ol>
    </main>
  </div>
</template>

<script setup lang="ts">
/**
 * 造句练习：作文、词伙这类没有音频的文章，用 AI 出题练写。
 *
 * 界面照逐句听写（SentenceDictation.vue）的样子：顶栏、进度条、设置抽屉、一题一张卡、Enter 提交、结算列表；
 * 但它是单独的一个练习：题目由 AI 按范文和词伙出（shared/core/sentenceMaking.ts），没有播放；
 * 结算后没写对的题一起交给 AI 批改，讲错在哪、给改好的写法。记录单独一类（MakingRecord）。
 */
import { readJson } from '@/shared/core/safeStorage'
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useReaderStore } from './stores/readerStore'
import { useAgentChatStore } from '@/shared/stores/agentChatStore'
import OpsLine from './components/OpsLine.vue'
import type { Article } from '@/shared/types/Article'
import { tokenize } from '@/shared/core/wordAlign'
import { saveStudyRecord, getStudyRecord, newRecordId, todayStr, type MakingItem, type MakingRecord } from '@/shared/core/studyRecords'
import { recordReview } from '@/shared/core/activityLog'
import { toast } from '@/shared/core/toast'
import { askAi } from '@/shared/core/aiClient'
import { isAiConfigured } from '@/shared/core/aiSettings'
import { extractJson } from '@/shared/core/scenarioLearning'
import { extractJsonArray } from '@/shared/core/aiEnrich'
import {
  phraseSections, pickPhrases, generateMakeSet, judgeMake, reviewMakeAnswers, bankFor, mergeBank, pickRound, planRound, finalScore,
  levelInfo, nextLevel, type MakeItem
} from '@/shared/core/sentenceMaking'

const route = useRoute()
const router = useRouter()
const reader = useReaderStore()
const agentChat = useAgentChatStore()

const readonlyRecord = computed(() => route.name === 'MakingRecord')
const articleId = computed(() => String(route.params.id || record.value?.articleId || ''))
const article = computed(() => reader.articles.find(a => a.id === articleId.value) || null)
const title = computed(() => record.value?.articleTitle || article.value?.title || '造句')

/* ---------- 设置 ---------- */
const CFG_KEY = 'lb-sentence-making-cfg'
const mk = reactive({ count: 8, marks: false, slots: false, strict: false })
try { Object.assign(mk, readJson(CFG_KEY, {} as any)) } catch { /* 坏配置忽略 */ }
watch(mk, v => localStorage.setItem(CFG_KEY, JSON.stringify(v)), { deep: true })
/** 题数自己填（和逐句听写的范围框同一个样子）：取整，1 ~ MAX_COUNT；填空或乱填回到原来的数 */
const MAX_COUNT = 100
const clampCount = (v: unknown, dflt = 8) => {
  const n = Math.round(Number(v))
  return Number.isFinite(n) && n >= 1 ? Math.min(MAX_COUNT, n) : dflt
}
mk.count = clampCount(mk.count)
const roundN = computed(() => clampCount(mk.count))
function setCount(e: Event) {
  const el = e.target as HTMLInputElement
  mk.count = clampCount(el.value, mk.count)
  el.value = String(mk.count)
}
const setFolded = ref(true)
const loading = ref(true)
const aiOk = computed(() => isAiConfigured())

/** 同一本书的各章：词伙按整本书的小标题勾 */
const bookArticles = computed<Article[]>(() => {
  const a = article.value
  const book = a?.partOfBook ? reader.articles.find(x => x.id === a.partOfBook) : null
  if (!book) return a ? [a] : []
  return (book.chapterIds || []).map(id => reader.articles.find(x => x.id === id)).filter(Boolean) as Article[]
})
/** 勾词伙的列表：章 + 章里有词伙的小标题 */
const sections = computed(() => phraseSections(bookArticles.value))
/** 勾了哪些（PhraseSection.key）。按书记住，下次进来还是这几项 */
const picks = ref<string[]>([])
const PICK_KEY = computed(() => `lb-sm-picks:${article.value?.partOfBook || articleId.value}`)
function togglePick(key: string) {
  picks.value = picks.value.includes(key) ? picks.value.filter(k => k !== key) : [...picks.value, key]
  localStorage.setItem(PICK_KEY.value, JSON.stringify(picks.value))
}
/** 默认：上次出题勾的；没有就是当前这一章 */
function initPicks() {
  const valid = new Set(sections.value.map(x => x.key))
  let got: string[] = []
  try { got = readJson(PICK_KEY.value, [] as string[]) } catch { /* 忽略 */ }
  got = got.filter(k => valid.has(k))
  if (!got.length && article.value && valid.has(`${article.value.id}:-1`)) got = [`${article.value.id}:-1`]
  picks.value = got
}
/**
 * 勾词伙的树：书的目录层级（tocPath）在上面，下面是章、章里的小标题。
 * 原来只有章 + 小标题一列平铺，好几个话题都叫「1，核心词伙」，看不出是哪个话题的。
 */
interface PickRow { key: string; title: string; depth: number; count: number; kind: 'path' | 'chapter' | 'sec'; keys: string[]; up: string[]; hasKids: boolean }
const tree = computed<PickRow[]>(() => {
  const rows: PickRow[] = []
  const stack: PickRow[] = []
  const push = (r: Omit<PickRow, 'up' | 'hasKids'>) => {
    while (stack.length && stack[stack.length - 1].depth >= r.depth) stack.pop()
    const row: PickRow = { ...r, up: stack.map(x => x.key), hasKids: false }
    if (stack.length) stack[stack.length - 1].hasKids = true
    for (const a of stack) if (a.kind === 'path' && r.kind === 'chapter') { a.count += r.count; a.keys.push(r.key) }
    rows.push(row)
    stack.push(row)
  }
  for (const x of sections.value) {
    const path = bookArticles.value.find(a => a.id === x.articleId)?.tocPath || []
    if (x.depth === 0) {
      path.forEach((t, k) => {
        const key = `p:${path.slice(0, k + 1).join('\u0001')}`
        if (!stack.some(r => r.key === key)) push({ key, title: t, depth: k, count: 0, kind: 'path', keys: [] })
      })
    }
    push({ key: x.key, title: x.title, depth: path.length + x.depth, count: x.count, kind: x.depth ? 'sec' : 'chapter', keys: [x.key] })
  }
  return rows
})
/** 勾选状态：目录层看下面的章全勾了没有；勾了下级的上级显示半勾 */
function pickState(x: PickRow): 'all' | 'some' | '' {
  const on = new Set(picks.value)
  if (x.kind !== 'path' && on.has(x.key)) return 'all'
  if (x.kind === 'path' && x.keys.length && x.keys.every(k => on.has(k))) return 'all'
  if (x.kind === 'sec' && x.up.some(k => on.has(k))) return 'all'
  return tree.value.some(r => r.up.includes(x.key) && on.has(r.key)) ? 'some' : ''
}
function togglePickRow(x: PickRow) {
  if (x.kind !== 'path') { togglePick(x.key); return }
  const all = pickState(x) === 'all'
  const under = new Set(tree.value.filter(r => r.up.includes(x.key)).map(r => r.key))
  picks.value = all ? picks.value.filter(k => !under.has(k)) : [...picks.value.filter(k => !under.has(k)), ...x.keys]
  localStorage.setItem(PICK_KEY.value, JSON.stringify(picks.value))
}
/** 折叠：按书记住；第一次进来只展开勾了东西的那几支 */
const folded = ref(new Set<string>())
const FOLD_KEY = computed(() => `lb-sm-fold:${article.value?.partOfBook || articleId.value}`)
function initFold() {
  let saved: string[] | null = null
  try { saved = readJson<string[] | null>(FOLD_KEY.value, null) } catch { /* 忽略 */ }
  if (saved) { folded.value = new Set(saved); return }
  const open = new Set(tree.value.filter(r => picks.value.includes(r.key)).flatMap(r => r.up))
  folded.value = new Set(tree.value.filter(r => r.hasKids && !open.has(r.key)).map(r => r.key))
}
function toggleFold(key: string) {
  const next = new Set(folded.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  folded.value = next
  localStorage.setItem(FOLD_KEY.value, JSON.stringify([...next]))
}
const shownTree = computed(() => tree.value.filter(r => !r.up.some(k => folded.value.has(k))))
const pickedPhrases = computed(() => pickPhrases(bookArticles.value, picks.value))
/** 题库里属于勾的这几个小标题的题 */
const bank = computed(() => bankFor(bookArticles.value, picks.value))
/** 难度（1~5）：按书记住，每轮结算后按最终平均分升降 */
const LEVEL_KEY = computed(() => `lb-sm-level:${article.value?.partOfBook || articleId.value}`)
const level = ref(1)
function loadLevel() {
  try { level.value = levelInfo(Number(readJson(LEVEL_KEY.value, 1 as any)) || 1).n } catch { level.value = 1 }
}
/** 一轮只调一次（批改完按批改后的分；没配 AI 就按结算时的分） */
let levelAppliedFor = ''
function applyLevel(rec: MakingRecord) {
  if (readonlyRecord.value || levelAppliedFor === rec.id) return
  levelAppliedFor = rec.id
  // 错题：低于 80 分的（实质性的错），只拼错的不算
  const wrongRatio = rec.items.length ? rec.items.filter(i => i.skipped || finalScore(i) < 80).length / rec.items.length : 0
  const next = nextLevel(rec.level || level.value, rec.accuracy, wrongRatio)
  level.value = next
  localStorage.setItem(LEVEL_KEY.value, JSON.stringify(next))
  if (record.value?.id === rec.id) record.value = { ...record.value, nextLevel: next }
}

/** 这一轮怎么组：错题几道、用题库里没做过的几道、还要 AI 新出几道 */
const roundPlan = computed(() => planRound(bank.value, pickedPhrases.value, roundN.value))
const planWrong = computed(() => roundPlan.value.reuse.filter(x => x.done && x.ok === false).length)
const canStart = computed(() => roundPlan.value.reuse.length > 0 || (aiOk.value && pickedPhrases.value.length > 0))

/* ---------- 状态 ---------- */
type Phase = 'ready' | 'run' | 'result'
const phase = ref<Phase>('ready')
const items = ref<MakingItem[]>([])
const cursor = ref(0)
const typed = ref('')
const judged = ref(false)
const hintLevel = ref(0)
const startedAt = ref(0)
const record = ref<MakingRecord | null>(null)
const resultView = ref<'all' | 'wrong'>('all')
const inputEl = ref<HTMLTextAreaElement | null>(null)
const generating = ref(false)
const reviewing = ref(false)

const cur = computed(() => items.value[cursor.value])
const progressPct = computed(() => items.value.length ? Math.round((cursor.value / items.value.length) * 100) : 0)
const runningScore = computed(() => {
  const done = items.value.filter(i => i.ops.length)
  return done.length ? Math.round(done.reduce((s, i) => s + i.accuracy, 0) / done.length) : null
})

/* 词数提示：打一个词填一格（和听写一样，正在打的那个词不判） */
const slotWords = computed(() => tokenize(cur.value?.answer || ''))
const normTok = (w: string) => w.toLowerCase().replace(/[^a-z0-9']/g, '')
const slots = computed(() => {
  const got = tokenize(typed.value)
  return slotWords.value.map((word, i) => {
    const t = got[i] || ''
    const done = i < got.length - 1 || /\s$/.test(typed.value) || judged.value
    const state = !t || !done ? '' : normTok(t) === normTok(word) ? 'ok' : 'bad'
    return { word, typed: t, state }
  })
})

/** 对：全对，或者 AI 批改说意思和语法都对 */
/** 对：分数（有批改按批改）是满分 */
const isOk = (i: MakingItem) => finalScore(i) === 100
const wrongItems = computed(() => (record.value?.items || []).filter(i => !isOk(i)))
const okCount = computed(() => (record.value?.items || []).filter(isOk).length)
const shownItems = computed(() => (resultView.value === 'wrong' ? wrongItems.value : record.value?.items || []))
/** 写了但没全对、还没批改过的（没写的跳过：没东西可改） */
const unreviewed = computed(() => (record.value?.items || []).filter(i => i.accuracy < 100 && !i.skipped && i.typed.trim() && !i.review))

/* ---------- 出题 ---------- */
/**
 * 要 JSON 的调用：jsonOnly 让 aiClient 先剥掉思考模型的 <think> 段（不然花括号混在推理里解析不出来），
 * 超时放宽到 3 分钟（和教材、清洗这些长生成一样）。最后一次的原始回复留着，解析不出来时打到控制台。
 */
let lastReply = ''
const askJson = async (p: string) => (lastReply = await askAi(p, undefined, 4000, 180_000, true))
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** 新题按词伙所在的章并进各章的题库 */
async function saveToBank(add: MakeItem[]) {
  const byArt = new Map<string, MakeItem[]>()
  for (const it of add) {
    const id = it.at[0]?.slice(0, it.at[0].lastIndexOf(':'))
    if (!id) continue
    byArt.set(id, [...(byArt.get(id) || []), it])
  }
  for (const [id, list] of byArt) {
    const a = reader.articles.find(x => x.id === id)
    if (a) await reader.saveArticle({ ...a, makeBank: mergeBank(a.makeBank || [], list) })
  }
}

/**
 * 开始一轮：错题 + 题库里没做过的 + AI 新出的（先练还没覆盖到的词伙）。
 * AI 没配好或出题失败时，有多少旧题先做多少。
 */
async function beginRound() {
  const a = article.value
  if (!a || generating.value) return
  const plan = roundPlan.value
  let extra: MakeItem[] = []
  if (plan.need > 0 && aiOk.value && plan.target.length) {
    const words = mk.marks
      ? [...new Set((a.marks || []).filter(m => !m.style).map(m => m.text.trim()).filter(t => /^[A-Za-z][A-Za-z' -]{1,40}$/.test(t)))]
      : []
    generating.value = true
    try {
      extra = (await generateMakeSet(plan.target, words, plan.need, askJson, extractJson, level.value)).slice(0, plan.need)
      if (extra.length) await saveToBank(extra)
      else {
        console.warn('[造句] AI 的回复里解析不出题目：', lastReply)
        toast('AI 返回的内容里没有可用的题', 'error')
      }
    } catch (e) {
      console.warn('[造句] 出题失败：', e, lastReply)
      toast('出题失败：' + errText(e), 'error')
    } finally {
      generating.value = false
    }
  }
  const list = [...plan.reuse, ...extra]
  if (!list.length) return
  clearDraft()
  setFolded.value = true
  start(list.map(toItem))
}

/* ---------- 进度草稿：中途离开下次接着做 ---------- */
const DRAFT_KEY = computed(() => `lb-sm-draft:${articleId.value}`)
interface Draft { items: MakingItem[]; cursor: number; startedAt: number }
const draft = ref<Draft | null>(null)
function loadDraft() {
  try { draft.value = readJson(DRAFT_KEY.value, null as any) } catch { draft.value = null }
  // 旧格式的进度（词伙默写题）丢掉
  if (draft.value && !draft.value.items?.every(i => Array.isArray(i.uses))) clearDraft()
  // 题全做了、只是没点结算：这一轮记进学习记录，不再问继续
  else if (draft.value?.items.length && !draftLeft.value) {
    const d = draft.value
    clearDraft()
    settleQuietly(d.items, d.startedAt)
  }
}
function saveDraft() {
  if (phase.value !== 'run') return
  localStorage.setItem(DRAFT_KEY.value, JSON.stringify({ items: items.value, cursor: cursor.value, startedAt: startedAt.value }))
}
function clearDraft() { localStorage.removeItem(DRAFT_KEY.value); draft.value = null }
/** 这一题做过了：提交过（有比对结果），或者结算时记成跳过 */
const answered = (i: MakingItem) => i.ops.length > 0 || !!i.skipped
/**
 * 还有没做的题才算「没做完」。
 * 原来只看停在第几题：最后一题交了、没点「结算」就退出（返回、Esc、点侧栏），存下的进度停在最后一题，
 * 下次进来还是「从第 19 题开始 · 共 19 题」—— 明明这一轮已经做完了（2026-11-12 用户截图）。
 */
const draftLeft = computed(() => !!draft.value?.items.some(i => !answered(i)))

const firstLeft = computed(() => Math.max(0, draft.value?.items.findIndex(i => !answered(i)) ?? 0))

/**
 * 不进结算页、悄悄把一轮记下：题全做了但没点「结算」就离开的（退出时、或下次进来时发现）。
 * 和结算一样存学习记录、记复习、记回题库；不跑 AI 批改（人已经不在这一页了）。
 */
async function settleQuietly(list: MakingItem[], started: number) {
  const done = JSON.parse(JSON.stringify(list)) as MakingItem[]
  for (const it of done) if (!it.ops.length) { it.skipped = true; judge(it, it.typed || '') }
  const rec: MakingRecord = {
    id: newRecordId('make'),
    type: 'making',
    articleId: articleId.value,
    articleTitle: article.value?.title || '',
    date: todayStr(),
    createdAt: new Date().toISOString(),
    durationSec: Math.round((Date.now() - started) / 1000),
    items: done,
    accuracy: Math.round(done.reduce((s, i) => s + i.accuracy, 0) / Math.max(1, done.length)),
    level: level.value
  }
  try {
    await saveStudyRecord(rec)
    for (const it of done) if (!it.skipped) await recordReview(it.accuracy === 100)
    await markBank(done, true)
    toast('上一轮已做完，记进了学习记录', 'ok')
  } catch (e) {
    console.warn('[造句] 补记上一轮失败：', e)
  }
}

/* ---------- 做题 ---------- */
function toItem(m: MakeItem): MakingItem {
  return { prompt: m.zh, answer: m.en, uses: m.uses || [], at: m.at, typed: '', ops: [], accuracy: 0 }
}
const fresh = (i: MakingItem): MakingItem => ({ prompt: i.prompt, answer: i.answer, uses: i.uses || [], at: i.at, typed: '', ops: [], accuracy: 0 })

/** 开始：默认从题库挑一轮（上次错的先来、再是没做过的）；重练错题、刚出的新题直接传进来 */
function start(list?: MakingItem[]) {
  items.value = (list?.length ? list.map(fresh) : pickRound(bank.value, roundN.value).map(toItem))
  if (!items.value.length) { phase.value = 'ready'; return }
  cursor.value = 0
  startedAt.value = Date.now()
  record.value = null
  phase.value = 'run'
  clearDraft()
  enter()
}
/** 重新开始：丢掉没做完的进度，回到选小标题、出题的地方（设置展开），不直接开下一轮 */
function restart() {
  clearDraft()
  phase.value = 'ready'
  setFolded.value = false
}
function resume() {
  const d = draft.value
  if (!d?.items.length) return
  items.value = d.items
  // 从第一道还没做的题接着来
  const first = d.items.findIndex(i => !answered(i))
  cursor.value = first >= 0 ? first : Math.min(d.cursor, d.items.length - 1)
  startedAt.value = d.startedAt
  phase.value = 'run'
  enter()
}
function enter() {
  const it = cur.value
  typed.value = it?.typed || ''
  judged.value = !!it && (it.ops.length > 0 || !!it.skipped)
  hintLevel.value = 0
  nextTick(() => inputEl.value?.focus())
}

function judge(it: MakingItem, text: string) {
  it.typed = text.trim()
  const r = judgeMake(it.answer, it.typed, mk.strict)
  it.ops = r.ops
  it.accuracy = r.accuracy
}

function submit() {
  const it = cur.value
  if (!it) return
  if (judged.value) { next(); return }
  judge(it, typed.value)
  judged.value = true
  saveDraft()
}
function next() {
  if (cursor.value + 1 >= items.value.length) { finish(); return }
  cursor.value++
  enter()
}
function go(d: number) {
  const to = cursor.value + d
  if (to < 0 || to >= items.value.length) return
  // 离开前把没提交的输入也存下
  if (cur.value) {
    if (!judged.value && typed.value.trim()) judge(cur.value, typed.value)
    else if (!judged.value) cur.value.typed = typed.value
  }
  cursor.value = to
  saveDraft()
  enter()
}
/** 提示：每点一次多露一个字母，露到三个后再点就收起 */
function hint() {
  hintLevel.value = hintLevel.value >= 3 ? 0 : hintLevel.value + 1
  if (hintLevel.value && cur.value) cur.value.hints = (cur.value.hints || 0) + 1
  if (hintLevel.value) mk.slots = true
  nextTick(() => inputEl.value?.focus())
}

/**
 * 结算。early = true 是中途「结束」：只结算做过的，剩下的留成草稿下次接着做。
 */
async function finish(early = false) {
  if (early) {
    const c = cur.value
    const done = cursor.value + (c && (c.ops.length || c.typed.trim() || typed.value.trim()) ? 1 : 0)
    if (c && !judged.value && typed.value.trim()) judge(c, typed.value)
    if (!done) { toast('还没有作答', 'error'); return }
    if (done < items.value.length) {
      const rest: Draft = { items: items.value.slice(done), cursor: 0, startedAt: startedAt.value }
      items.value = items.value.slice(0, done)
      localStorage.setItem(DRAFT_KEY.value, JSON.stringify(rest))
      draft.value = rest
      await settle()
      return
    }
  }
  await settle()
}

async function settle() {
  for (const it of items.value) {
    if (it.ops.length) continue
    // 没提交也没输入就翻过去的算跳过：结算里标「跳过」，也不计入复习
    if (!it.typed.trim()) it.skipped = true
    judge(it, it.typed)
  }
  const rec: MakingRecord = {
    id: newRecordId('make'),
    type: 'making',
    articleId: articleId.value,
    articleTitle: article.value?.title || '',
    date: todayStr(),
    createdAt: new Date().toISOString(),
    durationSec: Math.round((Date.now() - startedAt.value) / 1000),
    items: JSON.parse(JSON.stringify(items.value)),
    accuracy: Math.round(items.value.reduce((s, i) => s + i.accuracy, 0) / Math.max(1, items.value.length)),
    level: level.value
  }
  record.value = rec
  phase.value = 'result'
  resultView.value = 'all'
  if (!draftLeft.value) clearDraft()
  try {
    await saveStudyRecord(rec)
    for (const it of items.value) if (!it.skipped) await recordReview(it.accuracy === 100)
    toast('已保存到学习记录', 'ok')
  } catch (e) {
    toast('保存失败：' + (e instanceof Error ? e.message : String(e)), 'error')
  }
  await markBank(items.value, true)
  if (aiOk.value) await runReview()
  // 难度：批改过就按批改后的分，没批改按逐词比的分
  if (record.value) {
    applyLevel(record.value)
    try { await saveStudyRecord(JSON.parse(JSON.stringify(record.value))) } catch { /* 记录已经存过一次，这次只是补上下一级 */ }
  }
}

/**
 * 做完记回题库：做过几次、这次对没对。批改说可以的，回头再把「对」补上（不再加次数）。
 * 按参考英文在题用到的那几章的题库里找。
 */
async function markBank(list: MakingItem[], countIt: boolean) {
  const touched = new Map<string, MakeItem[]>()
  for (const it of list) {
    if (it.skipped) continue
    const ok = finalScore(it) === 100
    for (const id of new Set((it.at || []).map(x => x.slice(0, x.lastIndexOf(':'))))) {
      const a = reader.articles.find(x => x.id === id)
      const bankList = touched.get(id) || (a?.makeBank ? a.makeBank.map(b => ({ ...b })) : null)
      if (!bankList) continue
      const b = bankList.find(x => x.en === it.answer)
      if (!b) continue
      if (countIt) b.done = (b.done || 0) + 1
      if (countIt || ok) b.ok = ok
      touched.set(id, bankList)
    }
  }
  try {
    for (const [id, bankList] of touched) {
      const a = reader.articles.find(x => x.id === id)
      if (a) await reader.saveArticle({ ...a, makeBank: bankList })
    }
  } catch (e) { console.warn('[造句] 题库记录失败：', e) }
}

/* ---------- AI 批改：意思和语法对的算对；不对的讲错在哪、给一句改好的 ---------- */
async function runReview() {
  const rec = record.value
  const list = unreviewed.value
  if (!rec || !list.length || reviewing.value) return
  reviewing.value = true
  try {
    const got = await reviewMakeAnswers(
      list.map(i => ({ prompt: i.prompt, answer: i.answer, typed: i.typed, uses: i.uses || [] })),
      askJson,
      t => extractJsonArray(t) ?? extractJson(t)
    )
    let n = 0
    list.forEach((it, k) => { if (got[k]) { it.review = got[k]!; n++ } })
    if (!n) {
      console.warn('[造句] AI 的回复里解析不出批改：', lastReply)
      toast('AI 返回的内容里没有批改', 'error')
      return
    }
    // 总分也按批改后的分重算
    const acc = Math.round(rec.items.reduce((sum, i) => sum + finalScore(i), 0) / Math.max(1, rec.items.length))
    record.value = { ...rec, items: [...rec.items], accuracy: acc }
    await saveStudyRecord(JSON.parse(JSON.stringify(record.value)))
    await markBank(list.filter(i => i.review?.ok), false)
  } catch (e) {
    console.warn('[造句] 批改失败：', e, lastReply)
    toast('批改失败：' + errText(e), 'error')
  } finally {
    reviewing.value = false
  }
}

function retryWrong() {
  if (wrongItems.value.length) start(wrongItems.value)
}

function exportText() {
  const r = record.value
  if (!r) return
  const mark = (o: { kind: string; src?: string; typed?: string }) =>
    o.kind === 'ok' ? o.src : o.kind === 'miss' ? `[${o.src}]` : o.kind === 'extra' ? `{+${o.typed}}` : `${o.src}(${o.typed})`
  const lines = [
    `# ${r.articleTitle} 造句 ${r.date}`,
    `正确率 ${r.accuracy} · 用时 ${fmtDur(r.durationSec)}`,
    '',
    ...r.items.flatMap((i, k) => [
      `${k + 1}. ${i.prompt}${i.uses?.length ? `（${i.uses.join('; ')}）` : ''}`,
      `   ${i.ops.map(mark).join(' ')}  ${finalScore(i)}`,
      ...(i.accuracy < 100 ? [`   ${i.skipped ? '跳过' : i.typed}`] : []),
      ...(i.review ? [`   批改：${i.review.ok ? '可以。' : ''}${i.review.explain}${i.review.better && !i.review.ok ? ` → ${i.review.better}` : ''}`] : [])
    ])
  ]
  const blob = new Blob([lines.join('\n')], { type: 'text/markdown' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `造句-${r.articleTitle}-${r.date}.md`
  a.click()
  URL.revokeObjectURL(a.href)
}

/* ---------- 给 AI 助手的页面内容 ---------- */
/**
 * 做题时只报题目和自己正在写的（不剧透参考答案）；结算后报每一题的中文、该用的词伙、自己写的、参考、分数和批改，
 * 问「我的水平怎么样」「讲讲第 3 题」它都看得到。
 */
function reportContext() {
  const lv = levelInfo(level.value)
  const head = `当前页面：造句练习（${title.value}），用学过的词伙看中文写英文。难度第 ${lv.n} 级（共 5 级，${lv.name}）。`
  let body = ''
  if (phase.value === 'run' && cur.value) {
    body = `正在做第 ${cursor.value + 1}/${items.value.length} 题（还没交，不要直接给答案）。\n题目：${cur.value.prompt}\n学生正在写：${typed.value || '（还没写）'}`
  } else if (phase.value === 'result' && record.value) {
    const r = record.value
    body = `这一轮结果：${r.items.length} 题，总分 ${r.accuracy}，用时 ${fmtDur(r.durationSec)}${r.nextLevel ? `，下一轮难度第 ${r.nextLevel} 级` : ''}。\n` +
      r.items.map((it, k) => [
        `${k + 1}. ${it.prompt}（词伙：${(it.uses || []).join('; ') || '无'}）`,
        `   学生：${it.skipped ? '（跳过）' : it.typed}`,
        `   参考：${it.answer}`,
        `   分数：${finalScore(it)}${it.review ? `；批改：${it.review.ok ? '可以。' : ''}${it.review.explain}${it.review.better && !it.review.ok ? ` → ${it.review.better}` : ''}${it.review.grammar ? `；语法点：${it.review.grammar}` : ''}` : ''}`
      ].join('\n')).join('\n')
  } else {
    body = `准备页：勾了 ${picks.value.length} 个小标题、${pickedPhrases.value.length} 条词伙。`
  }
  agentChat.setPageContext(`${head}\n${body}`)
}
watch(() => [phase.value, cursor.value, typed.value, record.value, level.value, picks.value.length], reportContext, { deep: false })

/* ---------- 键盘 ---------- */
function onInputKey(e: KeyboardEvent) {
  if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); hint(); return }
  if (e.key === 'Enter') { e.preventDefault(); submit() }
}
function onKey(e: KeyboardEvent) {
  if (phase.value !== 'run') return
  if (e.ctrlKey && e.key === 'ArrowLeft') { e.preventDefault(); go(-1); return }
  if (e.ctrlKey && e.key === 'ArrowRight') { e.preventDefault(); go(1); return }
  if (e.key === 'Escape') leave()
}

function leave() {
  if (phase.value === 'run') {
    // 题都做了只是没点结算：直接记下，不问、不留进度
    if (items.value.length && items.value.every(answered)) {
      settleQuietly(items.value, startedAt.value)
      phase.value = 'ready'
      clearDraft()
    } else {
      saveDraft()
      if (!confirm('退出练习？')) return
    }
  }
  if (readonlyRecord.value) router.push('/study-notes')
  else {
    reader.selectArticle(articleId.value)
    router.push('/reading')
  }
}

/* ---------- 工具 ---------- */
function scoreClass(v: number) { return v === 100 ? 's-full' : v >= 80 ? 's-good' : v >= 50 ? 's-mid' : 's-low' }
function fmtDur(s: number) { const m = Math.floor(s / 60); return m ? `${m} 分 ${s % 60} 秒` : `${s} 秒` }

onMounted(async () => {
  window.addEventListener('keydown', onKey)
  if (readonlyRecord.value) {
    const r = await getStudyRecord(String(route.params.rid || ''))
    if (r && r.type === 'making') { record.value = r; phase.value = 'result' }
    loading.value = false
    reportContext()
    if (!reader.articles.length) reader.loadArticles()
    return
  }
  if (!reader.articles.length) await reader.loadArticles()
  initPicks()
  initFold()
  loadLevel()
  loadDraft()
  loading.value = false
  // 停在准备页：有没做完的进度就问继续还是重新开始；没有就把范围展开，选好了点「开始」
  if (!draftLeft.value) setFolded.value = false
  reportContext()
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  // 点侧栏离开（不走 leave）：题都做了就记下，否则存进度
  if (phase.value === 'run' && items.value.length && items.value.every(answered)) {
    settleQuietly(items.value, startedAt.value)
    phase.value = 'ready'
    clearDraft()
  }
  saveDraft()
  agentChat.setPageContext('')
})
</script>

<style scoped>
.sm { min-height: 100%; display: flex; flex-direction: column; background: var(--c-bg); color: var(--c-text); }
.sm-head {
  display: flex; align-items: center; gap: var(--space-sm);
  padding: var(--space-sm) var(--space-md); border-bottom: 1px solid var(--c-line-soft);
}
.sm-title { flex: 1; min-width: 0; font-size: var(--text-base); font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sm-count { color: var(--c-text-2); font-size: var(--text-sm); font-variant-numeric: tabular-nums; }
.sm-bar { height: 3px; background: var(--c-surface-2); }
.sm-bar-fill { height: 100%; background: var(--c-accent); transition: width var(--dur-slow) var(--ease-std); }

.sm-settings {
  display: flex; flex-wrap: wrap; gap: var(--space-sm) var(--space-md); align-items: center;
  padding: var(--space-sm) var(--space-md); background: var(--c-surface-2); font-size: var(--text-sm);
}
.sm-set-row label { display: inline-flex; align-items: center; gap: var(--space-xs); color: var(--c-text-2); }
.sm-num { width: 4.5em; padding: 2px 6px; border: 1px solid var(--c-line); border-radius: var(--radius-sm); background: var(--c-surface); color: var(--c-text); font: inherit; }
.sm-settings select { max-width: 16em; border: 1px solid var(--c-line); border-radius: var(--radius-sm); background: var(--c-surface); color: var(--c-text); padding: 2px 6px; font: inherit; }

.sm-main {
  flex: 1; width: min(860px, 100%); margin: 0 auto; box-sizing: border-box;
  padding: var(--space-xl) var(--space-md);
  display: flex; flex-direction: column; align-items: center; gap: var(--space-md);
}
.sm-ready { justify-content: center; }
.sm-line { margin: 0; color: var(--c-text-2); font-size: var(--text-sm); }
.sm-plan { display: flex; gap: var(--space-md); font-variant-numeric: tabular-nums; }
.sm-plan i { vertical-align: -2px; margin-right: 2px; color: var(--c-text-3); }
.sm-btns { display: flex; gap: var(--space-sm); }

/* 做题：答题区上下居中，快捷键贴底 */
.sm-run { min-height: 70vh; padding-top: var(--space-md); padding-bottom: var(--space-md); }
.sm-stage {
  width: min(720px, 100%); margin: auto 0;
  display: flex; flex-direction: column; align-items: center; gap: var(--space-lg);
}
.sm-prompt-text { margin: 0; font-size: var(--text-xl); font-weight: 500; line-height: 1.6; text-align: center; }

.sm-uses { display: flex; flex-wrap: wrap; justify-content: center; gap: var(--space-2xs) var(--space-xs); }
.sm-uses.left { justify-content: flex-start; }
.sm-uses .chip { color: var(--c-accent); }
.sm-set-row { display: flex; flex-wrap: wrap; gap: var(--space-sm) var(--space-md); align-items: center; width: 100%; }
.sm-picked { margin-left: auto; color: var(--c-text-2); font-variant-numeric: tabular-nums; }
.sm-picked i { vertical-align: -2px; margin-right: 2px; color: var(--c-text-3); }
/* 勾词伙：和目录树一样按层缩进。选范围时铺满整页（只露一半没意义），「开始」贴在底下 */
.sm-picks {
  width: 100%; max-height: 280px; overflow-y: auto;
  display: flex; flex-direction: column; gap: 1px;
}
.sm.picking .sm-settings { flex: 1; align-content: flex-start; }
.sm.picking .sm-picks { max-height: none; overflow: visible; }
.sm.picking .sm-ready {
  flex: 0 0 auto; position: sticky; bottom: 0; z-index: var(--z-content);
  width: 100%; flex-direction: row; justify-content: center; padding: var(--space-sm) var(--space-md);
  background: var(--c-bg); border-top: 1px solid var(--c-line-soft);
}
.sm-pick {
  display: flex; align-items: center; gap: var(--space-2xs);
  min-height: 30px; padding: 0 var(--space-xs) 0 calc(var(--d, 0) * var(--space-md));
  border-radius: var(--radius-md); color: var(--c-text-2);
}
.sm-pick:hover { background: var(--c-hover); color: var(--c-text); }
.sm-pick-main { flex: 1; min-width: 0; display: flex; align-items: center; gap: var(--space-xs); cursor: pointer; }
.sm-fold, .sm-fold-gap { flex: 0 0 auto; width: 24px; height: 24px; }
/* 树里的折叠：展开时箭头朝下，收起时朝右 */
.sm-fold :deep(i) { transform: rotate(180deg); transition: transform var(--dur-base) var(--ease-std); }
.sm-fold.folded :deep(i) { transform: rotate(90deg); }
.sm-pick.group { font-weight: 600; color: var(--c-text); }
.sm-pick.chapter { font-weight: 600; color: var(--c-text); }
.sm-pick.on { color: var(--c-accent); }
.sm-pick-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.sm-pick-cnt { flex-shrink: 0; color: var(--c-text-3); font-size: var(--text-xs); font-variant-numeric: tabular-nums; }
.sm-slots { display: flex; flex-wrap: wrap; justify-content: center; gap: var(--space-xs) var(--space-sm); max-width: 100%; }
.sm-slot {
  display: inline-block; height: 1.8em; padding: 0 2px; box-sizing: border-box;
  border-bottom: 2px solid var(--c-line); color: var(--c-text-2); font-size: var(--text-base); text-align: center;
}
.sm-slot.filled { border-color: var(--c-accent); }
.sm-slot.ok { border-color: var(--c-success); color: var(--c-success); }
.sm-slot.bad { border-color: var(--c-danger); color: var(--c-danger); }

.sm-input {
  width: 100%; box-sizing: border-box; resize: none;
  padding: var(--space-sm) var(--space-md); border: 1px solid var(--c-line); border-radius: var(--radius-lg);
  background: var(--c-surface); color: var(--c-text); font: inherit; font-size: var(--text-lg); line-height: 1.7;
  outline: none; transition: border-color var(--dur-base), box-shadow var(--dur-base);
}
.sm-input:focus { border-color: var(--c-accent); box-shadow: 0 0 0 3px var(--c-accent-soft); }

.sm-judge { display: flex; align-items: flex-start; gap: var(--space-sm); width: 100%; animation: ui-rise var(--dur-enter) var(--ease-enter); }
.sm-judge-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: var(--space-xs); }
.sm-score, .sm-row-score { flex-shrink: 0; min-width: 2.6em; text-align: center; font-weight: 700; font-variant-numeric: tabular-nums; }
.sm-score { font-size: var(--text-xl); }
.sm-ops { margin: 0; line-height: 1.9; }
.s-full { color: var(--c-success); }
.s-good { color: var(--c-accent); }
.s-mid { color: var(--c-warn); }
.s-low { color: var(--c-danger); }

.sm-ctrl { width: 100%; display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; gap: var(--space-sm); }
.sm-ctrl-side { display: flex; align-items: center; gap: var(--space-xs); }
.sm-ctrl-side.right { justify-content: flex-end; }
.sm-ctrl-main { display: flex; align-items: center; gap: var(--space-xs); }
.sm-ctrl .ghost-btn.on { background: var(--c-warn-soft); border-color: var(--c-warn); color: var(--c-warn); }
.sm-submit { min-width: 132px; gap: var(--space-xs); }
.sm-submit kbd { padding: 0 4px; border-radius: var(--radius-sm); background: color-mix(in srgb, var(--c-text-on-accent) 20%, transparent); font-size: var(--text-2xs); font-family: inherit; }
.sm-live-score { font-weight: 700; color: var(--c-accent); font-variant-numeric: tabular-nums; }
.sm-keys { margin: 0; color: var(--c-text-3); font-size: var(--text-xs); text-align: center; }

.sm-result { align-items: stretch; padding-top: var(--space-lg); }
.sm-sum { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-md); }
.sm-big { font-size: var(--text-2xl, 36px); font-weight: 800; font-variant-numeric: tabular-nums; }
.sm-sum-grid { display: flex; flex-wrap: wrap; gap: var(--space-2xs) var(--space-sm); flex: 1; font-size: var(--text-sm); color: var(--c-text-2); }
.sm-sum-grid i { vertical-align: -2px; margin-right: 2px; }
.k-ok i { color: var(--c-success); }
.k-bad i { color: var(--c-danger); }
.sm-sum-btns { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-xs); }

.sm-list { list-style: none; margin: 0; padding: 0; }
.sm-row { display: flex; align-items: flex-start; gap: var(--space-sm); padding: var(--space-sm) 0; border-bottom: 1px solid var(--c-line-soft); }
.sm-no { flex-shrink: 0; width: 2em; padding-top: 4px; color: var(--c-text-3); font-size: var(--text-xs); text-align: right; }
.sm-row-body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.sm-row-prompt { margin: 0; display: flex; align-items: baseline; gap: var(--space-xs); color: var(--c-text-2); font-size: var(--text-sm); }
.sm-row-body .sm-uses .chip { font-size: var(--text-2xs); }
.sm-mine { margin: 0; color: var(--c-text-3); font-size: var(--text-sm); }
.sm-row-hint { flex-shrink: 0; padding-top: 4px; font-size: var(--text-xs); color: var(--c-warn); }
.sm-row-score { padding-top: 2px; }

.sm-review { display: flex; gap: var(--space-xs); margin-top: var(--space-2xs); padding-top: var(--space-xs); border-top: 1px dashed var(--c-line-soft); }
.sm-review > i { flex-shrink: 0; margin-top: 2px; color: var(--c-accent); }
.sm-review.ok > i { color: var(--c-success); }
.sm-review-body { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.sm-review-text { margin: 0; font-size: var(--text-sm); line-height: 1.7; color: var(--c-text-2); }
.sm-better { margin: 0; font-size: var(--text-sm); line-height: 1.7; color: var(--c-success); }
.sm-grammar { margin: var(--space-2xs) 0 0; font-size: var(--text-sm); line-height: 1.7; color: var(--c-text-2); }
.sm-grammar i { margin-right: var(--space-2xs); color: var(--c-accent); vertical-align: -2px; }

@media (max-width: 700px) {
  .sm-main { padding: var(--space-md) var(--space-sm); }
  .sm-ctrl { grid-template-columns: auto 1fr auto; }
}
</style>

<template>
  <div class="study-page">
    <BackLink title="退出" label="返回" @back="quit" />

    <main class="study-body">
      <!-- 现在在哪个模块、哪一组；在做什么看底栏。回炉、检测换个颜色 -->
      <p v-if="moduleOfBlock && !finished && !pendingLesson" class="block-tip" :class="{ warn: isRetryBlock, check: block?.role === 'check' || block?.role === 'review' || block?.fromExamples }">
        {{ moduleOfBlock.title }}<template v-if="block?.group !== undefined"> · 第 {{ block.group + 1 }} 组</template>
      </p>


      <!-- 上次没练完：问一句接着练还是重开 -->
      <div v-if="pendingSnapshot" class="resume-mask">
        <div class="resume-card">
          <h3>上次没练完</h3>
          <p class="resume-sub">
            {{ pendingSnapshot.stage }} · 第 {{ pendingSnapshot.index + 1 }} 个
          </p>
          <div class="resume-acts">
            <button class="dark-btn" @click="resumeSnapshot">接着练</button>
            <button class="ghost-btn" @click="discardSnapshot">重新开始</button>
          </div>
        </div>
      </div>

      <!-- 句子听写：这一组的词学完了，听写用到它们的那句课文 -->
      <SentenceCheck
        v-if="block?.role === 'sentence' && curSentence && !pendingLesson"
        :key="'s-' + cardNonce"
        :sentence="curSentence"
        :no="sentIdx + 1"
        :total="sentQueue.length"
        :mode="block?.sentenceMode || 'listen'"
        :label="block?.label"
        @done="onSentenceDone"
      />

      <TypingCard
        v-else-if="currentWord && block?.role !== 'sentence'"
        :key="currentWord.id + '-' + type + '-' + cardNonce"
        :word="currentWord"
        :type="type"
        :prev-word="prevWordText"
        :next-word="nextWordText"
        :pool="currentList"
        :show-translate="showTranslate"
        :hide-word="hideWord"
        :inactive="showSettings || !!pendingLesson || !!pendingSnapshot"
        @complete="onComplete"
        @wrong="onWrong"
        @know="onKnow"
        @mastered="onMastered"
        @skip="onSkip"
      />

      <!-- 教材在后台写：一条不挡路的横幅，自己会消失，也能点掉。
           全屏遮罩挡在这儿等于把人钉住什么都干不了。 -->
      <div v-if="syllabusNotice" class="sy-bar">
        <span>教材生成中</span>
        <CloseButton class="sy-x" @click="syllabusNotice = false" small />
      </div>

      <!-- 教材里的一段。学完这一段的词才放出来，不跳页，读完接着背 -->
      <div v-if="pendingLesson" class="scen-mask">
        <div class="scen-card wide">
          <p class="scen-title">{{ pendingLesson.topic }}</p>
          <p v-if="sectionLoading" class="scen-sub"><span class="ui-spin"></span></p>
          <p v-else-if="sectionError" class="scen-sub">{{ sectionError }}</p>

          <div v-if="sectionLines.length" class="sec-body">
            <div v-for="(ln, i) in sectionLines" :key="i" class="sec-line">
              <p class="sec-en">
                <!-- 鼠标停在词上就出释义，跟阅读助手一个做法 -->
                <span
                  v-for="(tk, ti) in ln.tokens"
                  :key="ti"
                  :class="tk.isWord ? ['sec-tk', { hit: tk.hit }] : ''"
                  @mouseenter="tk.isWord && hoverLookup(tk.text, $event)"
                  @mouseleave="cancelHoverLookup"
                >{{ tk.text }}</span>
                <button class="sec-speak" title="朗读这句" @click="speakLine(ln.en)">
                  <svg viewBox="0 0 24 24" width="14" height="14"><path fill="currentColor" d="M3 10v4h4l5 5V5L7 10H3zm13.5 2a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4z"/></svg>
                </button>
              </p>
              <p v-if="ln.zh" class="sec-zh">{{ ln.zh }}</p>
            </div>
          </div>

          <div class="scen-acts">
            <button v-if="sectionError" class="ghost-btn" @click="loadSection">重试</button>
            <button class="ghost-btn" :disabled="!sectionLines.length" @click="speakAll">{{ readingAll ? '停止' : '朗读' }}</button>
            <button class="dark-btn" :disabled="sectionLoading || savingLesson" @click="finishSection">
              <span v-if="savingLesson" class="ui-spin"></span><template v-else>完成</template>
            </button>
            <button class="ghost-btn" @click="skipScenario">跳过</button>
          </div>
        </div>
      </div>

      <WordLookupPopover />
      <TypingSettingsDialog :open="showSettings" @close="showSettings = false" />

      <div v-if="finished" class="settle">
        <h2>本轮完成</h2>
        <div class="settle-grid">
          <div class="settle-card"><span class="num">{{ minutes }}</span><span class="lbl">学习分钟</span></div>
          <div class="settle-card"><span class="num">{{ accuracy }}%</span><span class="lbl">正确率</span></div>
          <div class="settle-card"><span class="num">{{ newCount }}</span><span class="lbl">新学</span></div>
          <div class="settle-card"><span class="num">{{ reviewCount }}</span><span class="lbl">复习</span></div>
        </div>

        <div class="settle-cols">
          <div class="week-box">
            <span class="box-title">本周</span>
            <div class="week-row">
              <span
                v-for="(d, i) in weekDays"
                :key="d.date"
                class="week-cell"
                :class="{ on: d.active, today: d.isToday }"
              >{{ WEEK_LABELS[i] }}</span>
            </div>
          </div>

          <div v-if="dictProgress.total" class="prog-box">
            <div class="prog-head">
              <span class="box-title">{{ scopeLabel || '词表进度' }}</span>
              <span class="prog-pct">{{ dictProgress.percent }}%</span>
            </div>
            <div class="prog-bar"><i :style="{ width: dictProgress.percent + '%' }"></i></div>
            <div class="prog-foot">
              <span>已学 {{ dictProgress.learned }}</span>
              <span>共 {{ dictProgress.total }}</span>
            </div>
          </div>
        </div>

        <div v-if="wrongSummary.length" class="wrong-summary">
          <h3>错词统计</h3>
          <ul>
            <li v-for="w in wrongSummary" :key="w.word">
              <span class="w">{{ w.word }}</span>
              <span class="t">错 {{ w.times }} 次</span>
            </li>
          </ul>
        </div>

        <div class="settle-actions">
          <button class="dark-btn" @click="goWrongBook">查看错词本</button>
          <button class="ghost-btn" @click="restart">再来一轮</button>
          <button class="ghost-btn" @click="quit">退出</button>
        </div>
      </div>

      <!-- 原来这里只有一个「暂无」：进页面时要先把词库从后端整个拉一遍，
           那几秒里列表是空的，看着就是一个出错的空白页，过一会儿才弹「接着练」。 -->
      <div v-if="loading" class="empty"><span class="ui-spin"></span></div>
      <div v-else-if="initError" class="empty err">
        <p>{{ initError }}</p>
        <button class="ghost-btn" @click="restart">重试</button>
      </div>
      <EmptyState v-else-if="!currentWord && !finished && !pendingSnapshot && !pendingLesson" />
    </main>

    <div class="panel-wrap" :class="{ 'has-panel': showPanel }" @click.self="showPanel = false">
      <aside v-show="showPanel" class="wordlist-panel">
      <div class="wl-body">
        <div class="wl-title">
          <span>{{ scopeLabel || '本轮计划' }}</span>
          <span class="wl-count">{{ plan ? `模块 ${Math.min(curModuleIdx + 1, plan.modules.length)} / ${plan.modules.length}` : '' }} · 共 {{ newCount + reviewCount }} 词</span>
        </div>
        <!-- 整轮按模块摊开：当前模块展开到小组，其它模块只显示标题和状态。
             原来是 200 个词平铺一列，看不出学到哪一段、下一次检测在哪。 -->
        <div class="wl-list">
          <div v-for="m in plan?.modules || []" :key="m.index" class="wl-mod" :class="{ on: m.index === curModuleIdx, done: m.index < curModuleIdx }">
            <div class="wl-mod-head" @click="openModule = openModule === m.index ? -1 : m.index">
              <span class="wl-mod-name">{{ m.kind === 'new' ? `模块 ${m.index + 1}` : '复习' }} · {{ m.title }}</span>
              <span class="wl-mod-meta">
                {{ m.words.length }} 词
                <template v-if="m.index < curModuleIdx">· 已完成</template>
                <template v-else-if="m.index === curModuleIdx">· 进行中</template>
                <template v-if="lessonBadge(m)"> · {{ lessonBadge(m) }}</template>
              </span>
            </div>
            <template v-if="m.index === curModuleIdx || openModule === m.index">
              <div v-for="(gw, gi) in m.groups" :key="gi" class="wl-group">
                <div class="wl-group-head">第 {{ gi + 1 }} 组</div>
                <div
                  v-for="w in gw"
                  :key="w"
                  class="wl-item"
                  :class="{ on: currentWord && currentWord.word === w, done: learned.has(w.toLowerCase()), wrong: wrongEver.has(w.toLowerCase()) }"
                  @click="jumpTo(w)"
                >
                  <span class="wl-w" :class="{ blur: panelBlur && blockHas(w) }">{{ w }}</span>
                  <span class="wl-t">{{ meaningOf(w) }}</span>
                </div>
              </div>
            </template>
          </div>
        </div>
      </div>
      </aside>
    </div>

    <div class="footer-wrap" :class="{ hide: !showToolbar }">
      <FoldToggle class="fold-arrow" side="down" :folded="!showToolbar" @update:folded="(v: boolean) => showToolbar = !v" />
      <div class="footer-card">
        <!-- 进度条按模块分段：一段一个模块，当前模块里按块推进 -->
        <div class="stage-track">
          <div
            v-for="m in plan?.modules || []"
            :key="m.index"
            class="stage-seg"
            :class="{ done: m.index < curModuleIdx, active: m.index === curModuleIdx }"
            :title="m.title"
          >
            <i v-if="m.index === curModuleIdx" :style="{ width: moduleFillPct }"></i>
          </div>
        </div>

        <div class="footer-row">
          <div class="stat">
            <div class="row">
              <div class="num">{{ block?.role === 'sentence' ? `${sentIdx + 1} / ${sentQueue.length}` : `${index + 1} / ${currentList.length}` }}</div>
              <div class="line"></div>
              <div class="name">{{ block?.label?.split(' · ')[0] || '' }}</div>
            </div>
            <div class="row">
              <div class="num clickable" :class="{ paused }" @click="togglePause">{{ minutes }}</div>
              <div class="line"></div>
              <div class="name">{{ paused ? '已暂停' : '分钟' }}</div>
            </div>
            <div class="row">
              <div class="num">{{ newCount + reviewCount }}</div>
              <div class="line"></div>
              <div class="name">总词数</div>
            </div>
            <div class="row">
              <div class="num">{{ totalWrong }}</div>
              <div class="line"></div>
              <div class="name">错误</div>
            </div>
          </div>

          <div class="tools">
            <button class="ticon" :class="{ on: hideWord }" :title="hideWord ? '显示单词' : '默写模式'" @click="hideWord = !hideWord">
              <svg v-if="hideWord" viewBox="0 0 24 24" width="17" height="17"><path fill="currentColor" d="M12 6a9.8 9.8 0 0 1 9 6 9.8 9.8 0 0 1-2.6 3.5l1.4 1.4 1.4-1.4L3.5 2.8 2.1 4.2l3.1 3.1A9.9 9.9 0 0 0 3 12a9.8 9.8 0 0 0 9 6 9.7 9.7 0 0 0 3.4-.6l2 2 1.4-1.4L6.6 5.2A9.7 9.7 0 0 1 12 6z"/></svg>
              <svg v-else viewBox="0 0 24 24" width="17" height="17"><path fill="currentColor" d="M12 6a9.8 9.8 0 0 1 9 6 9.8 9.8 0 0 1-9 6 9.8 9.8 0 0 1-9-6 9.8 9.8 0 0 1 9-6zm0 2.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z"/></svg>
            </button>
            <button class="ticon" :class="{ on: !showTranslate }" :title="showTranslate ? '隐藏释义' : '显示释义'" @click="showTranslate = !showTranslate">
              <svg viewBox="0 0 24 24" width="17" height="17"><path fill="currentColor" d="M12.9 15 10 12.1l.1-.1A17 17 0 0 0 13.8 5H17V3h-7V1H8v2H1v2h11.2A15 15 0 0 1 9 10.6 15 15 0 0 1 6.8 7H4.8A17 17 0 0 0 7.6 12L2.7 16.8 4.1 18.2 9 13.3l3 3zM17.5 10h-2L11 22h2l1.1-3h4.7l1.2 3h2zm-2.6 7 1.6-4.3 1.6 4.3z"/></svg>
            </button>
            <button class="ticon" title="发音" @click="speakCurrent">
              <svg viewBox="0 0 24 24" width="17" height="17"><path fill="currentColor" d="M3 10v4h4l5 5V5L7 10H3zm13.5 2a4.5 4.5 0 0 0-2.5-4v8a4.5 4.5 0 0 0 2.5-4z"/></svg>
            </button>
            <button class="ticon" :class="{ on: showSettings }" title="练习设置" @click="showSettings = true">
              <svg viewBox="0 0 24 24" width="17" height="17"><path fill="currentColor" d="M19.4 13a7.4 7.4 0 0 0 0-2l2-1.6a.5.5 0 0 0 .1-.6l-1.9-3.3a.5.5 0 0 0-.6-.2l-2.4 1a7.5 7.5 0 0 0-1.7-1l-.4-2.5a.5.5 0 0 0-.5-.4h-3.8a.5.5 0 0 0-.5.4l-.4 2.5c-.6.3-1.2.6-1.7 1l-2.4-1a.5.5 0 0 0-.6.2L2.7 8.8a.5.5 0 0 0 .1.6L4.9 11a7.4 7.4 0 0 0 0 2l-2 1.6a.5.5 0 0 0-.1.6l1.9 3.3c.1.2.4.3.6.2l2.4-1c.5.4 1.1.8 1.7 1l.4 2.5c0 .2.3.4.5.4h3.8c.2 0 .5-.2.5-.4l.4-2.5c.6-.2 1.2-.6 1.7-1l2.4 1c.2.1.5 0 .6-.2l1.9-3.3a.5.5 0 0 0-.1-.6zM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7z"/></svg>
            </button>
            <button class="ticon" :class="{ on: showPanel }" title="词表" @click="showPanel = !showPanel">
              <svg viewBox="0 0 24 24" width="17" height="17"><path fill="currentColor" d="M4 6h16v2H4zm0 5h16v2H4zm0 5h16v2H4z"/></svg>
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import TypingCard from './components/TypingCard.vue'
import SentenceCheck from './components/SentenceCheck.vue'
import TypingSettingsDialog from './components/TypingSettingsDialog.vue'
import { useWordStore } from '@/shared/stores/wordStore'
import { playWord, prefetchWord, playSentence, stopAll } from '@/shared/core/audio'
import { toast } from '@/shared/core/toast'
import type { WordItem } from '@/shared/types/WordItem'
import { getStudySettings, saveStudySettings, type PracticeType } from '@/shared/core/studySettings'
import { buildTodayTask } from '@/shared/core/scheduler'
import { readScope, wordsOfScope, groupOfScope } from '@/shared/core/studyScope'
import { getScopeProgress, saveScopeProgress, scopeKeyOfTag } from '@/shared/core/scopeProgress'
import { loadFsrsData, applyGrade, getGradeByWrongTimes, flushFsrsData, forgetWord, getCard, Rating } from '@/shared/core/fsrs'
import { loadMasteredWords, getIgnoreSet, addMastered, getMasteredSet } from '@/shared/core/masteredWords'
import { recordReview, recordWordsLearned, getWeekActivity } from '@/shared/core/activityLog'
import { saveSnapshot, readSnapshot, clearSnapshot, snapshotUsable, type PracticeSnapshot } from '@/shared/core/practiceSnapshot'
import { ensureSyllabus } from '@/shared/core/syllabusTask'
import {
  readSyllabus, saveSyllabus, applyOrder, generateSection, podcastOfLesson,
  type Syllabus, type SyllabusLesson
} from '@/shared/core/syllabus'
import {
  buildPlan, retryBlocksFor, spacedExtras, lessonsReadyAfter, tokenIsWord, sentenceHasWord, MAX_RETRY,
  type StudyPlan, type PlanBlock, type PlanModule, type PlanSentence
} from '@/shared/core/studyPlan'
import { openWordLookup, splitEnglishText, setCollectMarkHook } from '@/shared/core/wordLookup'
import WordLookupPopover from '@/apps/word-core/components/WordLookupPopover.vue'
import { startStudyClock, stopStudyClock } from '@/shared/core/studyClock'
import { useAgentChatStore } from '@/shared/stores/agentChatStore'

const router = useRouter()
const route = useRoute()
const wordStore = useWordStore()
const settings = getStudySettings()

/** 一组几个词（默认 7，跟 TypeWords 一样），一个模块几个组 */
const GROUP_SIZE = Math.max(2, settings.groupSize || 7)
const MODULE_GROUPS = Math.max(1, settings.moduleGroups || 3)
/** 课文开关：沿用原来的 scenarioEvery 字段，> 0 就是开 */
const lessonsOn = () => (settings.scenarioEvery ?? 0) > 0

const groupId = computed(() => (route.query.group as string) || '')
const scopeLabel = ref('')
const modeParam = computed(() => (route.query.mode as string) || settings.practiceMode)
const low = (w: string) => w.toLowerCase()

/* ---------- 这一轮的计划和当前位置 ---------- */

const plan = ref<StudyPlan | null>(null)
const blockIdx = ref(0)
const index = ref(0)
const block = computed<PlanBlock | null>(() => plan.value?.blocks[blockIdx.value] || null)
const type = ref<PracticeType>('followWrite')
const currentList = ref<WordItem[]>([])
/**
 * 卡片的 key 带上它：同一个词连着出现两次（小组最后一个词拼完，回炉第一个又是它），
 * 只用「词 id + 类型」做 key 的话卡片不会重置，停在「已打完」上动不了。
 */
const cardNonce = ref(0)
const curModuleIdx = computed(() => {
  const b = block.value
  if (!b) return plan.value ? plan.value.modules.length : 0
  if (b.module >= 0) return b.module
  return plan.value ? plan.value.modules.length : 0
})
const moduleOfBlock = computed<PlanModule | null>(() => {
  const b = block.value
  return b && b.module >= 0 ? plan.value?.modules[b.module] || null : null
})
const isRetryBlock = computed(() => block.value?.role === 'retry' || block.value?.role === 'retrySpell' || block.value?.module === -1)
const moduleFillPct = computed(() => {
  const p = plan.value
  const b = block.value
  if (!p || !b || b.module < 0) return '100%'
  const mine = p.blocks.filter(x => x.module === b.module)
  const at = mine.indexOf(b)
  const per = 1 / Math.max(1, mine.length)
  const inBlock = currentList.value.length ? index.value / currentList.value.length : 0
  return `${Math.round(Math.min(1, (at + inBlock) * per) * 100)}%`
})
const openModule = ref(-1)

const taskNew = ref<WordItem[]>([])
const taskReview = ref<WordItem[]>([])
let scopeTotal = 0
const showPanel = ref(localStorage.getItem('lb-study-panel') !== '0')
watch(showPanel, v => localStorage.setItem('lb-study-panel', v ? '1' : '0'))
const showToolbar = ref(localStorage.getItem('lb-study-toolbar') !== '0')
watch(showToolbar, v => localStorage.setItem('lb-study-toolbar', v ? '1' : '0'))
const showTranslate = ref(getStudySettings().showTranslate)
watch(showTranslate, v => saveStudySettings({ showTranslate: v }))
const hideWord = ref(false)
/** 练习里自己的设置弹窗（原来是跳到全局设置页，那里根本没有打字练习的设置） */
const showSettings = ref(false)
function speakCurrent() {
  if (currentWord.value) playWord(currentWord.value.word, getStudySettings().soundType || 'us', getStudySettings().wordSoundSpeed)
}
const finished = ref(false)
const loading = ref(true)
const initError = ref('')

const wrongTimesMap = ref<Record<string, number>>({})
const ratingMap = ref<Record<string, number>>({})
/** 还没过关的词：回炉对了就撤掉，剩下的进收尾 */
const wrongWords = ref<WordItem[]>([])
/** 这一轮错过的词（只增不减），模块检测从这里抽前面模块的词 */
const wrongEver = ref<Set<string>>(new Set())
/** 当前这一块里错的词，块结束时拿去回炉 */
const blockWrong = ref<Set<string>>(new Set())
/** 这一轮打完过的词，判断课文能不能放 */
const learned = ref<Set<string>>(new Set())
const curWrong = ref(0)
const excludeWords = ref<Set<string>>(new Set())
/** 模块检测已经并过前面错词的模块，免得重复并 */
const spacedDone = new Set<number>()

const newCount = ref(0)
const reviewCount = ref(0)
/** 错词数 = 真的错过的词（值为 0 的记录是「打对了」，给结算评级用的） */
const totalWrong = computed(() => Object.values(wrongTimesMap.value).filter(n => Number(n) > 0).length)

const prevWordText = computed(() => currentList.value[index.value - 1]?.word || '')
const nextWordText = computed(() => currentList.value[index.value + 1]?.word || '')
watch(nextWordText, w => { if (w) prefetchWord(w, getStudySettings().soundType) })
const currentWord = computed<WordItem | null>(() => currentList.value[index.value] || null)

let wordMap = new Map<string, WordItem>()
function rebuildWordMap() { wordMap = new Map(wordStore.words.map(w => [low(w.word), w])) }
function resolve(names: string[]): WordItem[] {
  return names.map(n => wordMap.get(low(n))).filter(Boolean) as WordItem[]
}
const isExcluded = (w: WordItem) => excludeWords.value.has(low(w.word))

/* ---------- 面板 ---------- */

/** 拼写 / 听写 / 默写时面板里当前这一块的词遮住，不然看一眼面板就把答案抄了 */
const panelBlur = computed(() => ['spell', 'listen', 'dictation'].includes(type.value))
function blockHas(w: string) { return !!block.value?.words.some(x => low(x) === low(w)) }
function meaningOf(w: string) { return wordMap.get(low(w))?.meanings?.[0]?.chinese || '' }
function jumpTo(w: string) {
  const i = currentList.value.findIndex(x => low(x.word) === low(w))
  if (i >= 0) { index.value = i; cardNonce.value++ }
}
function lessonBadge(m: PlanModule): string {
  const sy = syllabus.value
  if (!sy || !lessonsOn() || m.kind !== 'new') return ''
  const mine = new Set(m.words.map(low))
  const ls = sy.lessons.filter(l => l.words.some(w => mine.has(low(w))))
  if (!ls.length) return ''
  const read = ls.filter(l => l.read).length
  return read === ls.length ? '课文已读' : `课文 ${read}/${ls.length}`
}

/* ---------- 计时 ---------- */

const segments = ref<[number, number][]>([])
const paused = ref(false)
let tickTimer: ReturnType<typeof setInterval> | null = null
let lastKeyAt = Date.now()
const IDLE_LIMIT = 3 * 60 * 1000
const spend = computed(() => segments.value.reduce((sum, [a, b]) => sum + Math.max(0, b - a), 0))
const minutes = computed(() => Math.floor(spend.value / 60000))
function resumeTimer() {
  if (!paused.value && segments.value.length) return
  paused.value = false
  const now = Date.now()
  segments.value.push([now, now])
}
function pauseTimer() {
  if (paused.value) return
  if (segments.value.length) segments.value[segments.value.length - 1][1] = Date.now()
  paused.value = true
}
function togglePause() { paused.value ? resumeTimer() : pauseTimer() }
function tick() {
  if (paused.value) return
  const now = Date.now()
  if (now - lastKeyAt > IDLE_LIMIT) { pauseTimer(); return }
  if (segments.value.length) segments.value[segments.value.length - 1][1] = now
}
function onAnyKey() { lastKeyAt = Date.now(); if (paused.value) resumeTimer() }
function onVisibility() { document.hidden ? pauseTimer() : resumeTimer() }

const accuracy = computed(() => {
  const total = newCount.value + reviewCount.value
  if (!total) return 100
  return Math.max(0, Math.round(((total - totalWrong.value) / total) * 100))
})
const wrongSummary = computed<{ word: string; times: number }[]>(() =>
  Object.entries(wrongTimesMap.value)
    .map(([word, times]) => ({ word, times: Number(times) }))
    .filter(x => x.times > 0)
    .sort((a, b) => b.times - a.times)
)

/* ---------- 开局 ---------- */

async function init() {
  loading.value = true
  initError.value = ''
  try {
    /**
     * 词库已经在内存里就不再拉。
     * 原来每次进学习页都 await loadWords() —— 从后端把整个词库（上万个词）拉一遍
     * 再跟 IndexedDB 合并。主页刚刚已经加载过了，这一等就是好几秒，
     * 期间列表是空的，页面显示「暂无 1/0」，等完了才弹「上次没练完」。
     */
    if (!wordStore.words.length) await wordStore.loadWords()
    await Promise.all([loadFsrsData(), loadMasteredWords()])
    rebuildWordMap()

    const scope = readScope(route.query as Record<string, any>)
    scopeLabel.value = scope.label
    let group = groupOfScope(scope, wordStore.groups)
    const words = wordsOfScope(scope, wordStore.words, wordStore.groups)
    scopeTotal = words.length
    if (group) scopeLabel.value = group.name || scopeLabel.value
    if (!group) {
      const key = scope.kind === 'tag' && scope.tag ? scopeKeyOfTag(scope.tag) : 'all'
      const p = getScopeProgress(key)
      group = { id: '', name: scope.label || '', ...p } as any
    }

    // 配套教材：有就用它的顺序和课；没写完的丢进任务中心后台写，不挡着学
    if (lessonsOn()) {
      const sy = readSyllabus(scopeKey.value)
      if (sy) {
        syllabus.value = sy
        if (sy.lessons.some(l => !l.sentences?.length)) {
          void ensureSyllabus(scopeKey.value, words, scope.label).then(x => { if (x) syllabus.value = x })
        }
      } else if (words.length) {
        syllabusNotice.value = true
        void ensureSyllabus(scopeKey.value, words, scope.label).then(x => { if (x) syllabus.value = x })
      }
    }

    const task = buildTodayTask({ words, group, ignoreSet: getIgnoreSet(settings.ignoreSimpleWord) })
    if (syllabus.value) task.newWords = applyOrder(task.newWords, syllabus.value.order || [])
    taskNew.value = task.newWords
    taskReview.value = task.reviewWords
    newCount.value = task.newWords.length
    reviewCount.value = task.reviewWords.length

    const snap = readSnapshot()
    if (snap && snap.scopeKey === scopeKey.value && (!snapshotUsable(snap, scopeKey.value) || !snap.plan)) {
      // 隔夜的、或者是改版前的旧格式（没有计划）：成绩先落库再丢掉，重新排
      settleSnapshot(snap)
      clearSnapshot()
    } else if (snapshotUsable(snap, scopeKey.value)) {
      pendingSnapshot.value = snap
      return
    }
    startFresh()
  } catch (e) {
    console.error('[study] init failed', e)
    initError.value = e instanceof Error ? e.message : String(e)
  } finally {
    loading.value = false
  }
}

function startFresh() {
  plan.value = buildPlan(
    taskNew.value.map(w => w.word),
    taskReview.value.map(w => w.word),
    {
      mode: (modeParam.value as any) || 'system',
      groupSize: GROUP_SIZE,
      moduleGroups: MODULE_GROUPS,
      moduleCheck: settings.moduleCheck !== false,
      exampleCheck: settings.exampleCheck !== false,
      lessons: lessonsOn() && syllabus.value ? syllabus.value.lessons : undefined
    }
  )
  enterBlock(0)
}

/* ---------- 断点续练 ---------- */

function computeScopeKey(): string {
  const scope = readScope(route.query as Record<string, any>)
  if (scope.kind === 'group' && scope.groupId) return `group:${scope.groupId}`
  if (scope.kind === 'tag' && scope.tag) return scopeKeyOfTag(scope.tag)
  if (scope.kind === 'adhoc') return `adhoc:${scope.label || ''}`
  return 'all'
}
/** 进页面时就固定：onUnmounted 存断点时路由已经切走了，computed 会读到下一个页面的 query */
const scopeKey = ref(computeScopeKey())
const pendingSnapshot = ref<PracticeSnapshot | null>(null)

function settleSnapshot(snap: PracticeSnapshot) {
  const times = snap.wrongTimesMap || {}
  if (!Object.keys(times).length) return
  for (const [word, n] of Object.entries(times)) {
    const manual = snap.ratingMap?.[word]
    applyGrade(word, (manual !== undefined ? manual : getGradeByWrongTimes(Number(n))) as any)
  }
  flushFsrsData()
}

function resumeSnapshot() {
  const snap = pendingSnapshot.value
  if (!snap || !snap.plan) { discardSnapshot(); return }
  pendingSnapshot.value = null
  taskNew.value = resolve(snap.taskNewWords)
  taskReview.value = resolve(snap.taskReviewWords)
  newCount.value = snap.newCount
  reviewCount.value = snap.reviewCount
  wrongTimesMap.value = { ...snap.wrongTimesMap }
  ratingMap.value = { ...snap.ratingMap }
  excludeWords.value = new Set(snap.excludeWords || [])
  wrongWords.value = resolve(snap.wrongWords || [])
  wrongEver.value = new Set(snap.wrongEver || [])
  learned.value = new Set((snap.recentWords || []).map(low))
  segments.value = Array.isArray(snap.segments) ? snap.segments : []
  plan.value = snap.plan
  const at = snap.listWords[snap.index]
  enterBlock(Math.min(snap.blockIdx || 0, snap.plan.blocks.length - 1))
  if (at) {
    const i = currentList.value.findIndex(w => low(w.word) === low(at))
    if (i >= 0) index.value = i
  }
}

function discardSnapshot() {
  const snap = pendingSnapshot.value
  pendingSnapshot.value = null
  if (snap) settleSnapshot(snap)
  clearSnapshot()
  startFresh()
}

function snapshotNow() {
  if (settled || !plan.value) return
  if (!currentList.value.length && !Object.keys(wrongTimesMap.value).length) return
  saveSnapshot({
    scopeKey: scopeKey.value,
    stage: block.value?.label || '',
    type: type.value,
    index: index.value,
    listWords: currentList.value.map(w => w.word),
    taskNewWords: taskNew.value.map(w => w.word),
    taskReviewWords: taskReview.value.map(w => w.word),
    newCount: newCount.value,
    reviewCount: reviewCount.value,
    wrongTimesMap: { ...wrongTimesMap.value },
    ratingMap: { ...ratingMap.value },
    excludeWords: [...excludeWords.value],
    wrongWords: wrongWords.value.map(w => w.word),
    isWrongRound: isRetryBlock.value,
    segments: segments.value.map(x => [...x] as [number, number]),
    recentWords: [...learned.value],
    plan: plan.value,
    blockIdx: blockIdx.value,
    wrongEver: [...wrongEver.value]
  })
}

/* ---------- 按块推进 ---------- */

function enterBlock(i: number) {
  const p = plan.value
  if (!p) return
  for (let guard = 0; guard < 2000; guard++, i++) {
    if (i >= p.blocks.length) { complete(); return }
    blockIdx.value = i
    index.value = 0
    blockWrong.value = new Set()
    const b = p.blocks[i]

    if (b.role === 'lesson') {
      if (showLessonsFor(b.module)) return     // 读完由 continueAfterLesson 接着走
      continue
    }

    if (b.role === 'sentence') {
      // 课文句子：只听写「这句里这一课的词都学过了」的，有些词明天才学，现在听写等于剧透
      // 例句：从这个模块的词的例句里现挑
      const q = b.fromExamples ? pickExamples(b) : (b.sentences || []).filter(x => x.words.every(isDoneWord))
      if (!q.length) continue
      sentQueue.value = q
      sentIdx.value = 0
      currentList.value = resolve(b.words)
      cardNonce.value++
      return
    }

    if (b.role === 'final') {
      // 收尾：回炉两次还没过的词，跟写一遍 + 拼写一遍，就此结束（不再回炉）
      const left = wrongWords.value.filter(w => !isExcluded(w)).map(w => w.word)
      if (!left.length) continue
      p.blocks.splice(i, 1,
        { ...b, role: 'retry', type: 'followWrite', words: left, label: '收尾 · 跟写', scored: false, attempt: MAX_RETRY },
        { ...b, id: b.id + 's', role: 'retrySpell', type: 'spell', words: [...left].reverse(), label: '收尾 · 拼写', scored: true, attempt: MAX_RETRY }
      )
    }

    // 模块检测：第一次进来时顺带并几个前面模块错过的词（隔一个模块再见一次）
    if (b.role === 'check' && b.module >= 0 && !spacedDone.has(b.module)) {
      spacedDone.add(b.module)
      const extra = spacedExtras(p, b.module, wrongEver.value)
      if (extra.length) for (const x of p.blocks) if (x.role === 'check' && x.module === b.module) x.words = [...x.words, ...extra]
    }

    const list = resolve(p.blocks[i].words).filter(w => !isExcluded(w))
    if (!list.length) continue
    currentList.value = list
    type.value = p.blocks[i].type || 'followWrite'
    cardNonce.value++
    if (b.role === 'learn' && b.group === 0) prefetchLessons(b.module)
    return
  }
}

function advance() {
  cardNonce.value++
  let j = index.value + 1
  while (j < currentList.value.length && isExcluded(currentList.value[j])) j++
  if (j < currentList.value.length) { index.value = j; return }
  finishBlock()
}

/** 一块练完：这一块里错的词马上回炉（插在后面），然后进下一块 */
function finishBlock() {
  const p = plan.value
  const b = block.value
  if (!p || !b) return
  const wrong = currentList.value.filter(w => blockWrong.value.has(low(w.word)) && !isExcluded(w)).map(w => w.word)
  if (settings.retryWrong !== false) {
    const extra = retryBlocksFor(b, wrong)
    if (extra.length) p.blocks.splice(blockIdx.value + 1, 0, ...extra)
  }
  enterBlock(blockIdx.value + 1)
}

function skipBlock() {
  enterBlock(blockIdx.value + 1)
}

/* ---------- 卡片事件 ---------- */

/**
 * 按错一个键。只计数，整个词打完才下判定。
 * 跟写（词就摆在眼前）不计：那是手滑，不是不会。只有遮住词的拼写 / 听写 / 默写才算错。
 * 跟写时自己打开了「遮住单词」的，按默写算。
 */
function onWrong() {
  const scored = !!block.value?.scored || (type.value === 'followWrite' && hideWord.value)
  if (!scored) return
  curWrong.value++
}

function onKnow() {
  const w = currentWord.value
  if (!w) return
  ratingMap.value[low(w.word)] = Rating.Good as unknown as number
  excludeWords.value.add(low(w.word))
  wordStore.setWordStatus(w.id, 'known')
}

/** 跳过：不记错、不进错词本、不动 FSRS，只是这一轮不再出现 */
function onSkip() {
  const w = currentWord.value
  if (!w) return
  excludeWords.value.add(low(w.word))
  curWrong.value = 0
  advance()
}

function onMastered() {
  const w = currentWord.value
  if (!w) return
  const key = low(w.word)
  ratingMap.value[key] = Rating.Easy as unknown as number
  excludeWords.value.add(key)
  addMastered(key)
  forgetWord(key)
  onComplete()
}

function onComplete() {
  const w = currentWord.value
  const b = block.value
  if (w && b) {
    const key = low(w.word)
    learned.value.add(key)
    const scored = b.scored || (type.value === 'followWrite' && hideWord.value)
    if (!scored) {
      // 跟写：只登记「学过」，评级时按 0 次错算（之后的拼写错了会累加上去）
      if (wrongTimesMap.value[key] === undefined) wrongTimesMap.value[key] = 0
    } else {
      wrongTimesMap.value[key] = (wrongTimesMap.value[key] || 0) + curWrong.value
      if (curWrong.value === 0) {
        recordReview(true)
        // 这一次一遍过：从「还没过关」里撤掉、错词本里也撤掉
        const i = wrongWords.value.findIndex(x => low(x.word) === key)
        if (i >= 0) wrongWords.value.splice(i, 1)
        wordStore.markWrongBook(w.id, true)
      } else {
        blockWrong.value.add(key)
        wrongEver.value.add(key)
        excludeWords.value.delete(key)
        if (!wrongWords.value.some(x => low(x.word) === key)) wrongWords.value.push(w)
        recordReview(false)
        wordStore.markWrongBook(w.id, false)
      }
    }
  }
  curWrong.value = 0
  advance()
}

/* ---------- 句子听写 ---------- */

/** 这一轮已经拿来练过的例句，听写和翻译不重复用同一句 */
const usedExamples = new Set<string>()
const usedExampleWords = new Set<string>()

/**
 * 给例句听写 / 例句翻译挑句子：这个模块的词每个取一句例句（优先含这个词原形或变形的那句），
 * 错过的词排前面；翻译要有中文才行。先挑还没练过例句的词，不够再用练过的词的另一句。
 */
function pickExamples(b: PlanBlock): PlanSentence[] {
  const n = Math.max(1, settings.exampleCount || 4)
  const words = resolve(b.words).filter(w => !isExcluded(w))
  const wrongFirst = [...words.filter(w => wrongEver.value.has(low(w.word))), ...words.filter(w => !wrongEver.value.has(low(w.word)))]
  const order = [...wrongFirst.filter(w => !usedExampleWords.has(low(w.word))), ...wrongFirst.filter(w => usedExampleWords.has(low(w.word)))]
  const out: PlanSentence[] = []
  for (const w of order) {
    if (out.length >= n) break
    const ex = (w.example_sentences || [])
      .map(e => ({ en: String(e.en || '').trim(), zh: String(e.zh || '').trim() }))
      .filter(e => e.en && !usedExamples.has(e.en) && (b.sentenceMode !== 'translate' || e.zh))
    const pick = ex.find(e => sentenceHasWord(e.en, w.word)) || ex[0]
    if (!pick) continue
    usedExamples.add(pick.en)
    usedExampleWords.add(low(w.word))
    out.push({ en: pick.en, zh: pick.zh, words: [w.word], targets: [w.word] })
  }
  return out
}

const sentQueue = ref<PlanSentence[]>([])
const sentIdx = ref(0)
const curSentence = computed<PlanSentence | null>(() => sentQueue.value[sentIdx.value] || null)

/**
 * 一句听写完。刚学的词在这句里写错 / 漏写，就算这个词错一次：
 * 进错词本、记进评级，块结束时跟别的错词一起回炉。
 */
function onSentenceDone(r: { score: number; wrongTargets: string[] }) {
  for (const t of r.wrongTargets) {
    const key = low(t)
    const w = wordMap.get(key)
    wrongTimesMap.value[key] = (wrongTimesMap.value[key] || 0) + 1
    blockWrong.value.add(key)
    wrongEver.value.add(key)
    if (w) {
      if (!wrongWords.value.some(x => low(x.word) === key)) wrongWords.value.push(w)
      wordStore.markWrongBook(w.id, false)
    }
  }
  recordReview(r.wrongTargets.length === 0)
  if (sentIdx.value + 1 < sentQueue.value.length) {
    sentIdx.value++
    cardNonce.value++
    return
  }
  finishBlock()
}

/* ---------- 配套课文 ---------- */

const syllabus = ref<Syllabus | null>(null)
const pendingLesson = ref<SyllabusLesson | null>(null)
/** 一个模块学完可能同时凑齐好几课，排队一课一课放 */
const lessonQueue = ref<SyllabusLesson[]>([])
const syllabusNotice = ref(false)
const sectionLoading = ref(false)
const sectionError = ref('')
const savingLesson = ref(false)

/** 一个词算不算「学过」：这一轮学过、以前学过（有复习记录）、已掌握、被忽略，或者已经不在词库里 */
function isDoneWord(word: string): boolean {
  const k = low(word)
  if (learned.value.has(k)) return true
  if (!wordMap.has(k)) return true
  if (getCard(k)) return true
  if (getMasteredSet().has(k)) return true
  return getIgnoreSet(settings.ignoreSimpleWord).has(k)
}

function showLessonsFor(moduleIdx: number): boolean {
  const sy = syllabus.value
  const m = plan.value?.modules[moduleIdx]
  if (!sy || !m || !lessonsOn()) return false
  const ready = lessonsReadyAfter(sy.lessons, m.words, isDoneWord)
  if (!ready.length) return false
  lessonQueue.value = ready.slice(1)
  openLesson(ready[0])
  return true
}

function openLesson(l: SyllabusLesson) {
  pendingLesson.value = l
  sectionLines.value = []
  sectionError.value = ''
  void loadSection()
}

/** 课文读完（或跳过）之后：还有排队的课就接着放，没有就进下一块 */
function continueAfterLesson() {
  const next = lessonQueue.value.shift()
  if (next) { openLesson(next); return }
  pendingLesson.value = null
  enterBlock(blockIdx.value + 1)
}

interface SecTok { text: string; isWord: boolean; hit: boolean }
interface SecLine { en: string; zh: string; tokens: SecTok[] }
/** 课文分行；这一课的词（含变形）标出来加粗 */
function toLines(pairs: { en: string; zh: string }[]): SecLine[] {
  const ws = pendingLesson.value?.words || []
  return pairs.map(p => ({
    ...p,
    tokens: splitEnglishText(p.en).map(t => ({ ...t, hit: t.isWord && ws.some(w => tokenIsWord(t.text, w)) }))
  }))
}
const sectionLines = ref<SecLine[]>([])

/* 课文朗读：点句子后面的小喇叭读一句，「朗读全文」从头读到尾 */
const readingAll = ref(false)
let readToken = 0
function speakLine(en: string) {
  readingAll.value = false
  readToken++
  playSentence(en, settings.sentenceSoundSpeed || 1).catch(() => {})
}
async function speakAll() {
  if (readingAll.value) { readingAll.value = false; readToken++; stopAll(); return }
  readingAll.value = true
  const my = ++readToken
  for (const ln of sectionLines.value) {
    if (my !== readToken) return
    try { await playSentence(ln.en, settings.sentenceSoundSpeed || 1) } catch { /* 跳过读不出的 */ }
  }
  if (my === readToken) readingAll.value = false
}

/**
 * 课文提前写。
 * 模块一开始就把这个模块会放出的课在后台写好，学完时直接能读，不用干等 AI。
 * 同一篇稿子的段要按顺序写（后一段要带前一段当上文），所以排成一条链。
 */
const lessonJobs = new Map<string, Promise<void>>()
let lessonChain: Promise<void> = Promise.resolve()

async function writeLesson(lesson: SyllabusLesson) {
  const sy = syllabus.value
  if (!sy || lesson.sentences?.length) return
  const pod = podcastOfLesson(sy, lesson.id)
  const idx = pod ? pod.lessonIds.indexOf(lesson.id) : 0
  const prev: { en: string; zh: string }[] = []
  if (pod) {
    for (const id of pod.lessonIds.slice(0, idx)) {
      const l = sy.lessons.find(x => x.id === id)
      if (l?.sentences?.length) prev.push(...l.sentences)
    }
  }
  const pairs = await generateSection(sy, lesson, { isFirst: idx === 0, isLast: !!pod && idx === pod.lessonIds.length - 1, prev })
  lesson.sentences = pairs
  saveSyllabus(sy)
}

function ensureLessonText(lesson: SyllabusLesson): Promise<void> {
  if (lesson.sentences?.length) return Promise.resolve()
  const had = lessonJobs.get(lesson.id)
  if (had) return had
  const job = lessonChain.then(() => writeLesson(lesson))
  lessonChain = job.catch(() => {})
  lessonJobs.set(lesson.id, job)
  job.catch(() => lessonJobs.delete(lesson.id))   // 失败了允许重试
  return job
}

function prefetchLessons(moduleIdx: number) {
  const sy = syllabus.value
  const m = plan.value?.modules[moduleIdx]
  if (!sy || !m || !lessonsOn()) return
  const mine = new Set(m.words.map(low))
  for (const l of sy.lessons) {
    if (!l.read && !l.sentences?.length && l.words.some(w => mine.has(low(w)))) void ensureLessonText(l).catch(() => {})
  }
}

async function loadSection() {
  const lesson = pendingLesson.value
  if (!lesson) return
  if (lesson.sentences?.length) { sectionLines.value = toLines(lesson.sentences); return }
  sectionLoading.value = true
  sectionError.value = ''
  try {
    await ensureLessonText(lesson)
    if (pendingLesson.value?.id === lesson.id) sectionLines.value = toLines(lesson.sentences || [])
  } catch (e) {
    sectionError.value = e instanceof Error ? e.message : String(e)
  } finally {
    sectionLoading.value = false
  }
}

/**
 * 读完这一课：存进阅读助手，接着学。
 * 每套教材在阅读助手里是一本书（「配套课文 · 词表名」），一课是一章，按课的顺序排 ——
 * 之后能在阅读助手里对轴、跟读、划线、做句子听写。原来是一篇稿子所有段读完才弹一个「存进阅读助手」，
 * 不点就没了，而且一整篇压成一篇文章。
 */
async function finishSection() {
  const sy = syllabus.value
  const lesson = pendingLesson.value
  if (!sy || !lesson) { skipScenario(); return }
  readToken++
  stopAll()
  lesson.read = true
  saveSyllabus(sy)
  savingLesson.value = true
  try {
    const title = await saveLessonToReading(sy, lesson)
    if (title) toast(`已保存 · ${title}`)
  } catch (e) {
    toast('保存失败：' + (e instanceof Error ? e.message : String(e)), 'error')
  } finally {
    savingLesson.value = false
  }
  pendingLesson.value = null
  sectionLines.value = []
  continueAfterLesson()
}

async function saveLessonToReading(sy: Syllabus, lesson: SyllabusLesson): Promise<string> {
  if (!lesson.sentences?.length) return ''
  const { useReaderStore } = await import('@/apps/reading-assistant/stores/readerStore')
  const rs: any = useReaderStore()
  if (!rs.articles?.length && typeof rs.loadArticles === 'function') await rs.loadArticles()
  if (lesson.articleId && rs.articles.some((x: any) => x.id === lesson.articleId)) return ''

  const now = new Date().toISOString()
  const bookTitle = `配套课文 · ${scopeLabel.value || '全部单词'}`
  let book = rs.articles.find((x: any) => x.isBook && x.title === bookTitle)
  if (!book) {
    book = { id: 'bk-' + Date.now().toString(36), title: bookTitle, source: 'book', rawEnglish: '', notes: '', sentences: [], isBook: true, chapterIds: [], lastLearnIndex: 0, createdAt: now, updatedAt: now }
  }
  const no = sy.lessons.indexOf(lesson) + 1
  const title = `第 ${no} 课 · ${lesson.topic}`
  const id = `art-lesson-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`
  await rs.saveArticle({
    id, title,
    sentences: lesson.sentences.map(x => ({ en: x.en, zh: x.zh })),
    rawEnglish: lesson.sentences.map(x => x.en).join(' '),
    notes: '',
    source: 'scenario-lesson',
    partOfBook: book.id,
    createdAt: now, updatedAt: now
  })
  // 章节按课的顺序排（不是按读完的先后）
  const noOf = (cid: string) => {
    if (cid === id) return no
    const t = rs.articles.find((x: any) => x.id === cid)?.title || ''
    const m = /^第 (\d+) 课/.exec(t)
    return m ? Number(m[1]) : 9999
  }
  const chapterIds = [...new Set([...(book.chapterIds || []), id])].sort((x, y) => noOf(x) - noOf(y))
  await rs.saveArticle({ ...book, chapterIds, updatedAt: now })
  lesson.articleId = id
  saveSyllabus(sy)
  return `${bookTitle} / ${title}`
}

let hoverTimer: ReturnType<typeof setTimeout> | null = null
function hoverLookup(raw: string, e: MouseEvent) {
  cancelHoverLookup()
  const el = e.target as HTMLElement
  hoverTimer = setTimeout(() => {
    hoverTimer = null
    openWordLookup(raw, el, async candidates => {
      for (const c of candidates) {
        const hit = wordMap.get(low(c))
        if (hit) return hit
      }
      return null
    })
  }, 260)
}
function cancelHoverLookup() {
  if (hoverTimer) { clearTimeout(hoverTimer); hoverTimer = null }
}

function skipScenario() {
  readToken++
  stopAll()
  pendingLesson.value = null
  sectionLines.value = []
  sectionError.value = ''
  continueAfterLesson()
}

/* ---------- 结算 ---------- */

let settled = false
const WEEK_LABELS = ['一', '二', '三', '四', '五', '六', '日']
const weekDays = ref<{ date: string; active: boolean; isToday: boolean }[]>([])
const dictProgress = ref({ learned: 0, total: 0, percent: 0 })

async function loadSettleStats() {
  weekDays.value = await getWeekActivity()
  const group = wordStore.groups.find(g => g.id === groupId.value)
  if (group) {
    const ids = new Set(group.wordIds)
    const total = wordStore.words.filter(w => ids.has(w.id)).length
    const learnedN = Math.min(group.lastLearnIndex || 0, total)
    dictProgress.value = { learned: learnedN, total, percent: total ? Math.round((learnedN / total) * 100) : 0 }
    return
  }
  const scope = readScope(route.query as Record<string, any>)
  if (scope.kind === 'tag' && scope.tag) {
    const cur = getScopeProgress(scopeKeyOfTag(scope.tag))
    const total = scopeTotal
    const learnedN = Math.min(cur.lastLearnIndex || 0, total)
    dictProgress.value = { learned: learnedN, total, percent: total ? Math.round((learnedN / total) * 100) : 0 }
    return
  }
  dictProgress.value = { learned: 0, total: 0, percent: 0 }
}

async function complete() {
  if (settled) return
  settled = true
  pauseTimer()
  currentList.value = []
  finished.value = true

  for (const [word, times] of Object.entries(wrongTimesMap.value)) {
    const manual = ratingMap.value[word]
    applyGrade(word, (manual !== undefined ? manual : getGradeByWrongTimes(Number(times))) as any)
  }
  await flushFsrsData()

  if (settings.autoMarkStatus) {
    const mastered = getMasteredSet()
    for (const [word, times] of Object.entries(wrongTimesMap.value)) {
      const key = low(word)
      const hit = wordMap.get(key)
      if (!hit || mastered.has(key)) continue
      const n = Number(times)
      const st = n <= settings.statusKnownLimit ? 'known' : n <= settings.statusFuzzyLimit ? 'fuzzy' : 'unknown'
      await wordStore.setWordStatus(hit.id, st)
      if (st === 'known' && settings.autoMasterKnown) addMastered(key)
    }
  }

  const group = wordStore.groups.find(g => g.id === groupId.value)
  if (group && newCount.value) {
    const ids = new Set(group.wordIds)
    const ordered = wordStore.words.filter(w => ids.has(w.id))
    const total = ordered.length
    const nextIndex = Math.min((group.lastLearnIndex || 0) + newCount.value, total)
    const ignore = getIgnoreSet(settings.ignoreSimpleWord)
    const ignoreCount = ordered.slice(nextIndex).filter(w => ignore.has(low(w.word))).length
    const done = nextIndex + ignoreCount >= total
    await wordStore.updateGroup(group.id, { lastLearnIndex: done ? total : nextIndex, complete: done })
  } else if (!group && newCount.value) {
    const scope = readScope(route.query as Record<string, any>)
    if (scope.kind === 'tag' && scope.tag) {
      const key = scopeKeyOfTag(scope.tag)
      const cur = getScopeProgress(key)
      // 原来这里读 currentList.length，可上面刚把 currentList 清空，进度永远存成 0
      saveScopeProgress(key, { lastLearnIndex: Math.min((cur.lastLearnIndex || 0) + newCount.value, scopeTotal) })
    }
  }
  await recordWordsLearned(newCount.value)
  clearSnapshot()
  await loadSettleStats()
}

function restart() {
  settled = false
  finished.value = false
  wrongTimesMap.value = {}
  ratingMap.value = {}
  excludeWords.value = new Set()
  wrongWords.value = []
  wrongEver.value = new Set()
  learned.value = new Set()
  spacedDone.clear()
  usedExamples.clear()
  usedExampleWords.clear()
  segments.value = []
  plan.value = null
  currentList.value = []
  init().then(resumeTimer)
}

function goWrongBook() { router.push('/wrong-book') }
function quit() { router.push('/home') }

watch(currentWord, w => { if (w) curWrong.value = 0 })

/** 告诉 AI 助手现在在学什么：问「这个词怎么记」「这一课讲什么」时它知道指的是谁 */
const agentChat = useAgentChatStore()
watch(
  () => [currentWord.value?.word, block.value?.label, pendingLesson.value?.id] as const,
  () => {
    const m = moduleOfBlock.value
    const parts = [
      `用户正在打字背单词（${scopeLabel.value || '全部单词'}，本轮 ${newCount.value} 个新词、${reviewCount.value} 个复习）`,
      m ? `当前在模块「${m.title}」` : '',
      block.value ? `正在做：${block.value.label}` : '',
      currentWord.value ? `当前单词：${currentWord.value.word}（${currentWord.value.meanings?.[0]?.chinese || ''}）` : '',
      pendingLesson.value ? `正在读第 ${(syllabus.value?.lessons.indexOf(pendingLesson.value) ?? -1) + 1} 课课文「${pendingLesson.value.topic}」` : ''
    ].filter(Boolean)
    agentChat.setPageContext(parts.join('；'))
  }
)

/**
 * 例句、课文里点开的词，点星收藏 → 收进正在学的这个词表（学完当前进度后会排到）。
 * 学的不是某个词表（按标签、全部单词）时，收进「练习中收藏」这个词表。
 * 跟阅读助手共用同一个查词弹窗，阅读助手那边收藏是划线，这边是进词表。
 */
async function collectToList(word: string, opts: { remove?: boolean }) {
  const hit = wordStore.words.find(w => low(w.word) === low(word))
  if (!hit) return
  let g = wordStore.groups.find(x => x.id === groupId.value)
  if (!g && !opts.remove) {
    g = wordStore.groups.find(x => x.name === '练习中收藏')
    if (!g) {
      const now = new Date().toISOString()
      await wordStore.createGroup({ id: 'g-' + Date.now().toString(36), name: '练习中收藏', description: '', wordIds: [], createdAt: now, updatedAt: now } as any)
      g = wordStore.groups.find(x => x.name === '练习中收藏')
    }
  }
  if (!g) return
  if (opts.remove) {
    if (g.wordIds.includes(hit.id)) await wordStore.removeWordFromGroup(hit.id, g.id)
    return
  }
  if (!g.wordIds.includes(hit.id)) {
    await wordStore.addWordToGroup(hit.id, g.id)
    toast(`已收藏 · ${g.name}`)
  }
}

onMounted(() => {
  setCollectMarkHook((w, opts) => collectToList(w, opts || {}))
  init()
  resumeTimer()
  startStudyClock()
  window.addEventListener('beforeunload', snapshotNow)
  tickTimer = setInterval(tick, 1000)
  window.addEventListener('keydown', onAnyKey)
  document.addEventListener('visibilitychange', onVisibility)
})
onUnmounted(() => {
  agentChat.setPageContext('')
  setCollectMarkHook(null)
  readToken++
  stopStudyClock()
  if (tickTimer) clearInterval(tickTimer)
  window.removeEventListener('keydown', onAnyKey)
  document.removeEventListener('visibilitychange', onVisibility)
  window.removeEventListener('beforeunload', snapshotNow)
  snapshotNow()
})
</script>

<style scoped lang="scss">
/* 尺寸取自 TypeWords 的 main.scss：
     --toolbar-width: 50rem   中间练习区
     --panel-width:   24rem   右侧词表
   它的 .practice-wrapper 是 w-full h-full flex justify-center，
   练习区固定 50rem 居中、右侧面板独立浮在旁边。我们原来是
   max-width:900px 一条竖带，内容全挤在中间。 */
/* 面板常驻时把可用宽度减掉面板，练习区在剩余空间里居中；
   收起时练习区回到整幅居中。这就是它 --word-panel-margin-left 那个
   calc 的效果，只是我们用 padding 表达，收放都不会盖住内容。 */
/* 照 PracticeLayout.vue：练习区永远居中不动，面板独立 fixed，
   靠 .has-panel 切显隐。面板上没有关闭按钮，用底栏那个图标切换
   （它是 settingStore.showPanel = !settingStore.showPanel）。 */
/* 练习区在 .app-main 的剩余空间里居中即可。
   之前我用 calc(50vw + nav/2) 自己算中心点，而 --lb-nav-w 展开时是 178px、
   收起才 56px，我到处写的兜底却是 56px —— 侧栏一展开中心点就偏，
   内容看着永远挤在一边。这种居中根本不该自己算。 */
.study-page {
  --toolbar-width: 50rem;
  --panel-width: 24rem;
  --anim-time: .5s;
  width: 100%;
  /* 自己就是滚动容器，sticky 底栏才有参照；
     高度撑满 .app-main 的可视区，多出来的内容在这里滚。 */
  height: calc(100vh - var(--lb-main-pad, 24px) * 2);
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 0;
  position: relative;
}
.study-body {
  width: var(--toolbar-width);
  max-width: 100%;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  justify-content: flex-start;
  padding-top: 2.5rem;
  /* 给固定底栏留出空间，否则最后一块内容被压在底栏下面滚不出来 */
  padding-bottom: 14rem;
}
.quit-corner {
  position: fixed; left: calc(var(--lb-nav-w, 56px) + 14px); top: 14px; z-index: 30;
  width: 30px; height: 30px; border: none; border-radius: 8px;
  background: var(--c-surface-2); color: var(--c-text-2);
  font-size: 15px; cursor: pointer;
  &:hover { color: var(--c-text); }
}


/* 底栏跟练习区同宽（它的 Footer 也是 width: var(--toolbar-width)） */
/* 照它的 .footer-wrap：贴底、收起时 bottom: -6rem */
/* 照它的 .footer-wrap：贴底、transition: all、收起 -6rem */
/* sticky 而不是 fixed：水平方向自然跟着 .app-main 的可用宽度走，
   不用去算 50vw + 侧栏宽；竖直方向照样钉在底部不随内容滚。 */
.footer-wrap {
  position: sticky;
  bottom: calc(env(safe-area-inset-bottom, 0px) + 0.6rem);
  margin: auto auto 0;
  width: min(var(--toolbar-width), 100%);
  z-index: 999; transition: all var(--anim-time);
  &.hide { margin-bottom: -6rem; }
}
.fold-arrow {
  position: absolute; left: 50%; top: -22px; transform: translateX(-50%);
  border: none; background: none; color: var(--c-text-2);
  font-size: 13px; cursor: pointer; padding: 4px 12px;
  &:hover { color: var(--c-text); }
}
.footer-card {
  border-radius: 14px; background: var(--c-surface-2);
  box-shadow: 0 6px 22px rgba(0, 0, 0, .07);
  padding: 10px 16px 12px;
}
.stage-track { display: flex; gap: 4px; margin-bottom: 10px; }
.stage-seg {
  flex: 1; height: 4px; border-radius: 2px; position: relative; overflow: hidden;
  background: var(--c-line);
  &.done { background: var(--c-text-2); }
  i { position: absolute; left: 0; top: 0; bottom: 0; background: var(--c-text); transition: width .25s ease; }
}
.footer-row { display: flex; align-items: flex-end; justify-content: space-between; gap: 14px; }
.stat { display: flex; gap: 26px; }
.stat .row { display: flex; flex-direction: column; align-items: center; gap: 3px; min-width: 52px; }
.stat .num { font-size: 15px; color: var(--c-text); line-height: 1.2; white-space: nowrap; }
.stat .num.clickable { cursor: pointer; }
.stat .num.paused { opacity: .45; }
.stat .line { height: 1px; width: 100%; background: var(--c-line); }
.stat .name { font-size: 11.5px; color: var(--c-text-2); white-space: nowrap; }
.tools { display: flex; gap: 4px; }
.ticon {
  border: none; background: none; color: var(--c-text-2);
  padding: 6px; border-radius: 7px; cursor: pointer; line-height: 0;
  &:hover { color: var(--c-text); background: var(--c-surface); }
  &.on { color: var(--c-text); background: var(--c-surface); }
}

/* 照 PracticeLayout.vue 的 .panel-wrap：
     position: fixed; top: 0.8rem; height: calc(100vh - 1.8rem)
   left 用它的 --word-panel-margin-left：
     calc(50vw + aside/2 + toolbar/2 + 1rem)
   —— 是常驻的第三栏，不是滑入抽屉。屏幕窄到放不下时才收起来。 */
/* .panel-wrap 对应它的同名容器 */
.panel-wrap {
  position: fixed;
  top: 0.8rem;
  right: 0.8rem;
  z-index: 1;
  height: calc(100vh - 1.8rem);
  width: var(--panel-width);
}
.wordlist-panel { width: 100%; height: 100%; }
/* <1440px 变成全屏蒙版居中弹层，点背景关闭 */
@media (max-width: 1439px) {
  .panel-wrap {
    top: 0; left: 0 !important; right: 0 !important; bottom: 0;
    height: 100vh; z-index: 1000;
    display: flex; align-items: center; justify-content: center;
    padding: 1rem; box-sizing: border-box;
    pointer-events: none;
    &.has-panel { background: rgba(0, 0, 0, 0.5); pointer-events: auto; }
  }
  .wordlist-panel { width: var(--panel-width); max-width: 100%; height: min(80vh, 100%); }
}
/* .wl-body 原来声明了两遍，中间还夹着一个 @media：
   窄屏那条 border-radius: 0 被后面那遍的 12px 又盖回去了，等于没生效。
   合成一份，@media 放到它后面。 */
.wl-body {
  height: 100%; display: flex; flex-direction: column;
  background: var(--c-surface);
  border: 1px solid var(--c-line);
  border-radius: 12px; overflow: hidden;
  box-shadow: 0 6px 24px rgba(0, 0, 0, .07);
}
@media (max-width: 1200px) {
  .study-page.with-panel { padding-right: 0; --panel-gap: 0px; }
  .wordlist-panel { right: 0; top: 0; height: 100vh; width: var(--panel-width); z-index: 25; }
  .wl-body { border-radius: 0; }
}
.wl-title {
  display: flex; justify-content: space-between; align-items: center;
  gap: 10px;
  padding: 14px 14px 10px; font-size: 14px; color: var(--c-text);
}
.wl-count { font-size: 12px; color: var(--c-text-2); }
.wl-list { flex: 1; overflow: auto; padding: 0 8px 16px; }
.wl-item {
  padding: 8px 10px; border-radius: 8px; cursor: pointer;
  display: flex; flex-direction: column; gap: 2px;
  &:hover { background: var(--c-surface-2); }
  &.on { background: var(--c-surface-2); }
  &.done .wl-w { color: var(--c-text-2); }
}
.wl-w { font-size: 14px; color: var(--c-text); }
.wl-t { font-size: 12px; color: var(--c-text-2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.block-tip {
  margin: var(--space-xs) auto 0; padding: var(--space-2xs) var(--space-sm); border-radius: var(--radius-md);
  font-size: var(--text-sm); color: var(--c-text-2); text-align: center;
  &.warn { color: var(--c-warn); background: var(--c-warn-soft); }
  &.check { background: var(--c-surface-2); }
}
.wl-mod { border-radius: var(--radius-lg); margin-bottom: var(--space-xs); }
.wl-mod.on { background: var(--c-surface-2); }
.wl-mod.done .wl-mod-name { color: var(--c-text-2); }
.wl-mod-head {
  display: flex; flex-direction: column; gap: 2px; padding: 8px 10px; cursor: pointer;
  .wl-mod-name { font-size: 13.5px; color: var(--c-text); }
  .wl-mod-meta { font-size: 11.5px; color: var(--c-text-2); }
}
.wl-group { padding: 0 4px 6px; }
.wl-group-head { font-size: 11px; color: var(--c-text-2); padding: 4px 10px 2px; letter-spacing: .05em; }
.wl-item.wrong .wl-w { text-decoration: underline wavy var(--c-warn); text-underline-offset: 3px; }
.wl-w.blur { filter: blur(5px); transition: filter var(--dur-fast); }
.wl-item:hover .wl-w.blur { filter: none; }
.empty.err { color: var(--c-warn); display: flex; flex-direction: column; align-items: center; gap: 10px; }
.wrong-round-tip {
  text-align: center;
  font-size: 13px;
  color: var(--c-warn);
  background: rgba(217, 130, 43, 0.08);
  padding: 6px 12px;
  border-radius: 8px;
  margin: 14px auto 0;
  max-width: 460px;
}
.settle { text-align: center; padding: 30px 0; }
.settle h2 { font-size: 20px; margin: 0 0 20px; }
.settle-grid { display: flex; gap: 12px; justify-content: center; flex-wrap: wrap; }
.settle-card {
  min-width: 96px;
  padding: 14px 18px;
  border: 1px solid var(--c-line);
  border-radius: 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.settle-card .num { font-size: 22px; font-weight: 600; }
.settle-card .lbl { font-size: 12px; color: var(--c-text-2); }
.settle-cols {
  display: flex; gap: 14px; justify-content: center; flex-wrap: wrap;
  margin: 20px auto 0; max-width: 560px;
}
.week-box, .prog-box {
  flex: 1; min-width: 220px;
  padding: 14px 16px;
  border: 1px solid var(--c-line);
  border-radius: 12px;
  text-align: left;
}
.box-title { font-size: 13px; color: var(--c-text-2); }
.week-row { display: flex; gap: 6px; margin-top: 10px; }
.week-cell {
  flex: 1; text-align: center; padding: 7px 0;
  border-radius: 8px; font-size: 12.5px;
  background: var(--c-surface-2); color: var(--c-text-2);
}
.week-cell.on { background: var(--c-accent); color: var(--c-text-on-accent); }
.week-cell.today { outline: 1.5px solid var(--c-accent); outline-offset: 1px; }
.prog-head { display: flex; align-items: center; justify-content: space-between; }
.prog-pct { font-size: 18px; font-weight: 600; color: var(--c-accent); }
.prog-bar {
  height: 8px; margin: 10px 0 8px;
  background: var(--c-surface-2); border-radius: 999px; overflow: hidden;
}
.prog-bar i { display: block; height: 100%; background: var(--c-accent); transition: width .4s; }
.prog-foot { display: flex; justify-content: space-between; font-size: 12px; color: var(--c-text-2); }

.wrong-summary { margin: 26px auto 0; max-width: 420px; text-align: left; }
.wrong-summary h3 { font-size: 14px; margin: 0 0 8px; }
.wrong-summary ul { list-style: none; padding: 0; margin: 0; }
.wrong-summary li {
  display: flex;
  justify-content: space-between;
  padding: 5px 0;
  border-bottom: 1px solid var(--c-line);
  font-size: 13.5px;
}
.wrong-summary .t { color: var(--c-danger); }
.settle-actions { display: flex; gap: 10px; justify-content: center; margin-top: 26px; flex-wrap: wrap; }
.empty { text-align: center; color: var(--c-text-2); padding: 60px 0; }
.scope-label {
  font-size: 12px;
  color: var(--c-text-2);
  padding: 2px 8px;
  border-radius: 9999px;
  background: var(--c-surface-2);
  white-space: nowrap;
  max-width: 260px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.scen-mask {
  position: fixed; inset: 0; z-index: 240; display: flex;
  align-items: center; justify-content: center; padding: 24px;
  background: rgba(0, 0, 0, 0.4);
}
.scen-card {
  width: min(460px, 100%); border-radius: 14px; padding: 24px;
  background: var(--c-surface); color: var(--c-text);
  box-shadow: 0 18px 48px rgba(0, 0, 0, 0.22); text-align: center;
}
.scen-title { margin: 0; font-size: 19px; font-weight: 700; }
.scen-sub { margin: 8px 0 16px; font-size: 13px; color: var(--c-text-2); }
.scen-words {
  display: flex; flex-wrap: wrap; gap: 6px; justify-content: center; margin-bottom: 20px;
}
.scen-words span {
  padding: 3px 9px; border-radius: 7px; font-size: 12.5px;
  background: color-mix(in srgb, var(--c-accent) 9%, transparent);
}
.scen-acts { display: flex; gap: 10px; justify-content: center; }


/* 断点续练的询问框，样式跟场景插入那个提示（.scen-mask）保持一致 */
.resume-mask {
  position: fixed; inset: 0; z-index: 60;
  display: flex; align-items: center; justify-content: center;
  background: rgba(0, 0, 0, .28);
}
.resume-card {
  background: var(--r-bg, var(--c-surface)); border-radius: 16px; padding: 24px 26px;
  max-width: 380px; text-align: center;
  box-shadow: 0 14px 40px rgba(0, 0, 0, .18);
}
.resume-card h3 { margin: 0 0 8px; font-size: 17px; }
.resume-sub { font-size: 13.5px; color: var(--c-text-2); line-height: 1.7; margin: 0; }
.resume-acts { display: flex; gap: 10px; justify-content: center; margin: 16px 0 10px; }

/* 教材段落面板 */
.scen-card.wide { max-width: 660px; width: min(660px, 92vw); text-align: left; }
.sec-body {
  max-height: 46vh; overflow: auto; margin: 14px 0 4px;
  padding-right: 6px;
}
.sec-body.tall { max-height: 56vh; }
.sec-line { margin-bottom: 12px; }
.sec-en { margin: 0; font-size: 15.5px; line-height: 1.75; color: var(--c-text); }
.sec-zh { margin: 2px 0 0; font-size: 13.5px; line-height: 1.7; color: var(--c-text-2); }
.sec-tk { cursor: help; border-radius: 3px; }
.sec-tk.hit { font-weight: 700; color: var(--c-accent); }
.sec-speak {
  border: none; background: none; cursor: pointer; padding: 0 4px; color: var(--c-text-2); vertical-align: middle; line-height: 0;
  &:hover { color: var(--c-text); }
}
.sec-tk:hover { background: var(--c-surface-2); }

/* 教材准备中的横幅：贴在顶部，不挡内容 */
.sy-bar {
  display: flex; align-items: center; gap: 10px;
  margin: 0 auto 10px; padding: 7px 14px;
  max-width: 720px; border-radius: 999px;
  background: var(--c-surface-2); color: var(--c-text-2);
  font-size: 12.5px; line-height: 1.6;
}
.sy-x {
  margin-left: auto; border: none; background: none; cursor: pointer;
  color: var(--c-text-2); font-size: 15px; line-height: 1;
}
</style>

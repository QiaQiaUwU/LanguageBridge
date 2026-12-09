<template>
  <aside ref="root" class="exam-panel" @paste="onPaste">
    <!-- 作文：题干、配图、自己写 -->
    <section v-if="exam.type === 'writing'" class="ex-group">
      <h4 class="ex-head">{{ exam.title }}</h4>
      <div v-for="(l, i) in exam.prompt || []" :key="i" class="ex-instr">
        <slot name="t" :text="l">{{ l }}</slot>
        <p v-if="zhOf(l)" class="ex-zh">{{ zhOf(l) }}</p>
      </div>
    </section>

    <!-- 配图：雅思作文的图表、听力地图。四六级写作、翻译没有图，不出添加框 -->
    <div v-if="exam.images?.length || (exam.type === 'writing' && !exam.cet)" class="ex-images">
      <figure v-for="(src, i) in exam.images || []" :key="i" class="ex-fig">
        <img :src="src" alt="" @click="zoom = src" />
        <CloseButton small class="ex-img-del" title="删除图片" @click="removeImage(i)" />
      </figure>
      <label class="ex-img-add" title="添加图片">
        ＋
        <input type="file" accept="image/*" multiple hidden @change="onPickImages" />
      </label>
    </div>

    <section v-for="(g, gi) in groups" :key="g.title" class="ex-group">
      <h4 v-if="g.section" class="ex-section">{{ g.section }}</h4>
      <div class="ex-head-row">
        <h4 class="ex-head">{{ g.title }}<span v-if="optsMissing(g)" class="ex-miss" title="选项缺失">缺选项</span></h4>
        <!-- 答案：和第一个题组的标题平齐，一只眼睛，点开显示答案和解析、对错，再点闭上 -->
        <span v-if="gi === 0 && total" class="ex-head-btns">
          <!-- AI 解析：没答案的题让 AI 作答，有书后答案的只找出处、写解析；原文里标出每题的出处 -->
          <button
            v-if="aiReady && exam.type !== 'writing'"
            class="ex-eye ex-ai"
            :disabled="!!explaining"
            :title="explainTitle"
            @click="emit('explain')"
          >
            <span v-if="explaining" class="ui-spin"></span><i v-else class="ri-sparkling-line"></i>
            <span class="ex-eye-score">{{ explaining || 'AI 解析' }}</span>
          </button>
          <button
            class="ex-eye"
            :class="{ on: showKey, none: !hasKey }"
            :title="!hasKey ? '暂无答案' : showKey ? '隐藏答案' : '答案'"
            @click="hasKey && (showKey = !showKey)"
          >
            <i :class="showKey ? 'ri-eye-line' : 'ri-eye-off-line'"></i>
            <span v-if="showKey" class="ex-eye-score">{{ rightCount }}/{{ total }}</span>
          </button>
        </span>
      </div>
      <div v-for="(l, i) in g.instructions" :key="i" class="ex-instr">
        <slot name="t" :text="l">{{ l }}</slot>
        <p v-if="zhOf(l)" class="ex-zh">{{ zhOf(l) }}</p>
      </div>

      <dl v-if="g.judge?.length" class="ex-judge">
        <template v-for="j in g.judge" :key="j.key">
          <dt>{{ j.key }}</dt>
          <dd>{{ j.desc }}</dd>
        </template>
      </dl>

      <!-- 选项表：标题列表、人物列表、选词框 -->
      <ul v-if="g.choices?.length && !multiPick(g)" class="ex-choices">
        <li v-for="c in g.choices" :key="c.key">
          <b>{{ c.key }}</b>
          <span><slot name="t" :text="c.text">{{ c.text }}</slot><em v-if="zhOf(c.text)" class="ex-zh-inline">{{ zhOf(c.text) }}</em></span>
        </li>
      </ul>

      <!-- 「选两个字母」这种没有单独题号的多选 -->
      <div v-if="multiPick(g)" class="ex-item" :data-q="g.from" :class="[{ done: !!answers[g.from] }, markOf(g.from)]" @mousedown.capture="guard($event)" @click.capture="review($event, g.from)">
        <span v-if="tipOf(g.from)" class="ex-key-tip">{{ groupKey(g) }}</span>
        <p class="ex-stem"><span class="ex-no">{{ g.from }}–{{ g.to }}</span></p>
        <label v-for="c in g.choices" :key="c.key" class="ex-radio block">
          <input type="checkbox" :checked="picked(g.from).includes(c.key)" @change="togglePick(g, c.key)" />
          <b>{{ c.key }}</b>
          <span><slot name="t" :text="c.text">{{ c.text }}</slot><em v-if="zhOf(c.text)" class="ex-zh-inline">{{ zhOf(c.text) }}</em></span>
        </label>
        <p v-if="showKey && groupKey(g) && shown(g.from)" class="ex-answer" :class="markOf(g.from)">
          <i class="ri-key-2-line" title="答案"></i>{{ groupKey(g) }}
          <span v-if="isAi(g.from)" class="ex-ai-tag" title="AI 答案">AI</span>
          <button v-if="canLocate(g.from)" class="ex-locate" title="出处" @click="locate(g.from)"><i class="ri-focus-3-line"></i>出处</button>
        </p>
        <template v-if="showKey && openExp.has(g.from)">
          <p v-for="n in g.to - g.from + 1" v-show="explainOf(g.from + n - 1)" :key="n" class="ex-explain"><b>{{ g.from + n - 1 }}</b>{{ explainOf(g.from + n - 1) }}</p>
        </template>
      </div>

      <!-- 表格填空：按表格排（examTable.ts）。空位、答案、翻译都还是挂在原来的笔记行上 -->
      <div v-if="g.kind === 'fill' && g.notes && tableOf(gi)" class="ex-notes ex-table-box">
        <p v-if="tableOf(gi)!.title" class="ex-notes-title">
          <slot name="t" :text="tableOf(gi)!.title">{{ tableOf(gi)!.title }}</slot>
          <span v-if="zhOf(tableOf(gi)!.title)" class="ex-zh">{{ zhOf(tableOf(gi)!.title) }}</span>
        </p>
        <div class="ex-table-scroll">
          <table class="ex-table">
            <thead v-if="tableOf(gi)!.head.length">
              <tr>
                <th v-for="(h, hi) in tableOf(gi)!.head" :key="hi">
                  <slot name="t" :text="h">{{ h }}</slot>
                  <span v-if="headZh(g, gi)[hi]" class="ex-zh">{{ headZh(g, gi)[hi] }}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(row, ri) in tableOf(gi)!.rows" :key="ri">
                <td v-for="(cell, ci) in row" :key="ci">
                  <div v-for="(line, li) in cell" :key="li" class="ex-cell-line">
                    <template v-for="(seg, si) in line" :key="si">
                      <slot v-if="'text' in seg" name="t" :text="seg.text">{{ seg.text }}</slot>
                      <label v-else class="ex-blank" :data-q="seg.blank" :class="markOf(seg.blank)" @mousedown.capture="guard($event)" @click.capture="review($event, seg.blank)">
                <span v-if="tipOf(seg.blank)" class="ex-key-tip">{{ tipOf(seg.blank) }}</span>
                        <span class="ex-no">{{ seg.blank }}</span>
                        <select v-if="pickKeys(g).length" :value="answers[seg.blank] || ''" @change="set(seg.blank, val($event))">
                          <option value=""></option>
                          <option v-for="k in pickKeys(g)" :key="k" :value="k">{{ k }}</option>
                        </select>
                        <input
                          v-else
                          :value="answers[seg.blank] || ''"
                          :readonly="showKey"
                          :size="Math.max(6, (answers[seg.blank] || '').length + 2)"
                          @input="set(seg.blank, val($event))"
                        />
                      </label>
                    </template>
                    <p v-if="showKey && shownKeys(line).length" class="ex-answer">
                      <i class="ri-key-2-line" title="答案"></i>
                      <span v-for="k in shownKeys(line)" :key="k.no" class="ex-answer-one" :class="markOf(k.no)"><b>{{ k.no }}</b>{{ k.key }}<span v-if="isAi(k.no)" class="ex-ai-tag" title="AI 答案">AI</span><button v-if="canLocate(k.no)" class="ex-locate" title="出处" @click="locate(k.no)"><i class="ri-focus-3-line"></i></button></span>
                    </p>
                    <template v-if="showKey">
                      <p v-for="k in lineExplains(line)" :key="'e' + k.no" class="ex-explain"><b>{{ k.no }}</b>{{ k.text }}</p>
                    </template>
                    <p v-if="zhOf(noteLineText(line))" class="ex-zh">{{ zhOf(noteLineText(line)) }}</p>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <!-- 填空：笔记原样排版，空位就地填 -->
      <div v-else-if="g.kind === 'fill' && g.notes" class="ex-notes">
        <div v-if="isTableGroup(g) && aiReady" class="ex-table-hint">
          <button class="ghost-btn small" title="表格" :disabled="tabulating === gi" @click="emit('tabulate', gi)">
            <span v-if="tabulating === gi" class="ui-spin"></span><i v-else class="ri-table-line"></i>
          </button>
        </div>
        <p v-if="g.notesTitle" class="ex-notes-title">
          <slot name="t" :text="g.notesTitle">{{ g.notesTitle }}</slot>
          <span v-if="zhOf(g.notesTitle)" class="ex-zh">{{ zhOf(g.notesTitle) }}</span>
        </p>
        <div v-for="(line, li) in g.notes" :key="li" class="ex-note-line">
          <template v-for="(seg, si) in line" :key="si">
            <slot v-if="'text' in seg" name="t" :text="seg.text">{{ seg.text }}</slot>
            <label v-else class="ex-blank" :data-q="seg.blank" :class="markOf(seg.blank)" @mousedown.capture="guard($event)" @click.capture="review($event, seg.blank)">
                <span v-if="tipOf(seg.blank)" class="ex-key-tip">{{ tipOf(seg.blank) }}</span>
              <span class="ex-no">{{ seg.blank }}</span>
              <select v-if="pickKeys(g).length" :value="answers[seg.blank] || ''" @change="set(seg.blank, val($event))">
                <option value=""></option>
                <option v-for="k in pickKeys(g)" :key="k" :value="k">{{ k }}</option>
              </select>
              <input
                v-else
                :value="answers[seg.blank] || ''"
                :readonly="showKey"
                :size="Math.max(8, (answers[seg.blank] || '').length + 2)"
                @input="set(seg.blank, val($event))"
              />
            </label>
          </template>
          <p v-if="showKey && shownKeys(line).length" class="ex-answer">
            <i class="ri-key-2-line" title="答案"></i>
            <span v-for="k in shownKeys(line)" :key="k.no" class="ex-answer-one" :class="markOf(k.no)"><b>{{ k.no }}</b>{{ k.key }}<span v-if="isAi(k.no)" class="ex-ai-tag" title="AI 答案">AI</span><button v-if="canLocate(k.no)" class="ex-locate" title="出处" @click="locate(k.no)"><i class="ri-focus-3-line"></i></button></span>
          </p>
          <template v-if="showKey">
            <p v-for="k in lineExplains(line)" :key="'e' + k.no" class="ex-explain"><b>{{ k.no }}</b>{{ k.text }}</p>
          </template>
          <p v-if="zhOf(noteLineText(line))" class="ex-zh">{{ zhOf(noteLineText(line)) }}</p>
        </div>
      </div>

      <!-- 没有题干、也没有自己选项的（选词填空的空、只配字母的）：题号 + 下拉排成一行一行的小块 -->
      <div v-for="it in g.items" :key="it.no" class="ex-item" :data-q="it.no" :class="[{ done: !!answers[it.no], compact: !it.text.trim() && !it.options?.length && !(showKey && (shown(it.no) || openExp.has(it.no))) }, markOf(it.no)]" @mousedown.capture="guard($event)" @click.capture="review($event, it.no)">
        <span v-if="tipOf(it.no)" class="ex-key-tip">{{ keyOf(it.no) }}</span>
        <p class="ex-stem">
          <span class="ex-no">{{ it.no }}</span>
          <!-- 题干里有「……」「____」的就地填空 -->
          <template v-if="inlineParts(it.text).length > 1">
            <template v-for="(part, pi) in inlineParts(it.text)" :key="pi">
              <slot name="t" :text="part">{{ part }}</slot>
              <input
                v-if="pi < inlineParts(it.text).length - 1"
                class="ex-inline-input"
                :readonly="showKey"
                :value="answers[it.no] || ''"
                @input="set(it.no, val($event))"
              />
            </template>
          </template>
          <slot v-else name="t" :text="it.text">{{ it.text }}</slot>
        </p>
        <p v-if="zhOf(it.text)" class="ex-zh">{{ zhOf(it.text) }}</p>

        <div v-if="judgeKeys(g).length" class="ex-opts">
          <label v-for="k in judgeKeys(g)" :key="k" class="ex-radio">
            <input type="radio" :name="`q${it.no}`" :checked="answers[it.no] === k" @change="set(it.no, k)" />
            {{ k }}
          </label>
        </div>
        <!-- 单选题的选项没复制下来：按说明里的字母给单选 -->
        <div v-else-if="g.sub === 'mcq' && !it.options?.length && mcqLetters(g).length" class="ex-opts">
          <label v-for="k in mcqLetters(g)" :key="k" class="ex-radio">
            <input type="radio" :name="`q${it.no}`" :checked="answers[it.no] === k" @change="set(it.no, k)" />
            {{ k }}
          </label>
        </div>
        <div v-else-if="it.options?.length" class="ex-opts col">
          <label v-for="o in it.options" :key="o.key" class="ex-radio block">
            <input type="radio" :name="`q${it.no}`" :checked="answers[it.no] === o.key" @change="set(it.no, o.key)" />
            <b>{{ o.key }}</b>
            <span><slot name="t" :text="o.text">{{ o.text }}</slot><em v-if="zhOf(o.text)" class="ex-zh-inline">{{ zhOf(o.text) }}</em></span>
          </label>
        </div>
        <!-- 配对：选项表里的字母；没有选项表的段落信息配对，选说明里写的段落字母 -->
        <select v-else-if="g.choices?.length || g.letters?.length" class="ex-select" :value="answers[it.no] || ''" @change="set(it.no, val($event))">
          <option value=""></option>
          <option v-for="k in g.choices?.length ? g.choices.map(c => c.key) : g.letters" :key="k" :value="k">{{ k }}</option>
        </select>
        <input
          v-else-if="inlineParts(it.text).length <= 1"
          class="ex-input"
          :readonly="showKey"
          :value="answers[it.no] || ''"
          @input="set(it.no, val($event))"
        />
        <p v-if="showKey && keyOf(it.no) && shown(it.no)" class="ex-answer" :class="markOf(it.no)">
          <i class="ri-key-2-line" title="答案"></i>{{ keyOf(it.no) }}
          <span v-if="isAi(it.no)" class="ex-ai-tag" title="AI 答案">AI</span>
          <button v-if="canLocate(it.no)" class="ex-locate" title="出处" @click="locate(it.no)"><i class="ri-focus-3-line"></i>出处</button>
        </p>
        <p v-if="showKey && openExp.has(it.no) && explainOf(it.no)" class="ex-explain">{{ explainOf(it.no) }}</p>
      </div>
    </section>

    <!-- 作文：自己写，实时字数 -->
    <section v-if="exam.type === 'writing'" class="ex-group">
      <h4 class="ex-head">{{ /Translation/i.test(exam.title) ? '我的译文' : '我的作文' }} <span class="ex-count">{{ essayWords }} 词</span></h4>
      <textarea class="ex-essay" :value="essay" rows="14" @input="emit('essay', val($event))"></textarea>
    </section>

    <div class="ex-bottom">
    <!-- 题号条：一个题组一段，做过的填实，点一下跳到那道题 -->
    <nav v-if="total" class="ex-nav">
      <span v-for="g in groups" :key="g.title" class="ex-nav-group">
        <button
          v-for="n in g.to - g.from + 1"
          :key="n"
          class="ex-nav-no"
          :class="[{ done: isDone(g, g.from + n - 1) }, markOf(multiPick(g) ? g.from : g.from + n - 1)]"
          @click="jump(g, g.from + n - 1)"
        >{{ g.from + n - 1 }}</button>
      </span>
    </nav>
    <div class="ex-foot">
      <span v-if="total && showKey" class="ex-score" title="答对"><i class="ri-check-line"></i>{{ rightCount }} / {{ total }}</span>
      <span v-else-if="total" title="已答"><i class="ri-edit-line"></i>{{ answeredCount }} / {{ total }}</span>
      <span v-else></span>
      <span class="ex-foot-actions">
        <button v-if="canTranslate" class="ghost-btn small" :disabled="translating" @click="emit('translate')">
          {{ translating ? '翻译中…' : '翻译题目' }}
        </button>
        <button v-if="total" class="ghost-btn small" :disabled="!answeredCount" @click="emit('update', {})">清空</button>
      </span>
    </div>
    </div>

    <div v-if="zoom" class="ex-zoom" @click="zoom = ''"><img :src="zoom" alt="" /></div>
  </aside>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { noteLineText, examTexts, examGroups, type ExamPaper, type ExamGroup, type NoteSeg } from '@/shared/core/examPaper'
import { examTableOf, isTableGroup, splitHeadZh, type ShownTable } from '@/shared/core/examTable'
import { answerMatches } from '@/shared/core/examBook'
import { letterRange } from '@/shared/core/examTypes'

const props = defineProps<{
  exam: ExamPaper
  answers: Record<number, string>
  showZh: boolean
  essay?: string
  translating?: boolean
  aiReady?: boolean
  /** 正在排成表格的题组（下标） */
  tabulating?: number | null
  /** 显示答案和解析（眼睛）。放在外面：原文那边的出处标记跟着它开关 */
  reveal: boolean
  /** AI 正在写解析：进度文字（「3/10」），空就是没在写 */
  explaining?: string
  /** 原文里找得到出处的题号 */
  locatable?: number[]
}>()
const emit = defineEmits<{
  (e: 'update', v: Record<number, string>): void
  (e: 'images', v: string[]): void
  (e: 'essay', v: string): void
  (e: 'translate'): void
  (e: 'tabulate', groupIndex: number): void
  (e: 'update:reveal', v: boolean): void
  (e: 'explain'): void
  /** 在原文里定位这道题的出处 */
  (e: 'locate', no: number): void
}>()

const zoom = ref('')
/** 旧数据里题干被当成说明、选项挤成一张表的选择题组：显示前拆回一题一块（examPaper.repairGroup） */
const groups = computed(() => examGroups(props.exam))
/** 每个题组按表格显示的样子（不是表格的是 null） */
const tables = computed<(ShownTable | null)[]>(() => groups.value.map(g => (g.kind === 'fill' && g.notes?.length ? examTableOf(g) : null)))
const tableOf = (gi: number) => tables.value[gi] || null
/** 表头每一列的中文：有逐列翻译用逐列的，没有就把整行表头的翻译按空格切开 */
function headZh(g: ExamGroup, gi: number): string[] {
  const t = tableOf(gi)
  if (!t || !props.showZh) return []
  const each = t.head.map(h => zhOf(h))
  if (each.every(Boolean)) return each
  return t.titleIsHead ? splitHeadZh(zhOf(g.notesTitle), t.head.length) : []
}
const root = ref<HTMLElement | null>(null)
const val = (e: Event) => (e.target as HTMLInputElement).value

function zhOf(t?: string): string {
  if (!props.showZh || !t) return ''
  return props.exam.zh?.[t.trim()] || ''
}
const canTranslate = computed(() => {
  if (!props.aiReady) return false
  const texts = examTexts(props.exam)
  return texts.some(t => !props.exam.zh?.[t])
})

function judgeKeys(g: ExamGroup): string[] {
  if (g.kind === 'tfng') return ['TRUE', 'FALSE', 'NOT GIVEN']
  if (g.kind === 'ynng') return ['YES', 'NO', 'NOT GIVEN']
  return []
}

/** 没有逐题题号、只有一张选项表的多选（Choose TWO letters） */
function multiPick(g: ExamGroup): boolean {
  return !g.items.length && !!g.choices?.length && g.kind !== 'fill'
}
function picked(no: number): string[] {
  return (props.answers[no] || '').split(',').filter(Boolean)
}
function togglePick(g: ExamGroup, key: string) {
  const cur = picked(g.from)
  const limit = g.to - g.from + 1
  const next = cur.includes(key) ? cur.filter(k => k !== key) : [...cur, key].slice(-limit)
  set(g.from, next.sort().join(','))
}

/** 题干里的空位：连续的点、下划线、省略号 */
function inlineParts(text: string): string[] {
  return text.split(/\s*(?:[._]{3,}|…{1,}|\u2026+)\s*/)
}

function set(no: number, v: string) {
  const next = { ...props.answers }
  if (v.trim()) next[no] = v
  else delete next[no]
  emit('update', next)
}

const total = computed(() => groups.value.reduce((s, g) => s + (g.to - g.from + 1), 0))
const answeredCount = computed(() =>
  Object.values(props.answers).reduce((s, v) => s + (v.includes(',') ? v.split(',').length : 1), 0)
)
/* ---------- 题号条 ---------- */
function isDone(g: ExamGroup, no: number): boolean {
  if (multiPick(g)) return picked(g.from).length > no - g.from
  return !!props.answers[no]
}
function jump(g: ExamGroup, no: number) {
  scrollToQ(no, g.from)
  if (showKey.value) openOne(multiPick(g) ? g.from : no)
  // 解析模式：点题号，原文那边同时跳到出处
  if (showKey.value && canLocate(no)) emit('locate', no)
}
function scrollToQ(no: number, fallback = no) {
  const el = (root.value?.querySelector(`[data-q="${no}"]`) || root.value?.querySelector(`[data-q="${fallback}"]`)) as HTMLElement | null
  if (!el) return
  // 只滚题目栏自己，不带着整页滚（整页一滚，工具栏、录音条就被推出去了）
  const box = root.value
  if (box && box.scrollHeight > box.clientHeight + 4 && getComputedStyle(box).overflowY !== 'visible') {
    const r = el.getBoundingClientRect()
    const b = box.getBoundingClientRect()
    box.scrollTo({ top: box.scrollTop + r.top - b.top - (box.clientHeight - Math.min(r.height, box.clientHeight)) / 2, behavior: 'smooth' })
  } else el.scrollIntoView({ block: 'center', behavior: 'smooth' })
  el.classList.remove('ex-flash')
  void el.offsetWidth
  el.classList.add('ex-flash')
  setTimeout(() => el.classList.remove('ex-flash'), 1600)
}
/** 原文里点了 Q 标记：跳到这道题（多选题没有单独的题号块，落到题组开头） */
function jumpTo(no: number) {
  const g = groups.value.find(x => no >= x.from && no <= x.to)
  scrollToQ(no, g?.from ?? no)
  if (showKey.value) openOne(g && multiPick(g) ? g.from : no)
}
defineExpose({ jumpTo })

/* ---------- 选项表缺失：用说明里的字母 ---------- */
function pickKeys(g: ExamGroup): string[] {
  return g.choices?.length ? g.choices.map(c => c.key) : g.letters || []
}
function mcqLetters(g: ExamGroup): string[] {
  const L = letterRange(g.instructions.join(' ')).filter(k => /^[A-L]$/.test(k))
  return L.length ? L : ['A', 'B', 'C', 'D']
}
function optsMissing(g: ExamGroup): boolean {
  return !!g.boxMissing || (g.sub === 'mcq' && g.items.some(it => !it.options?.length))
}

/* ---------- 解析模式：错的悬停看答案，点作答处看解析 ----------
 * 2026-12-02 照做题网站的解析模式：打开眼睛后作答处变成只读，答对绿、答错红；
 * 鼠标停在答错的地方浮出正确答案；点作答处（输入框、下拉、选项、题号）展开这道题的答案和解析，再点收起。
 * 没作答的题直接显示答案。原来一打开眼睛，每道题的答案、解析全部铺开，一页看不过来。
 */
const openExp = ref(new Set<number>())
watch(() => props.reveal, v => { if (!v) openExp.value = new Set() })
watch(() => props.exam, () => { openExp.value = new Set() })
function openOne(no: number) {
  if (openExp.value.has(no)) return
  openExp.value = new Set([...openExp.value, no])
}
function toggleExp(no: number) {
  const next = new Set(openExp.value)
  if (next.has(no)) next.delete(no)
  else next.add(no)
  openExp.value = next
}
/** 这道题的答案行要不要显示：没作答的直接显示；作答了的点开才显示（错的平时靠悬停看） */
function shown(no: number): boolean {
  return !props.answers[no] || openExp.value.has(no)
}
function shownKeys(line: NoteSeg[]) {
  return lineKeys(line).filter(k => shown(k.no))
}
/** 答错的地方悬停浮出的正确答案 */
function tipOf(no: number): string {
  return showKey.value && markOf(no) === 'wrong' && !openExp.value.has(no) ? keyOf(no) || groupKeyOf(no) : ''
}
function groupKeyOf(no: number): string {
  const g = groups.value.find(x => x.from === no && multiPick(x))
  return g ? groupKey(g) : ''
}
const CONTROL = 'input, select, label.ex-radio, .ex-no, .ex-blank, .ex-answer'
/** 解析模式里按下作答控件：不让下拉展开、不让单选改选 */
function guard(e: MouseEvent) {
  if (!showKey.value) return
  const t = e.target as HTMLElement
  if (t.closest('.ex-locate')) return
  if (t.closest('input, select, label.ex-radio')) e.preventDefault()
}
function review(e: MouseEvent, no: number) {
  if (!showKey.value) return
  const t = e.target as HTMLElement
  if (t.closest('.ex-locate') || !t.closest(CONTROL)) return
  e.preventDefault()
  e.stopPropagation()
  toggleExp(no)
  if (openExp.value.has(no) && canLocate(no)) emit('locate', no)
}

/* ---------- 出处、AI ---------- */
const locSet = computed(() => new Set(props.locatable || []))
function canLocate(no: number): boolean {
  return locSet.value.has(no)
}
function locate(no: number) {
  emit('locate', no)
}
function isAi(no: number): boolean {
  return !!props.exam.aiKey?.includes(no) && !!keyOf(no)
}
const explainTitle = computed(() => (Object.keys(props.exam.explain || {}).length >= total.value ? '重新生成' : 'AI 解析'))

/* ---------- 对答案 ---------- */
const showKey = computed({
  get: () => props.reveal,
  set: (v: boolean) => emit('update:reveal', v)
})
const hasKey = computed(() => Object.keys(props.exam.answerKey || {}).length > 0 || Object.keys(props.exam.explain || {}).length > 0)
function explainOf(no: number): string {
  return props.exam.explain?.[no] || ''
}
function lineExplains(line: NoteSeg[]): { no: number; text: string }[] {
  const out: { no: number; text: string }[] = []
  for (const s of line) if ('blank' in s && openExp.value.has(s.blank) && explainOf(s.blank)) out.push({ no: s.blank, text: explainOf(s.blank) })
  return out
}
function keyOf(no: number): string {
  return props.exam.answerKey?.[no] || ''
}
/** 填空笔记这一行里各个空位的答案 */
function lineKeys(line: NoteSeg[]): { no: number; key: string }[] {
  const out: { no: number; key: string }[] = []
  for (const s of line) if ('blank' in s && keyOf(s.blank)) out.push({ no: s.blank, key: keyOf(s.blank) })
  return out
}
/** 多选题组：整组的答案字母 */
function groupKey(g: ExamGroup): string {
  const out: string[] = []
  for (let n = g.from; n <= g.to; n++) for (const k of keyOf(n).match(/\b[A-L]\b/g) || []) if (!out.includes(k)) out.push(k)
  return out.sort().join(' ')
}
/** 这一题答对了几个（多选按选中的个数算，其余 0 或 1） */
function rightIn(no: number): number {
  const mine = props.answers[no] || ''
  if (!mine || !keyOf(no)) return 0
  const g = groups.value.find(x => no >= x.from && no <= x.to)
  if (g && multiPick(g)) {
    const key = groupKey(g).split(' ')
    return mine.split(',').filter(k => key.includes(k)).length
  }
  return answerMatches(mine, keyOf(no)) ? 1 : 0
}
function markOf(no: number): string {
  if (!showKey.value || !props.answers[no] || !keyOf(no)) return ''
  const g = groups.value.find(x => no >= x.from && no <= x.to)
  const full = g && multiPick(g) ? g.to - g.from + 1 : 1
  return rightIn(no) >= full ? 'right' : 'wrong'
}
const rightCount = computed(() => Object.keys(props.answers).reduce((s, k) => s + rightIn(Number(k)), 0))

const essayWords = computed(() => (props.essay || '').split(/\s+/).filter(w => /[A-Za-z]/.test(w)).length)

/* ---------- 配图：选文件或直接粘贴 ---------- */
function readAsDataUrl(f: File): Promise<string> {
  return new Promise((res, rej) => {
    const r = new FileReader()
    r.onload = () => res(String(r.result))
    r.onerror = () => rej(r.error)
    r.readAsDataURL(f)
  })
}
async function addImages(files: File[]) {
  const imgs = files.filter(f => f.type.startsWith('image/'))
  if (!imgs.length) return
  const urls = await Promise.all(imgs.map(readAsDataUrl))
  emit('images', [...(props.exam.images || []), ...urls])
}
function onPickImages(e: Event) {
  const input = e.target as HTMLInputElement
  addImages(Array.from(input.files || []))
  input.value = ''
}
function onPaste(e: ClipboardEvent) {
  const files = Array.from(e.clipboardData?.files || [])
  if (files.some(f => f.type.startsWith('image/'))) {
    e.preventDefault()
    addImages(files)
  }
}
function removeImage(i: number) {
  const next = [...(props.exam.images || [])]
  next.splice(i, 1)
  emit('images', next)
}
</script>

<style scoped>
.exam-panel {
  font-size: var(--text-base);
  line-height: 1.7;
  color: var(--c-text);
}
.ex-group { margin-bottom: var(--space-xl); }
.ex-section { font-size: var(--text-lg); margin: 0 0 var(--space-xs); color: var(--c-accent); }
.ex-head { font-size: var(--text-lg); margin: 0 0 var(--space-sm); display: flex; align-items: baseline; gap: var(--space-sm); }
.ex-count { font-size: var(--text-sm); font-weight: 400; color: var(--c-text-2); }
.ex-instr { margin: 0 0 var(--space-xs); }
.ex-zh { margin: 2px 0 0; color: var(--c-text-2); font-size: var(--text-sm); line-height: 1.6; }
.ex-zh-inline { display: block; font-style: normal; color: var(--c-text-2); font-size: var(--text-sm); }
.ex-judge {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: var(--space-2xs) var(--space-lg);
  margin: var(--space-sm) 0 var(--space-md);
}
.ex-judge dt { font-weight: 700; }
.ex-judge dd { margin: 0; }
.ex-choices { list-style: none; padding: 0; margin: var(--space-sm) 0; }
.ex-choices li { display: flex; gap: var(--space-sm); margin-bottom: var(--space-2xs); }
.ex-choices b { flex: none; min-width: 2em; }
/* 选项文字那一栏：flex 子项默认不肯比内容窄，长单词会把整行撑破；给它剩余宽度并允许断词 */
.ex-choices li > span, .ex-radio > span { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.ex-item {
  margin: var(--space-sm) 0;
  padding: var(--space-sm) var(--space-md);
  border-radius: var(--radius-md);
  background: var(--c-surface-2);
}
.ex-stem { margin: 0 0 var(--space-xs); }
/* 解析模式：作答处按对错上色；答错的悬停浮出正确答案 */
.ex-blank, .ex-item { position: relative; }
.ex-blank.right input, .ex-blank.right select, .ex-item.right .ex-input, .ex-item.right .ex-inline-input, .ex-item.right .ex-select {
  color: var(--c-success); border-color: var(--c-success);
}
.ex-blank.wrong input, .ex-blank.wrong select, .ex-item.wrong .ex-input, .ex-item.wrong .ex-inline-input, .ex-item.wrong .ex-select {
  color: var(--c-danger); border-color: var(--c-danger); text-decoration: line-through; text-decoration-thickness: 1px;
}
.ex-item.right input[type="radio"]:checked, .ex-item.right input[type="checkbox"]:checked { accent-color: var(--c-success); }
.ex-item.wrong input[type="radio"]:checked, .ex-item.wrong input[type="checkbox"]:checked { accent-color: var(--c-danger); }
.ex-key-tip {
  position: absolute; left: 0; bottom: calc(100% + var(--space-2xs)); z-index: var(--z-raised);
  padding: var(--space-2xs) var(--space-xs); border-radius: var(--radius-sm);
  background: var(--c-success); color: var(--c-text-on-accent);
  font-size: var(--text-xs); font-weight: 600; line-height: 1.4; white-space: nowrap; text-indent: 0;
  opacity: 0; transform: translateY(var(--space-2xs)); pointer-events: none;
  transition: opacity var(--dur-fast), transform var(--dur-fast);
}
.ex-item > .ex-key-tip { left: auto; right: var(--space-sm); bottom: auto; top: var(--space-xs); transform: translateY(calc(-1 * var(--space-2xs))); }
.ex-blank:hover > .ex-key-tip, .ex-item:hover > .ex-key-tip { opacity: 1; transform: none; }
.ex-item.compact {
  display: inline-flex; align-items: center; gap: var(--space-xs);
  margin: 0 var(--space-xs) var(--space-xs) 0; padding: var(--space-xs) var(--space-sm);
}
.ex-item.compact .ex-stem { margin: 0; }
.ex-item.compact .ex-no { margin-right: 0; }
.ex-no {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 1.6em;
  height: 1.6em;
  margin-right: var(--space-xs);
  padding: 0 var(--space-2xs);
  border-radius: var(--radius-sm);
  background: var(--c-text);
  color: var(--c-surface);
  font-size: var(--text-sm);
  font-weight: 700;
}
.ex-item.done .ex-no { background: var(--c-accent); color: var(--c-text-on-accent); }
/* 对答案：答对、答错只改题号和答案的颜色 */
.ex-item.right .ex-no { background: var(--c-success); }
.ex-item.wrong .ex-no { background: var(--c-danger); }
/* 答案在题目下面单独一行 */
.ex-answer {
  display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--space-2xs) var(--space-sm);
  margin: var(--space-xs) 0 0; padding: var(--space-2xs) var(--space-sm);
  border-radius: var(--radius-md); background: var(--c-success-soft);
  color: var(--c-success); font-size: var(--text-sm); font-weight: 600;
}
.ex-answer.wrong { background: var(--c-danger-soft); color: var(--c-danger); }
.ex-answer i { margin: 0; font-weight: 400; }
/* 解析：跟在答案下面，左边一道细线，字比题干小一号 */
.ex-explain {
  margin: var(--space-xs) 0 0; padding-left: var(--space-sm);
  border-left: 2px solid var(--c-line);
  color: var(--c-text-2); font-size: var(--text-sm); line-height: 1.7;
}
.ex-explain b { margin-right: var(--space-xs); font-weight: 600; color: var(--c-text-3); }
.ex-answer-one { margin-right: var(--space-sm); white-space: nowrap; }
.ex-answer-one.wrong { color: var(--c-danger); }
.ex-answer-one b { margin-right: var(--space-2xs); font-weight: 400; opacity: .7; }
.ex-note-line .ex-answer { margin-bottom: var(--space-xs); }
.ex-score { color: var(--c-success); }
/* 底部：题号条 + 操作，贴在题目栏底部 */
.ex-bottom {
  position: sticky; bottom: 0; z-index: var(--z-raised);
  padding-top: var(--space-xs);
  background: var(--c-surface);
}
.ex-bottom .ex-foot { position: static; margin-top: var(--space-xs); }
.ex-nav { display: flex; flex-wrap: wrap; gap: var(--space-xs) var(--space-sm); }
.ex-nav-group { display: inline-flex; gap: var(--space-2xs); }
.ex-nav-no {
  min-width: 26px; height: 26px; padding: 0 var(--space-2xs);
  border: none; border-radius: var(--radius-sm);
  background: var(--c-surface-2); color: var(--c-text-2);
  font: inherit; font-size: var(--text-xs); font-variant-numeric: tabular-nums; cursor: pointer;
  transition: background var(--dur-base), color var(--dur-base), transform var(--dur-fast);
}
.ex-nav-no:hover { background: var(--c-hover); color: var(--c-text); }
.ex-nav-no:active { transform: scale(.92); }
.ex-nav-no.done { background: var(--c-text); color: var(--c-surface); }
.ex-nav-no.right { background: var(--c-success); color: var(--c-text-on-accent); }
.ex-nav-no.wrong { background: var(--c-danger); color: var(--c-text-on-accent); }
.ex-foot i { margin-right: var(--space-2xs); }
.ex-opts { display: flex; flex-wrap: wrap; gap: var(--space-xs) var(--space-lg); margin-top: var(--space-xs); }
.ex-opts.col { flex-direction: column; }
.ex-radio { display: inline-flex; align-items: flex-start; gap: var(--space-xs); cursor: pointer; }
.ex-radio.block { display: flex; }
.ex-radio input { margin-top: 0.45em; }
.ex-radio b { flex: none; }
.ex-input, .ex-blank input, .ex-inline-input {
  border: none;
  border-bottom: 1px solid var(--c-line);
  background: transparent;
  color: var(--c-text);
  font: inherit;
  padding: 0 var(--space-2xs);
}
.ex-input { width: 100%; }
.ex-inline-input { width: 9em; margin: 0 var(--space-2xs); }
.ex-input:focus, .ex-blank input:focus, .ex-inline-input:focus { outline: none; border-bottom-color: var(--c-accent); }
.ex-select, .ex-blank select {
  font: inherit;
  padding: 1px var(--space-xs);
  border: 1px solid var(--c-line);
  border-radius: var(--radius-sm);
  background: var(--c-surface);
  color: var(--c-text);
}
.ex-notes { padding: var(--space-md); border: 1px solid var(--c-line-soft); border-radius: var(--radius-md); }
.ex-table-hint { display: flex; justify-content: flex-end; margin: calc(-1 * var(--space-xs)) 0 var(--space-xs); }
/* 表格填空：窄的时候表格自己横向滚，不把整栏撑宽 */
.ex-table-box { padding: var(--space-sm); }
.ex-table-scroll { overflow-x: auto; }
.ex-table {
  width: 100%; border-collapse: collapse; table-layout: auto;
  font-size: var(--text-sm); line-height: 1.6;
}
.ex-table th, .ex-table td {
  min-width: 7.5em; padding: var(--space-xs) var(--space-sm);
  border: 1px solid var(--c-line-soft); vertical-align: top; text-align: left;
}
.ex-table th { background: var(--c-surface-2); font-weight: 700; }
.ex-table th .ex-zh { display: block; font-weight: 400; }
.ex-cell-line + .ex-cell-line { margin-top: var(--space-xs); padding-top: var(--space-xs); border-top: 1px dashed var(--c-line-soft); }
.ex-cell-line .ex-blank { margin: 2px 0; }
.ex-notes-title { font-weight: 700; text-align: center; margin: 0 0 var(--space-sm); }
.ex-notes-title .ex-zh { display: block; font-weight: 400; }
.ex-note-line { margin: 0 0 var(--space-sm); padding-left: 1em; text-indent: -1em; }
.ex-note-line::before { content: '· '; }
.ex-note-line .ex-zh { text-indent: 0; }
.ex-blank { display: inline-flex; align-items: center; margin: 0 var(--space-2xs); text-indent: 0; }
.ex-images { display: flex; flex-wrap: wrap; gap: var(--space-sm); margin: 0 0 var(--space-lg); }
.ex-fig { position: relative; margin: 0; max-width: 100%; }
.ex-fig img { display: block; max-width: 100%; max-height: 360px; border-radius: var(--radius-md); border: 1px solid var(--c-line-soft); cursor: zoom-in; }
.ex-img-del {
  position: absolute; top: 4px; right: 4px;
  background: var(--c-surface);
  opacity: 0; transition: opacity var(--dur-fast);
}
.ex-fig:hover .ex-img-del { opacity: 1; }
@media (hover: none) { .ex-img-del { opacity: 1; } }
.ex-img-add {
  display: inline-flex; align-items: center; justify-content: center;
  width: 64px; height: 64px;
  border: 1px dashed var(--c-line); border-radius: var(--radius-md);
  color: var(--c-text-2); cursor: pointer;
}
.ex-essay {
  width: 100%;
  box-sizing: border-box;
  font: inherit;
  line-height: 1.8;
  padding: var(--space-sm) var(--space-md);
  border: 1px solid var(--c-line);
  border-radius: var(--radius-md);
  background: var(--c-surface);
  color: var(--c-text);
  resize: vertical;
}
.ex-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: var(--c-text-2);
  font-size: var(--text-sm);
}
.ex-head-row { display: flex; align-items: center; justify-content: space-between; gap: var(--space-sm); margin: 0 0 var(--space-sm); }
.ex-head-row .ex-head { flex: 1; min-width: 0; margin: 0; }
.ex-eye {
  flex: none;
  display: inline-flex; align-items: center; gap: 4px;
  height: 32px; min-width: 32px; padding: 0 8px; justify-content: center;
  border: 1px solid var(--c-line); border-radius: 16px;
  background: var(--c-surface); color: var(--c-text-2);
  font: inherit; font-size: 12px; cursor: pointer;
  i { font-size: 18px; line-height: 1; }
  &:hover { color: var(--c-text); border-color: var(--c-text-3); }
  &.on { color: var(--c-accent); border-color: var(--c-accent); background: var(--c-accent-soft); }
  &.none { opacity: .45; cursor: help; }
}
.ex-eye-score { font-variant-numeric: tabular-nums; }
.ex-miss {
  margin-left: var(--space-xs); padding: 0 var(--space-xs);
  border-radius: var(--radius-full); background: var(--c-danger-soft); color: var(--c-danger);
  font-size: var(--text-2xs); font-weight: 600; vertical-align: 0.2em;
}
.ex-head-btns { flex: none; display: inline-flex; gap: var(--space-xs); }
.ex-ai:disabled { cursor: progress; opacity: .8; }
.ex-ai .ui-spin { width: 1em; height: 1em; }
/* AI 给的答案：和书后答案分开，小小一个标 */
.ex-ai-tag {
  display: inline-block; margin-left: var(--space-2xs); padding: 0 var(--space-2xs);
  border: 1px solid currentColor; border-radius: var(--radius-sm);
  font-size: var(--text-2xs); font-weight: 700; line-height: 1.4; opacity: .7; vertical-align: 0.1em;
  text-indent: 0;
}
/* 定位原文：答案行最右边 */
.ex-locate {
  display: inline-flex; align-items: center; gap: var(--space-2xs);
  margin-left: auto; padding: 0 var(--space-xs);
  border: none; border-radius: var(--radius-sm); background: transparent;
  color: inherit; font: inherit; font-size: var(--text-xs); font-weight: 400; cursor: pointer; opacity: .75;
  text-indent: 0;
}
.ex-locate:hover { opacity: 1; background: var(--c-hover); }
.ex-answer-one .ex-locate { margin-left: var(--space-2xs); padding: 0 var(--space-2xs); }
/* 从原文的 Q 标记跳过来：闪一下 */
.ex-flash { animation: exFlash 1.6s ease; }
@keyframes exFlash {
  0%, 30% { box-shadow: 0 0 0 2px var(--c-accent); }
  100% { box-shadow: 0 0 0 2px transparent; }
}
.ex-foot-actions { display: inline-flex; gap: var(--space-xs); }
.ex-zoom {
  position: fixed; inset: 0; z-index: 2000;
  display: flex; align-items: center; justify-content: center;
  background: var(--c-mask); cursor: zoom-out;
}
.ex-zoom img { max-width: 92vw; max-height: 92vh; border-radius: var(--radius-md); }
</style>

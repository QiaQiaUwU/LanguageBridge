/**
 * 一轮学习的流程编排。
 *
 * ── 为什么不照搬 TypeWords 的阶段制 ──
 * TypeWords 一轮默认只有 20 个新词（perDayStudyNumber: 20，复习比 3）。它的流程是
 *   跟写新词（7 个一组：跟写一组 → 回头拼写这一组）→ 全部新词听写 → 全部新词默写
 *   → 旧词自测 → 旧词听写 → 旧词默写 → 最后一起重练错词
 * 20 个词这样走没问题：听写、默写离学的时候不远，错词回炉也就隔十几个词。
 * 我们一轮动辄 100–200 个新词，照这个阶段制走，「检测」和「错词回炉」都要等
 * 200 个词全部跟写完才轮到 —— 前面学的早忘了，错词也堆到最后一锅端。
 *
 * ── 这里的做法：把一轮切成模块，每个模块自己走完一个完整的小循环 ──
 *
 *   有配套教材时，一个模块 = 教材里的一课（一段短文），而且**一组 = 课文里的一句话**：
 *     先按课文的句子重排单词，同一句里的词放进同一组（一句词少就把相邻几句并成一组，不超过 groupSize）
 *     组 1：跟写这一句的词（不计错）→ 拼写（计错）→ 拼错的当场回炉 → 听写这一句话
 *     组 2：同上 …
 *     模块检测：听写本模块的词 → 默写（顺带抽几个前面模块错过的词）→ 错的回炉
 *     课文：整课的小短文放出来读，读完存进阅读助手
 *   没有教材时一个模块 ≈ 3 个小组（约 21 词），一组 7 个词，没有句子听写和课文。
 *   模块 2 …
 *   复习：旧词也按模块大小分块，每块 自测 → 听写 → 默写（TypeWords 的复习三段）
 *   收尾：回炉两次还没对的词，最后再来一轮
 *
 * 纯函数、只认词的字符串，不碰 store / Vue：页面和单测共用一套规则。
 */
import type { PracticeMode, PracticeType } from './studySettings'

export type BlockRole =
  | 'learn'       // 跟写（看着词打，不计错）
  | 'groupSpell'  // 小组拼写（遮住词打，计错）
  | 'check'       // 模块检测（听写 / 默写）
  | 'review'      // 旧词复习
  | 'retry'       // 错词回炉：先跟写一遍（不计错）
  | 'retrySpell'  // 错词回炉：再拼写一遍（计错）
  | 'sentence'    // 句子听写：这一组的词都在这几句话里，学完听写整句
  | 'lesson'      // 放课文（运行时判断有没有学完的课）
  | 'final'       // 收尾：本轮还没过关的词（运行时填词）

export interface PlanBlock {
  id: string
  role: BlockRole
  /** 打字卡片的类型；lesson / final 占位块运行时再定 */
  type?: PracticeType
  words: string[]
  /** 属于第几个模块（下标）；收尾块是 -1 */
  module: number
  /** 模块内第几个小组（从 0 开始），只有跟写 / 小组拼写有 */
  group?: number
  label: string
  /** 这一块打错算不算错（进错词本、影响 FSRS 评级） */
  scored: boolean
  /** 回炉第几次，防止无限回炉 */
  attempt?: number
  /** 句子听写块要听写的句子 */
  sentences?: PlanSentence[]
  /** 句子块的做法：听写（听音写句子）还是翻译（看中文写英文） */
  sentenceMode?: 'listen' | 'translate'
  /** 句子从单词的例句里取（运行时挑：错过的词优先），不是课文 */
  fromExamples?: boolean
}

/** 课文里的一句话，和它用到的教材词 */
export interface PlanSentence {
  en: string
  zh: string
  /** 这句里出现的这一课的词（含以前学过的）：全都学过才听写这句 */
  words: string[]
  /** 这句里这一轮新学的词：听写时拼错了算这几个词错 */
  targets: string[]
}

export interface PlanLesson {
  id: string
  topic: string
  words: string[]
  sentences?: { en: string; zh: string }[]
}

export interface PlanModule {
  index: number
  kind: 'new' | 'review'
  title: string
  words: string[]
  groups: string[][]
  /** 这个模块对应教材里的哪一课 */
  lessonId?: string
}

export interface StudyPlan {
  modules: PlanModule[]
  blocks: PlanBlock[]
}

export interface PlanOptions {
  mode: PracticeMode
  groupSize: number
  /** 一个模块几个小组 */
  moduleGroups: number
  /** 模块学完要不要听写 + 默写检测 */
  moduleCheck: boolean
  /** 模块检测后面再加例句听写、例句翻译 */
  exampleCheck?: boolean
  /** 教材的课：用来决定模块怎么切、组怎么分（按句子）、模块标题叫什么 */
  lessons?: PlanLesson[]
}

const low = (w: string) => w.toLowerCase()
let seq = 0
const bid = () => `b${Date.now().toString(36)}${(seq++).toString(36)}`

function chunk<T>(a: T[], n: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n))
  return out
}

/** 切小组：最后剩一两个词就并进前一组（一组 8–9 个也比单独一个只有 1 个词的「组」强） */
function chunkGroups<T>(a: T[], n: number): T[][] {
  const out = chunk(a, n)
  if (out.length > 1 && out[out.length - 1].length < Math.min(3, n)) {
    const tail = out.pop()!
    out[out.length - 1] = [...out[out.length - 1], ...tail]
  }
  return out
}

function shuffle<T>(a: T[]): T[] {
  const r = [...a]
  for (let i = r.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[r[i], r[j]] = [r[j], r[i]]
  }
  return r
}

/**
 * 新词切模块。
 * 有教材：一课一个模块（今天学到的这一课的那部分词），课文要跟着模块走，所以不拆不并。
 *        不在任何一课里的零散词，按固定大小另成模块。
 * 没教材：按固定大小切。
 */
export function splitModules(words: string[], o: PlanOptions): string[][] {
  const cap = Math.max(o.groupSize, o.groupSize * Math.max(1, o.moduleGroups))
  const lessonOf = new Map<string, string>()
  for (const l of o.lessons || []) for (const w of l.words) lessonOf.set(low(w), l.id)
  if (!lessonOf.size) return chunk(words, cap)

  const out: string[][] = []
  let cur: string[] = []
  let curLesson: string | undefined
  for (const w of words) {
    const l = lessonOf.get(low(w))
    const changed = cur.length > 0 && l !== curLesson
    // 课换了另起；不属于任何课的散词才按大小切
    if (changed || (l === undefined && cur.length >= cap)) {
      out.push(cur)
      cur = []
    }
    cur.push(w)
    curLesson = l
  }
  if (cur.length) out.push(cur)
  return out
}

/* ---------- 句子里有没有这个词 ---------- */

/**
 * 句子里的某个词是不是这个单词（含常见变形）：
 * 复数 / 三单（s、es、ies）、过去式（d、ed、ied、双写辅音+ed）、进行时（ing、去 e 加 ing、双写+ing）。
 * 词组（take part in）直接看整句里有没有这一串。
 */
export function tokenIsWord(token: string, word: string): boolean {
  const t = token.toLowerCase()
  const w = word.toLowerCase()
  if (t === w) return true
  if (t.length <= w.length - 1) return false
  const forms = [w + 's', w + 'es', w + 'd', w + 'ed', w + 'ing', w + "'s"]
  if (w.endsWith('e')) forms.push(w.slice(0, -1) + 'ing')
  if (w.endsWith('y')) forms.push(w.slice(0, -1) + 'ies', w.slice(0, -1) + 'ied')
  if (/[^aeiou][aeiou][bdgklmnprt]$/.test(w)) forms.push(w + w.slice(-1) + 'ed', w + w.slice(-1) + 'ing')
  return forms.includes(t)
}

export function sentenceHasWord(sentence: string, word: string): boolean {
  if (/\s/.test(word.trim())) return sentence.toLowerCase().includes(word.trim().toLowerCase())
  return (sentence.match(/[A-Za-z]+(?:'[A-Za-z]+)?/g) || []).some(t => tokenIsWord(t, word))
}

/**
 * 按课文句子分组。
 * 依次看每一句：这句里出现的、这一轮要学的词归到这句（一个词只归第一次出现的那句）。
 * 相邻几句的词加起来不超过 groupSize 就并成一组；一句本身词多就自己一组，不把一句拆开。
 * 句子里没出现的词放到最后，按固定大小另成组（这些组没有句子听写）。
 * 课文还没写好、或者句子里一个这轮的词都没有，返回 null，退回按大小切。
 */
/** 一组至少几个词：一句只用到一两个新词时跟下一句并成一组 */
const MIN_GROUP = 3

export function sentenceGroups(moduleWords: string[], lesson: PlanLesson | undefined, groupSize: number):
  { groups: string[][]; sents: PlanSentence[][] } | null {
  if (!lesson?.sentences?.length) return null
  const today = new Map(moduleWords.map(w => [low(w), w]))
  const taken = new Set<string>()
  const units: { words: string[]; sent: PlanSentence }[] = []
  for (const s of lesson.sentences) {
    const inIt = lesson.words.filter(w => sentenceHasWord(s.en, w))
    const targets = inIt.filter(w => today.has(low(w)) && !taken.has(low(w))).map(w => today.get(low(w))!)
    if (!targets.length) continue
    for (const t of targets) taken.add(low(t))
    units.push({ words: targets, sent: { en: s.en, zh: s.zh, words: inIt, targets } })
  }
  if (!units.length) return null

  const groups: string[][] = []
  const sents: PlanSentence[][] = []
  let cw: string[] = []
  let cs: PlanSentence[] = []
  for (const u of units) {
    // 一句一组；只有词太少（不到 MIN_GROUP 个）的句子才跟下一句并，并了也不超过 groupSize
    if (cw.length && (cw.length >= MIN_GROUP || cw.length + u.words.length > groupSize)) {
      groups.push(cw); sents.push(cs); cw = []; cs = []
    }
    cw.push(...u.words)
    cs.push(u.sent)
  }
  if (cw.length) { groups.push(cw); sents.push(cs) }

  // 句子里没出现的词：先补满最后一组（如果它太小），剩下的另成组
  let rest = moduleWords.filter(w => !taken.has(low(w)))
  const last = groups[groups.length - 1]
  if (rest.length && last.length < MIN_GROUP) {
    const room = Math.max(0, Math.min(groupSize, MIN_GROUP + 1) - last.length)
    last.push(...rest.slice(0, room))
    rest = rest.slice(room)
  }
  for (const g of chunkGroups(rest, groupSize)) { groups.push(g); sents.push([]) }
  return { groups, sents }
}

/** 模块标题：教材里这一模块占比最大的那一课的话题 */
function moduleTitle(words: string[], o: PlanOptions, i: number, kind: 'new' | 'review'): string {
  if (kind === 'review') return `复习 ${i + 1}`
  const count = new Map<string, number>()
  for (const l of o.lessons || []) {
    const set = new Set(l.words.map(low))
    const n = words.filter(w => set.has(low(w))).length
    if (n) count.set(l.topic, n)
  }
  const top = [...count.entries()].sort((a, b) => b[1] - a[1])[0]
  return top ? top[0] : `模块 ${i + 1}`
}

const LEARN_TYPES: Partial<Record<PracticeMode, PracticeType>> = {
  identifyOnly: 'identify', listenOnly: 'listen', dictationOnly: 'dictation'
}
const TYPE_NAME: Record<PracticeType, string> = {
  followWrite: '跟写', spell: '拼写', identify: '自测', listen: '听写', dictation: '默写'
}

export function buildPlan(newWords: string[], reviewWords: string[], o: PlanOptions): StudyPlan {
  const modules: PlanModule[] = []
  const blocks: PlanBlock[] = []
  const g = Math.max(2, o.groupSize)

  // 随机复习：新旧混在一起全部默写，按模块大小分块，每块后面照样回炉
  if (o.mode === 'shuffle') {
    const all = shuffle([...newWords, ...reviewWords])
    chunk(all, g * Math.max(1, o.moduleGroups)).forEach((ws, i) => {
      modules.push({ index: i, kind: 'review', title: `随机默写 ${i + 1}`, words: ws, groups: chunkGroups(ws, g) })
      blocks.push({ id: bid(), role: 'review', type: 'dictation', words: ws, module: i, label: '随机默写', scored: true })
    })
    blocks.push({ id: bid(), role: 'final', words: [], module: -1, label: '收尾：错词再练', scored: true })
    return { modules, blocks }
  }

  const learnNew = o.mode !== 'review'
  if (learnNew) {
    const lessonOf = new Map<string, PlanLesson>()
    for (const l of o.lessons || []) for (const w of l.words) lessonOf.set(low(w), l)
    splitModules(newWords, o).forEach(raw => {
      const i = modules.length
      const lesson = lessonOf.get(low(raw[0]))
      const bySent = sentenceGroups(raw, lesson, g)
      const groups = bySent ? bySent.groups : chunkGroups(raw, g)
      // 按句子分组时单词的顺序也跟着句子走
      const ws = groups.flat()
      modules.push({ index: i, kind: 'new', title: moduleTitle(ws, o, i, 'new'), words: ws, groups, lessonId: lesson?.id })
      const single = LEARN_TYPES[o.mode]
      if (single) {
        blocks.push({ id: bid(), role: 'check', type: single, words: shuffle(ws), module: i, label: TYPE_NAME[single], scored: true })
      } else {
        groups.forEach((gw, gi) => {
          blocks.push({ id: bid(), role: 'learn', type: 'followWrite', words: gw, module: i, group: gi, label: `跟写 · 第 ${gi + 1} 组`, scored: false })
          blocks.push({ id: bid(), role: 'groupSpell', type: 'spell', words: gw, module: i, group: gi, label: `小组拼写 · 第 ${gi + 1} 组`, scored: true })
          const ss = bySent?.sents[gi] || []
          if (ss.length) {
            blocks.push({ id: bid(), role: 'sentence', words: gw, module: i, group: gi, label: `句子听写 · 第 ${gi + 1} 组`, scored: true, sentences: ss, sentenceMode: 'listen' })
          }
        })
        if (o.mode === 'system' && o.moduleCheck) {
          blocks.push({ id: bid(), role: 'check', type: 'listen', words: shuffle(ws), module: i, label: '模块检测 · 听写', scored: true })
          blocks.push({ id: bid(), role: 'check', type: 'dictation', words: shuffle(ws), module: i, label: '模块检测 · 默写', scored: true })
        }
        // 例句练习：单词会拼了，再放回句子里 —— 先听写几句例句，再看中文写几句（翻译）
        if (o.mode === 'system' && o.exampleCheck) {
          blocks.push({ id: bid(), role: 'sentence', words: ws, module: i, label: '例句听写', scored: true, sentenceMode: 'listen', fromExamples: true })
          blocks.push({ id: bid(), role: 'sentence', words: ws, module: i, label: '例句翻译', scored: true, sentenceMode: 'translate', fromExamples: true })
        }
      }
      blocks.push({ id: bid(), role: 'lesson', words: [], module: i, label: '课文', scored: false })
    })
  }

  // 旧词复习：只有完整流程、复习模式、单项模式才有
  if (reviewWords.length && o.mode !== 'free') {
    const types: PracticeType[] = LEARN_TYPES[o.mode] ? [LEARN_TYPES[o.mode]!] : ['identify', 'listen', 'dictation']
    chunk(reviewWords, g * Math.max(1, o.moduleGroups)).forEach((ws, k) => {
      const i = modules.length
      modules.push({ index: i, kind: 'review', title: moduleTitle(ws, o, k, 'review'), words: ws, groups: chunkGroups(ws, g) })
      for (const t of types) {
        blocks.push({ id: bid(), role: 'review', type: t, words: shuffle(ws), module: i, label: `复习 · ${TYPE_NAME[t]}`, scored: true })
      }
    })
  }

  blocks.push({ id: bid(), role: 'final', words: [], module: -1, label: '收尾：错词再练', scored: true })
  return { modules, blocks }
}

/** 最多回炉几次：再错的留到收尾，免得一个词卡住整个模块 */
export const MAX_RETRY = 2

/**
 * 一块计错的练完了，这一块里错的词马上回炉：跟写一遍（不计错）+ 拼写一遍（计错）。
 * 返回要插在当前块后面的块；没错词或者已经回炉够次数就返回空。
 */
export function retryBlocksFor(done: PlanBlock, wrong: string[]): PlanBlock[] {
  if (!done.scored || !wrong.length || done.role === 'final') return []
  const attempt = (done.attempt || 0) + 1
  if (attempt > MAX_RETRY) return []
  const label = attempt === 1 ? '错词回炉' : '错词再回炉'
  return [
    { id: bid(), role: 'retry', type: 'followWrite', words: shuffle(wrong), module: done.module, label: `${label} · 跟写`, scored: false, attempt },
    { id: bid(), role: 'retrySpell', type: 'spell', words: shuffle(wrong), module: done.module, label: `${label} · 拼写`, scored: true, attempt }
  ]
}

/**
 * 模块检测顺带抽前面模块错过的词（间隔重复：隔一个模块再见一次）。
 * 只抽还没并进检测里的，最多 n 个。
 */
export function spacedExtras(plan: StudyPlan, moduleIdx: number, wrongEver: Set<string>, n = 4): string[] {
  const mine = new Set((plan.modules[moduleIdx]?.words || []).map(low))
  const out: string[] = []
  for (const m of plan.modules) {
    if (m.index >= moduleIdx || m.kind !== 'new') continue
    for (const w of m.words) {
      if (out.length >= n) return out
      if (wrongEver.has(low(w)) && !mine.has(low(w))) out.push(w)
    }
  }
  return out
}

/**
 * 这个模块学完以后，教材里哪几课可以放出来。
 * 一课的每个词都满足下面之一才算学完：
 *   这一轮学过 / 以前就学过（有复习记录、或在进度之前）/ 被忽略或已掌握
 * 原来只认「这一轮学过」：一课的词跨两天学，第二天那课永远凑不齐，课文就一直不出来。
 * 而且只放跟这个模块沾边的课，免得把以前漏掉的课一口气全弹出来。
 */
export function lessonsReadyAfter<T extends { id: string; words: string[]; read?: boolean }>(
  lessons: T[],
  moduleWords: string[],
  isDone: (word: string) => boolean
): T[] {
  const mine = new Set(moduleWords.map(low))
  return lessons.filter(l =>
    !l.read && l.words.length > 0 &&
    l.words.some(w => mine.has(low(w))) &&
    l.words.every(w => isDone(w))
  )
}

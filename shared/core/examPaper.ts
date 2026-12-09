/**
 * 雅思阅读这类试题的识别与解析。
 *
 * 从做题网站整页复制下来的试题，结构是：试卷标题 → 答题说明 → 文章标题 → 正文 →
 * 若干「Questions 1–7」题组。按普通文章导入会出三个问题：
 *  - 「1」「2」这种题号行被当成编号标题，整篇切出一串章节目录
 *  - 题目、选项、「收藏本题」这类网页按钮混进正文，一行一句
 *  - 填空题的空位（「types of 8 / used on…」）被拆成两行
 * 这里把正文和题目分开：正文照常走分句、翻译、划线；题目单独存成结构，按试卷的样子渲染。
 */

import { stripSiteNoise, parseAnswerRun, SPEAKER_LINE, splitPaperPreamble } from './sitePaste.ts'
import { normalizeGroup, normalizeGroups } from './examTypes.ts'

export type QuestionKind = 'tfng' | 'ynng' | 'choice' | 'fill' | 'other'

/** 填空笔记里的一行：文字和空位交替 */
export type NoteSeg = { text: string } | { blank: number }

export interface ExamItem {
  no: number
  text: string
  /** 选择题的选项（A 选项文字…） */
  options?: { key: string; text: string }[]
}

export interface ExamGroup {
  /** 听力的 Part 1 / Section 2，放在题组上方 */
  section?: string
  /** Questions 1–7 */
  title: string
  from: number
  to: number
  kind: QuestionKind
  /** 答题说明，原样逐行 */
  instructions: string[]
  /** 判断题的三个选项及含义 */
  judge?: { key: string; desc: string }[]
  items: ExamItem[]
  /** 填空题：笔记标题和逐行内容 */
  notesTitle?: string
  notes?: NoteSeg[][]
  /** 选项列表（匹配题的 A–H、i–x 等），题目里只填字母 */
  choices?: { key: string; text: string }[]
  /** 细分题型（examTypes.classify）：决定渲染成什么样 */
  sub?: import('./examTypes.ts').ExamSub
  /** 没有选项表、只能选字母的配对（段落信息配对的 A–H）：下拉里的字母 */
  letters?: string[]
  /**
   * 选项表（词框、标题表、人名表、多选的选项）没复制下来：网页上是图片或拖拽控件。
   * 照说明里的字母范围给了下拉，界面上提示一下（examTypes.normalizeGroup 设）
   */
  boxMissing?: boolean
  /** 表格填空：笔记按行列排成的表（见 examTable.ts）。没有就按笔记一行一行显示 */
  table?: import('./examTable.ts').ExamTable
}

export type ExamType = 'reading' | 'listening' | 'writing'

/** 解析规则版本。改了解析规则就加一，已导入的试题打开时会按新规则重新解析 */
export const EXAM_PARSER_VERSION = 7
/*
 * 2026-12-02 升到 7：拿《剑桥雅思真题》169 篇整页复制的题目体检（scripts/exam-audit.mts），修了总题组重复、单选被认成填空、
 * 配对题隔一题丢一题、漏掉的题组标题、粘在词上的空位号这些。重新解析会保留答案、解析、出处、译文、配图；
 * 被 Agent / 手动改过题目的（exam.edited）不重新解析。
 */
/*
 * 2026-11-16 没有升到 7：开头公告、段落里的题号这几处修正，对已经导入、又被 Agent / 手动改过的文章
 * 改用 tidyExamOpening 就地修（只动开头几句和段首题号），不整篇重排 —— 整篇重排会丢掉 AI 整理过的题目和解析。
 */

export interface ExamPaper {
  /** 解析时用的规则版本 */
  v?: number
  type?: ExamType
  title: string
  /** Read the text below and answer questions 1-13 */
  intro: string
  passageTitle: string
  /** 文章标题下面那行副标题（导语），没有就不显示 */
  passageSub?: string
  passage: string
  groups: ExamGroup[]
  /** 作文题目（Task 1 / Task 2 的题干） */
  prompt?: string[]
  /** 题目配图（作文的图表、听力的地图等），data URL */
  images?: string[]
  /** 题目译文：英文原文 → 中文 */
  zh?: Record<string, string>
  /** 书后的答案：题号 → 答案 */
  answerKey?: Record<number, string>
  /** 解析：题号 → 这道题为什么选这个（后来找到的，和答案一起显示在题目下面） */
  explain?: Record<number, string>
  /**
   * 出处：题号 → 答案所在的原文句子（存句子原文，不存下标 —— 正文重新分句以后靠文字找回来，见 examExplain.evidenceMap）。
   * 解析模式里原文这几句标 Q1、Q2，点题号两边互相跳。
   */
  evidence?: Record<number, string[]>
  /** 答案是 AI 写的题号（不是书后答案）：界面上标「AI」，可能有错 */
  aiKey?: number[]
  /**
   * 从整本真题拆出来的（examBook）。题目结构来自书的版面和 AI 整理，
   * 不是从 rawEnglish 解析的，规则版本升级时不重新解析。
   */
  src?: 'book'
  /** 题目已经过 AI 整理 */
  tidied?: boolean
  /** 四六级的题（cetPaper.ts）：写作、翻译不出配图框，翻译的输入框叫「我的译文」 */
  cet?: '四' | '六'
  /** 四六级听力原文的版本：2 = 补上了念出来的考试说明、「Questions 1 to 4 are based on…」、「Question 1.」（cetPaper.cetScriptPassage） */
  scriptV?: number
  /** 题目被手动 / Agent 改过（补选项、改空位）：解析规则升级时不重新解析，免得改的东西被冲掉 */
  edited?: boolean
  /**
   * 写作题的范文，可以有多篇。当前看的那一篇在文章的 sentences 里（译文、划线、对轴都在那儿），
   * 切走时把 sentences / marks 存回这里，切回来原样恢复。
   */
  essays?: { label: string; text: string; sentences?: unknown[]; marks?: unknown[] }[]
  /** 当前看的是第几篇范文 */
  essayIndex?: number
  /** 这个模块在书里的原始文字和位置，重新整理时用 */
  part?: { test: number; kind: 'listening' | 'reading' | 'writing' | 'speaking'; no: number; label: string; from?: number; to?: number; text: string }
}

/** 做题网站页面上的按钮、计时、账号，不是题目内容 */
const NOISE = /^(收藏本题|题目纠错|Review|暂停答题|退出练习|交卷|上一题|下一题|提交|标记)$|暂停答题|退出练习|\d{3}\*{3,}\d+/
/** 做题页上的计时、播放进度：「21:44」「01:34 / 06:54」 */
const TIMER_LINE = /^\d{1,2}:\d{2}(:\d{2})?(\s*\/\s*\d{1,2}:\d{2}(:\d{2})?)?$/
/** 连接号：网页上常见的还有减号 −、全角 －、不断行连字符 ‑、数字连接号 ‒ */
const DASH = '[–—\\-~～−－‑‒]'
const GROUP_HEAD = new RegExp(`^Questions?\\s*(\\d{1,2})\\s*(?:${DASH}|to|and|&)\\s*(\\d{1,2})\\s*[.:：]?$`, 'i')
const SINGLE_HEAD = /^Question\s*(\d{1,2})\s*[.:：]?$/i

const WRITING_CUE = /You should spend about \d+ minutes on this task|Write at least \d+ words|WRITING TASK\s*[12]/i
const TRANSCRIPT_HEAD = /^(Transcripts?|Audio ?scripts?|Tape ?scripts?|Recording scripts?|听力原文|录音原文|听力文本|原文)\s*[:：]?\s*$/i
const MODEL_HEAD = /^(Sample (answer|essay|response)|Model (answer|essay)|Band \d(\.\d)? (answer|essay|sample)|(考官|参考|高分)?范文(参考)?|示范答案)\s*[:：]?\s*$/i
const PART_HEAD = /^(PART|SECTION|Part|Section)\s*\d+\s*$/

export function looksLikeExam(raw: string): boolean {
  const text = stripSiteNoise(String(raw || ''))
  if (WRITING_CUE.test(text)) return true
  const lines = splitGluedHeads(text.split('\n').map(l => l.trim()))
  const heads = lines.filter(l => GROUP_HEAD.test(l) || SINGLE_HEAD.test(l)).length
  const cues = /answer questions|reading passage|TRUE\s+if the statement|NOT GIVEN|Choose (ONE|TWO|NO MORE)|Complete the (notes|summary|table|sentences|form|flow)|Label the|Write (ONE|NO MORE)/i.test(text)
  return heads >= 1 && cues
}

/** 正文里不是朗读内容的行（Part 1、题组标题、Example），对轴时跳过 */
export function isUnspokenLine(en: string): boolean {
  const t = en.trim()
  // 说话人对照表（R = Receptionist）也不朗读
  // 四六级听力原文的段落标题（CONVERSATION 1 / PASSAGE 2 / RECORDING 3）不朗读；念出来的 Q1. 题目照常对轴
  if (/^(CONVERSATION|PASSAGE|RECORDING|NEWS REPORT|LECTURE)\s*(\d+|ONE|TWO|THREE)?$/.test(t)) return true
  return /^(PART|SECTION)\s*\d+\b|^Questions?\s+\d|^Example\b|^Answer\s*[:：]|^(This is an answer written by|Here is the examiner|Sample answer$)/i.test(t) || /^[A-Z]{1,3}\d?\s*=\s*[A-Za-z]/.test(t)
}

/**
 * 网页复制时题组标题和说明挤在一行：「Questions 1–10 Complete the table below.」
 * 拆成标题一行、说明一行，后面才认得出题组。
 */
function splitGluedHeads(lines: string[]): string[] {
  const out: string[] = []
  for (let l of lines) {
    /**
     * 「PART 1 Questions 1–10」「SECTION 2 Questions 11-20 Choose…」：Part 标题和题组标题挤在一行。
     * 题组标题只认行首的 Questions，这种行原来整页都认不出题组 ——
     * 题目页因此被当成普通文章导入，跟同名的原文页配不上对，Agent 的 mergeParts / pasteToChapter 也一直失败。
     */
    const pm = /^((?:PART|SECTION|Part|Section)\s*\d+)\s+(?=Questions?\s+\d)(.+)$/.exec(l)
    if (pm) { out.push(pm[1]); l = pm[2] }
    // 题号后面不留空格直接接说明也认：「Questions 14–19Reading Passage 2 has…」
    const m = new RegExp(`^(Questions?\\s*\\d{1,2}\\s*(?:(?:${DASH}|to|and|&)\\s*\\d{1,2})?)\\s*(?=[A-Z])(.+)$`).exec(l)
    if (m && !/^Questions?\s*\d{1,2}\s+(and|to)\b/i.test(m[2])) out.push(m[1], m[2])
    else out.push(l)
  }
  return out
}

const CJK_CHAR = /[\u4e00-\u9fff]/
const hasCjk = (l: string) => CJK_CHAR.test(l)
const isCjkOnly = (l: string) => hasCjk(l) && !/[A-Za-z]{2}/.test(l)

/** 网页答案栏所在的行：「1、fish2、roof…」或逐行「1、fish」 */
const ANSWER_LINE = /^\d{1,2}\s*、\s*\S/

/**
 * 没有「听力原文」标题时，找对话开始的那一行：
 * 从这一行往后数行里，大半是「WOMAN: …」「MAN: …」这种说话人行。
 */
function findDialogueStart(lines: string[], from: number, to: number): number {
  for (let i = from; i < to; i++) {
    if (!SPEAKER_LINE.test(lines[i]) || /^Questions?\b/i.test(lines[i])) continue
    const win = lines.slice(i, i + 10).filter(l => !isCjkOnly(l))
    const spk = win.filter(l => SPEAKER_LINE.test(l))
    /*
     * 说话人得重复出现：对话是 Sally / John / Sally…。
     * 笔记填空的「Area: 1 hectares」「Habitats: …」「Science: …」也是「词: 内容」，但每行一个不同的标签 ——
     * 原来被当成了听力原文，题目只剩开头两行，剩下的笔记变成正文 16 句（2026-11-21 剑雅19 Test 1 Section 1）。
     */
    const who = new Set(spk.map(l => l.split(/[:：]/)[0].trim().toLowerCase()))
    if (spk.length >= 3 && spk.length / win.length >= 0.5 && who.size <= 4 && who.size < spk.length) return i
  }
  return -1
}

/** 填空里空位题号单独一行时，前一行以这些词结尾就接上去（keen on 1、The 2、costs £9） */
const BLANK_LEAD = /(\b(on|of|the|a|an|to|for|in|at|by|with|per|and|or|about|from|is|are|was|were|uses?|costs?|has|have|need|needs|called|named|near|into|than|be)|[£$€])\s*$/i

const JUDGE_WORDS = /^(TRUE|FALSE|NOT GIVEN|YES|NO)$/
const JUDGE_DEF = /^(TRUE|FALSE|NOT GIVEN|YES|NO)\s{2,}(.+)$|^(TRUE|FALSE|NOT GIVEN|YES|NO)\s+(if .+)$/i
const INSTRUCTION = /^(Do the following|In boxes|Write|Choose(?=\s+(?:the|ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NO|from|answers?|your|\w+\s+(?:letters|answers))\b|\s*$)|Complete|Answer|Look at|Match|Label|Classify|Which|Reading Passage has|The (text|passage|reading passage) has|NB\b|You may use)/i
const OPTION = /^([A-L]|i{1,3}|iv|vi{0,3}|ix|xi{0,2})[\s.、)）]+(.+)$/
/** 说明行（含被切断后的前半截，如单独的「Write」「Choose」） */
const INSTRUCTION_ANY = /^(Do the following|In boxes|Write|Choose(?=\s+(?:the|ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NO|from|answers?|your|\w+\s+(?:letters|answers))\b|\s*$)|Complete|Answer|Look at|Match|Label|Classify|Which|Reading Passage has|The (text|passage|reading passage) has|NB\b|You may use|Using NO MORE|Questions? \d)/i

/** 行尾是否已经收句（句号、问号、冒号、右引号/括号收尾） */
const CLOSED = /[.!?:;…。！？：；]["'’”)\]]*$/
const words = (l: string) => l.split(/\s+/).filter(Boolean).length
/** 这一行像不像上一行说明的后半截：小写开头、全大写强调词（NO MORE THAN TWO WORDS）、或者上一行只有一两个词 */
const looksLikeTail = (prev: string, l: string) =>
  /^[a-z(]/.test(l) || (/^[A-Z0-9 /,'’-]+$/.test(l) && /[A-Z]{2}/.test(l)) || words(prev) <= 3

/**
 * 正文断行接回。
 *
 * 从做题网站复制下来的文字，加粗词、链接词、换页处常常各占一行：
 * 「…particular with our」「racket」「specifications,’ they say.」
 * 原来每一行直接当成一段，于是正文里出现一个词一段、一个词一句。
 * 规则：上一行没收句，并且这一行以小写/标点开头、或上一行本身是长句的一截，就接上去。
 * 段落字母（IELTS 的 A、B、C 段标）和小标题（短、下一行大写开头）保持独立。
 */
export function reflowPassage(lines: string[]): string[] {
  const out: string[] = []
  for (const raw of lines) {
    const l = raw.trim()
    if (!l) continue
    const prev = out[out.length - 1]
    const isLabel = /^[A-Z]$/.test(l) || (prev != null && /^[A-Z]$/.test(prev))
    const cont = prev != null && !isLabel && !PART_HEAD.test(l) && !CLOSED.test(prev) &&
      hasCjk(prev) === hasCjk(l) && !SPEAKER_LINE.test(l) &&
      (/^[a-z0-9(,.;:)’'"”\-–—%]/.test(l) || words(prev) > 10)
    if (cont) out[out.length - 1] = `${prev} ${l}`.replace(/\s+([,.;:!?)’”])/g, '$1')
    else out.push(l)
  }
  return out
}

/** 选项键（A–L、罗马数字 i–xii） */
const KEY_ONLY = /^([A-L]|i{1,3}|iv|vi{0,3}|ix|xi{0,2})[.、)）]?$/
/**
 * 题号行。PDF / 网页常把题号和题干粘在一起：「27What point does the writer make…」——
 * 原来只认「27 What」「27. What」，粘住的整行被当成答题说明，四道题的选项全挤进一张选项表、变成「多选」。
 * 现在题号后面直接跟大写字母、引号、括号也算题号行。题干在 m[2] 或 m[3]
 */
const ITEM_NO = /^(\d{1,2})(?:[\s.、)）]+(.*)|(?=[A-Z“"‘(])(.+))?$/
const itemText = (m: RegExpExecArray) => (m[2] ?? m[3] ?? '').trim()

/**
 * 题组内部的断行接回，先于逐行解析执行。
 *  - 单独一行的选项字母「A」+ 下一行文字 → 「A 文字」
 *  - 单独一行的「TRUE」+ 下一行「if the statement…」 → 判断说明
 *  - 纯标点碎片并回上一行
 *  - 说明文字被加粗词切断（Write / NO MORE THAN TWO WORDS / from the passage…）→ 接回一行
 */
function normalizeGroupLines(body: string[], from: number, to: number): string[] {
  const out: string[] = []
  const isItem = (l: string) => { const m = ITEM_NO.exec(l); return !!m && +m[1] >= from && +m[1] <= to }
  const endsNo = (l: string) => { const m = /\s(\d{1,2})$/.exec(l); return !!m && +m[1] >= from && +m[1] <= to }
  for (let i = 0; i < body.length; i++) {
    const l = body[i].trim()
    if (!l) continue
    const next = (body[i + 1] || '').trim()
    if (KEY_ONLY.test(l) && next && !KEY_ONLY.test(next) && !isItem(next) && !JUDGE_WORDS.test(next)) {
      out.push(`${l.replace(/[.、)）]$/, '')} ${next}`); i++; continue
    }
    if (JUDGE_WORDS.test(l) && /^if\b/i.test(next)) { out.push(`${l}  ${next}`); i++; continue }
    const prev = out[out.length - 1]
    if (prev != null && !/[A-Za-z0-9]/.test(l)) { out[out.length - 1] = prev + l; continue }
    // 说明被切断：上一行是说明且没收句，这一行不是题号、选项、判断词
    if (prev != null && INSTRUCTION_ANY.test(prev) && !CLOSED.test(prev) && looksLikeTail(prev, l) && !isItem(l) && !endsNo(l) &&
        !OPTION.test(l) && !JUDGE_WORDS.test(l) && !JUDGE_DEF.test(l) && !/^[·•\-–*●▪]/.test(l)) {
      out[out.length - 1] = `${prev} ${l}`; continue
    }
    out.push(l)
  }
  return out
}

/**
 * 把一行里的空位题号切开：「types of 8」→ 文字 + 空位 8。
 * 只认本题组范围内、单独成词的数字，文章里的年份、百分比不会被当成空位。
 */
function splitBlanks(line: string, from: number, to: number, known?: Set<number>): NoteSeg[] {
  // [n]：Agent、用户自己整理的题目写法，和 {{n}} 一样是确定的空位
  line = line.replace(/\[(\d{1,2})\]/g, (m0, d) => (+d >= from && +d <= to ? `{{${d}}}` : m0))
  // {{n}}：确定是空位（输入框复制出来的题号），不再按钟点、百分数排除
  if (/\{\{\d{1,2}\}\}/.test(line)) {
    const here = new Set([...line.matchAll(/\{\{(\d{1,2})\}\}/g)].map(m => Number(m[1])))
    const out: NoteSeg[] = []
    line.split(/\{\{(\d{1,2})\}\}/).forEach((part, k) => {
      if (k % 2) { const n = Number(part); if (n >= from && n <= to) out.push({ blank: n }); else out.push({ text: part }) }
      else {
        // 网页在输入框前面另印了一遍题号（「per night: 2 £ ▢」）：同一行里同号的裸数字去掉
        const t = part.replace(/(^|\s)(\d{1,2})(?=\s)/g, (m0, sp, d) => (here.has(Number(d)) ? sp : m0))
        if (t) out.push(...splitBlanksPlain(t, from, to, known))
      }
    })
    return out
  }
  return splitBlanksPlain(line, from, to, known)
}
/** known：这一组里已经用 {{n}} 标出的空位号。标出来了的就不会再在别处出现（「within 7 days」的 7 不是第 7 题） */
function splitBlanksPlain(line: string, from: number, to: number, known?: Set<number>): NoteSeg[] {
  const out: NoteSeg[] = []
  let last = 0
  // 「costs £9 per person」：空位紧跟在货币符号后面；「from 10 a.m. to 3 p.m.」里的钟点不是空位
  const re = /(^|\s|[£$€:：‘“"(])(\d{1,2})(?=\s|$|[.,;:?!’”"])(?!\s*(?:a\.?m\b|p\.?m\b|a\.m\.|p\.m\.|o'clock|%|percent))/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(line))) {
    const n = Number(m[2])
    if (n < from || n > to || known?.has(n)) continue
    // 「Stage 1:」「Part 2:」「Day 3:」是笔记里的小标题编号，不是空位
    const before = line.slice(0, m.index + m[1].length)
    const after = line.slice(m.index + m[0].length)
    if (/\b(Stage|Step|Phase|Part|Section|Level|Day|Week|Year|Group|Type|Option|Unit|Chapter|Period|Session|Round|Lesson|Module|Point)\s*$/i.test(before) && /^\s*[:：.)）-]/.test(after)) continue
    const at = m.index + m[1].length
    if (at > last) out.push({ text: line.slice(last, at) })
    out.push({ blank: n })
    last = at + m[2].length
  }
  if (last < line.length) out.push({ text: line.slice(last) })
  return out
}

function parseGroup(title: string, from: number, to: number, body: string[], keepLines = false): ExamGroup {
  const g: ExamGroup = { title, from, to, kind: 'other', instructions: [], items: [] }
  body = normalizeGroupLines(body, from, to).filter(l => !(PAIR_LINE.test(l) && +PAIR_LINE.exec(l)![1] >= from && +PAIR_LINE.exec(l)![2] <= to))
  const text = body.join('\n')
  /*
   * 填空 / 选择只看说明（第一道题之前的几行），不看整组：
   * 选项里的「keep them in the fridge for no more than two days」原来让整组单选被认成填空，
   * 选项全被并进题干（2026-12 剑雅18 Test 3 Section 2 第 15–20 题）。
   */
  const firstItem = body.findIndex(l => { const m = ITEM_NO.exec(l); return !!m && +m[1] >= from && +m[1] <= to })
  const instrText = (firstItem >= 0 ? body.slice(0, firstItem) : body).join('\n')
  if (/NOT GIVEN/.test(text) && /\bTRUE\b/.test(text)) g.kind = 'tfng'
  else if (/NOT GIVEN/.test(text) && /\bYES\b/.test(text)) g.kind = 'ynng'
  else if (/Choose the correct letter,?\s*[A-L],\s*[A-L]|Choose (TWO|THREE) letters|Circle the (appropriate|correct) letter/i.test(instrText)) g.kind = 'choice'
  else if (/Complete the|ONE WORD|NO MORE THAN|WORDS? (AND\/OR|ONLY)/i.test(instrText)) g.kind = 'fill'
  else if (/Choose the correct letter/i.test(instrText)) g.kind = 'choice'

  let i = 0
  // 说明部分：直到第一道题
  const isItemStart = (l: string) => {
    const m = ITEM_NO.exec(l)
    return !!m && Number(m[1]) >= from && Number(m[1]) <= to
  }
  for (; i < body.length; i++) {
    const l = body[i]
    if (isItemStart(l)) break
    const lastInstr = g.instructions[g.instructions.length - 1]
    // 说明的后半截（normalize 没接上的，比如夹了一行大写强调）：接回上一条说明
    // 配对题「Sid 23」「Jack 24」这种题干 + 题号的行不接（原来短行都被当成说明的后半截，两题并成一行，隔一题丢一题）
    const trailNo = (t: string) => { const m = /\s(\d{1,2})$/.exec(t); return !!m && +m[1] >= from && +m[1] <= to }
    if (lastInstr && !CLOSED.test(lastInstr) && looksLikeTail(lastInstr, l) && !OPTION.test(l) && !JUDGE_DEF.test(l) && words(l) <= 12 && !trailNo(l) && !trailNo(lastInstr)) {
      g.instructions[g.instructions.length - 1] = `${lastInstr} ${l}`
      continue
    }
    if (g.kind === 'fill' && !INSTRUCTION.test(l) && !JUDGE_DEF.test(l)) break
    const jd = JUDGE_DEF.exec(l)
    if (jd && (g.kind === 'tfng' || g.kind === 'ynng')) {
      ;(g.judge ||= []).push({ key: (jd[1] || jd[3]).toUpperCase(), desc: (jd[2] || jd[4]).trim() })
      continue
    }
    // 「A species brought back from extinction … 25」：A 开头的题干（行尾是题号），不是选项
    if (g.kind !== 'fill' && OPTION.test(l) && !INSTRUCTION.test(l) && !trailNo(l)) {
      const m = OPTION.exec(l)!
      ;(g.choices ||= []).push({ key: m[1], text: m[2].trim() })
      continue
    }
    // 选项表里某个选项跨了行
    if (g.choices?.length && !INSTRUCTION.test(l) && /^[a-z(]/.test(l)) {
      const c = g.choices[g.choices.length - 1]
      c.text = `${c.text} ${l}`
      continue
    }
    g.instructions.push(l)
  }

  // 句子填空：每道题有自己的题号行，题干里用「……」「____」标空位 —— 按逐题处理，不当笔记
  const firstRest = body[i] || ''
  const itemised = /^\d{1,2}$/.test(firstRest) && Number(firstRest) >= from && Number(firstRest) <= to
  /*
   * 空位题号印成了 1、2、3…（应该是 17、18、19…）：一个本组题号都找不到、单独成行的数字正好是 1…n，
   * 按顺序换成本组题号（2026-12 剑雅16 Test 2 Passage 2 的 17–20、剑雅17 Test 3 Passage 3 的 36–40）
   */
  if (g.kind === 'fill' && !itemised && from > 1) {
    const rest = body.slice(i)
    const lone = rest.filter(l => /^\d{1,2}$/.test(l)).map(Number)
    const inRange = rest.some(l => [...l.matchAll(/(?:^|\s)(\d{1,2})(?=\s|$|[.,;])/g)].some(m => +m[1] >= from && +m[1] <= to))
    if (!inRange && lone.length === to - from + 1 && lone.every((x, k) => x === k + 1)) body = [...body.slice(0, i), ...rest.map(l => (/^\d{1,2}$/.test(l) ? String(+l + from - 1) : l))]
  }
  if (g.kind === 'fill' && !itemised) {
    // 空位题号常被网页排版甩到行尾，下一行才是后半句：先把续行接回去
    const merged: string[] = []
    /*
     * 输入框紧贴着前一个词，复制出来题号和词粘在一起：「Place: the3」「Time: Thursday morning at5」「growth of‘38」。
     * 行尾、在本组范围内、前面是至少两个小写字母或标点的，拆开当空位（CO2、A4 这种大写的不动）。
     */
    const unglue = (l: string) => l.replace(/([a-z]{2}|\ba|[,’'”‘“])(\d{1,2})$/, (m0, a, d) => (+d >= from && +d <= to ? `${a} ${d}` : m0))
    for (const l0 of body.slice(i)) {
      const l = unglue(l0)
      const prev = merged[merged.length - 1]
      const endsBlank = prev != null && (/\{\{\d{1,2}\}\}$/.test(prev) || /(\s|^|[£$€·•\-–*●▪])\d{1,2}$/.test(prev) && (() => {
        const n = Number(/(\d{1,2})$/.exec(prev)![1]); return n >= from && n <= to
      })())
      const isNew = /^[·•\-–*●▪]/.test(l)
      // 表格里空位题号单独一行：前一行是「keen on」「The」这种没说完的，接上去；否则题号起新行
      const lone = /^\d{1,2}$/.test(l) && Number(l) >= from && Number(l) <= to
      /*
       * 网页里的空位是输入框，复制出来题号单独成一行、或者甩在行尾，下一行才是后半句。
       * 接回去时把题号写成 {{n}}：它一定是空位。原来接成「before 8 p.m.」「save up to 9 %」，
       * 到 splitBlanks 里被当成钟点、百分数，空位就没了（2026-11-21 剑雅20 Test 4 第 8、9 题）。
       */
      const asBlank = (t: string) => t.replace(/(\d{1,2})$/, '{{$1}}')
      if (lone && !keepLines) {
        if (prev != null && BLANK_LEAD.test(prev)) merged[merged.length - 1] = /[£$€]$/.test(prev) ? `${prev}{{${l}}}` : `${prev} {{${l}}}`
        else merged.push(`{{${l}}}`)
        continue
      }
      // 书的版面一行就是一行（表单的「Name: … 6」下一行是「Address:」），不接
      // 只有一个空位的行（「·1」「8」）一定没说完：下一行不管大小写都接上（「▢ Hotel on George Street」「▢ Rentals」）
      const loneBlank = prev != null && (/^[·•\-–*●▪]?\s*\{\{\d{1,2}\}\}$/.test(prev) || endsBlank && /^[·•\-–*●▪]?\s*\d{1,2}$/.test(prev))
      if (prev != null && !keepLines && (loneBlank || endsBlank && !/^[A-Z]/.test(l)) && !isNew) merged[merged.length - 1] = `${asBlank(prev)} ${l}`
      else if (prev != null && !keepLines && !isNew && /^[a-z(,.;]/.test(l)) merged[merged.length - 1] = `${prev} ${l}`
      else {
        // 行尾的题号没接下一行（「Must have own 7」下一行是「Minimum…」）：它也是空位，标出来
        if (endsBlank && !keepLines) merged[merged.length - 1] = asBlank(prev!)
        merged.push(l)
      }
    }
    {
      const last = merged[merged.length - 1]
      if (!keepLines && last != null && /(\s|^|[£$€·•\-–*●▪])(\d{1,2})$/.test(last) && +/(\d{1,2})$/.exec(last)![1] >= from && +/(\d{1,2})$/.exec(last)![1] <= to) merged[merged.length - 1] = last.replace(/(\d{1,2})$/, '{{$1}}')
    }
    let lines = merged.map(l => l.replace(/^[·•\-–*●▪]\s*/, ''))
    // 摘要填空后面常跟一个选词框（A cost / B speed …），拿出来当选项
    const box = lines.filter(l => /^[A-L]\s+\S/.test(l) && !splitBlanks(l, from, to).some(x => 'blank' in x))
    if (box.length >= 3) {
      g.choices = box.map(l => { const m = /^([A-L])\s+(.+)$/.exec(l)!; return { key: m[1], text: m[2].trim() } })
      lines = lines.filter(l => !box.includes(l))
    }
    const firstBlank = lines.findIndex(l => splitBlanks(l, from, to).some(s => 'blank' in s))
    // 第一行当笔记标题；空位之前的其余行（Example、Location: … 这类）照常作为笔记行
    if (firstBlank > 0) g.notesTitle = lines[0]
    const known = new Set(lines.flatMap(l => [...l.matchAll(/\{\{(\d{1,2})\}\}/g)].map(m => Number(m[1]))))
    g.notes = lines.slice(firstBlank > 0 ? 1 : 0).map(l => splitBlanks(l, from, to, known))
    return g
  }

  // 逐题：题号行 + 题干（可能跨行），选择题再跟选项
  let cur: ExamItem | null = null
  for (; i < body.length; i++) {
    const l = body[i]
    const m = ITEM_NO.exec(l)
    if (m && Number(m[1]) >= from && Number(m[1]) <= to) {
      // 网页在题干末尾又印了一遍题号（输入框的位置）：「…restrict the abilities of robots.27」
      cur = { no: Number(m[1]), text: itemText(m).replace(new RegExp(`(\\D)${m[1]}$`), '$1').trim() }
      g.items.push(cur)
      continue
    }
    if (!cur) continue
    // 判断题每道题下面网页会重复印一遍 TRUE / FALSE / NOT GIVEN，丢掉
    if (JUDGE_WORDS.test(l)) continue
    const opt = OPTION.exec(l)
    if (opt && cur.text && (g.kind === 'choice' || /^[A-G]$/.test(opt[1]) && !g.choices?.length && g.kind === 'other')) {
      ;(cur.options ||= []).push({ key: opt[1], text: opt[2].trim() })
      continue
    }
    // 选项之后的续行属于最后一个选项，不属于题干
    if (cur.options?.length) {
      const o = cur.options[cur.options.length - 1]
      o.text = `${o.text} ${l}`
      continue
    }
    cur.text = cur.text ? `${cur.text} ${l}` : l
  }
  // 新东方把「In boxes … write」换成了一行「Choose」，后面紧跟 TRUE / FALSE 说明：单独一个词的说明没意义
  if (g.judge?.length) g.instructions = g.instructions.filter(l => !/^(Choose|Write)$/i.test(l.trim()))
  return g
}

/**
 * @param opts.keepLines 填空笔记保持原有的行，不做「空位在行尾就接下一行」的断行接回（来源是书的版面时用）
 */
export function parseExamPaper(raw: string, fallbackTitle = '', opts: { keepLines?: boolean } = {}): ExamPaper | null {
  let lines = splitGluedHeads(splitPaperPreamble(stripSiteNoise(String(raw || '')).split('\n')
    .map(l => l.replace(/\u00a0/g, ' ').replace(/\t+/g, ' ').trim())
    .filter(l => l && !NOISE.test(l) && !TIMER_LINE.test(l))))
  // 网页答案栏：拿出来当答案，不然「1、fish」会被当成第 1 题
  let answerKey: Record<number, string> | undefined
  {
    const ans = lines.filter(l => ANSWER_LINE.test(l))
    const key = ans.length ? parseAnswerRun(ans.join(' ')) : null
    if (key) { answerKey = key; lines = lines.filter(l => !ANSWER_LINE.test(l)) }
  }
  const isHead = (l: string) => GROUP_HEAD.test(l) || SINGLE_HEAD.test(l)
  let firstQ = lines.findIndex(isHead)

  /* 作文：题干 + 配图 + 范文。没有题组。 */
  if (firstQ < 0 || (WRITING_CUE.test(raw) && firstQ < 0)) {
    if (!WRITING_CUE.test(raw)) return null
    const title = lines.find(l => /(Task\s*[12]|Test|剑雅|剑桥|Cambridge|真题|作文|写作)/i.test(l) && l.length < 60) || fallbackTitle
    const modelAt = lines.findIndex(l => MODEL_HEAD.test(l))
    const lastPrompt = lines.findIndex(l => /Write at least \d+ words/i.test(l))
    const promptEnd = modelAt >= 0 ? (lastPrompt >= 0 && lastPrompt < modelAt ? lastPrompt + 1 : modelAt) : lastPrompt + 1
    const prompt = lines.slice(0, Math.max(0, promptEnd)).filter(l => l !== title)
    const essayFrom = modelAt >= 0 ? modelAt + 1 : promptEnd
    return {
      v: EXAM_PARSER_VERSION, type: 'writing', title, intro: '', passageTitle: modelAt >= 0 ? lines[modelAt] : '',
      passage: lines.slice(essayFrom).join('\n\n'), groups: [], prompt
    }
  }

  let transcriptAt = lines.findIndex(l => TRANSCRIPT_HEAD.test(l))
  // 没有标题、直接贴在题目后面（或前面）的对话：从对话第一行算起，插一个虚拟标题行
  let dialogueAt = -1
  if (transcriptAt < 0) {
    dialogueAt = findDialogueStart(lines, 0, lines.length)
    if (dialogueAt >= 0 && dialogueAt !== firstQ) {
      lines = [...lines.slice(0, dialogueAt), '听力原文', ...lines.slice(dialogueAt)]
      transcriptAt = dialogueAt
    }
  }
  const firstQ2 = lines.findIndex(isHead)
  // 听力：有原文、Part 标题，或开头几行写明是听力（正文里出现 listening 这个词不算）
  // 标题也算：「…-Section 2」「听力 Part 3」是听力，「Passage」是阅读
  const titleHint = /Passage\s*\d|阅读|Reading/i.test(fallbackTitle) ? 'reading'
    : /Section\s*\d|听力|Listening|Part\s*[1-4]\b/i.test(fallbackTitle) && !/口语|Speaking/i.test(fallbackTitle) ? 'listening' : ''
  let listening = titleHint !== 'reading' && (transcriptAt >= 0 || lines.some(l => PART_HEAD.test(l)) ||
    lines.slice(0, 4).some(l => /\bListen(ing)?\b|听力|听录音/i.test(l)) || titleHint === 'listening' ||
    // 听力题号常是 11–20、21–30、31–40，而且 Section 2 往后都没有文章
    (firstQ2 >= 0 && firstQ2 <= 3 && !lines.slice(0, firstQ2).some(l => words(l) > 25)))
  // 独白原文直接贴在题目后面、也没有标题：最后一个题组后面连续四行以上的整句
  if (listening && transcriptAt < 0) {
    const lastHead = lines.reduce((k, l, i) => (isHead(l) ? i : k), -1)
    const prose = (l: string) => words(l) >= 8 && /[.?!’”"]$/.test(l) && !/^\d{1,2}\b/.test(l) && !OPTION.test(l) && !INSTRUCTION.test(l)
    for (let i = Math.max(0, lastHead + 1); i + 3 < lines.length; i++) {
      const run = lines.slice(i, i + 6).filter(l => !isCjkOnly(l))
      if (run.length >= 4 && run.slice(0, 4).every(prose)) {
        lines = [...lines.slice(0, i), '听力原文', ...lines.slice(i)]
        transcriptAt = i
        break
      }
    }
  }
  // 题目区域里的纯中文行（网页上的中文提示、按钮）不是题目
  const inTranscript = (i: number) => transcriptAt >= 0 && (transcriptAt > firstQ2 ? i > transcriptAt : i > transcriptAt && i < firstQ2)
  lines = lines.filter((l, i) => inTranscript(i) || i === transcriptAt || !isCjkOnly(l))
  transcriptAt = lines.findIndex(l => TRANSCRIPT_HEAD.test(l))
  lines = addMissingHeads(lines, transcriptAt, introRange(lines.slice(0, 8).find(l => /answer questions/i.test(l)) || ''))
  transcriptAt = lines.findIndex(l => TRANSCRIPT_HEAD.test(l))

  firstQ = lines.findIndex(isHead)
  if (firstQ < 0) return null
  // 头部：试卷标题、答题说明、文章标题
  let k = 0
  let title = ''
  let intro = ''
  const head: string[] = []
  const headEnd = transcriptAt >= 0 && transcriptAt < firstQ ? transcriptAt : firstQ
  while (k < headEnd && head.length < 4) {
    const l = lines[k]
    if (PART_HEAD.test(l)) break
    // 头部的纯中文行（网页公告、栏目名）不是标题：跳过，不能让它挡住后面的试卷名和文章标题
    if (isCjkOnly(l)) { k++; continue }
    // 段落字母、段首题号：正文开始了
    if (/^[A-H]\.?$|^\d{1,2}$/.test(l)) break
    if (/answer questions|Reading Passage \d/i.test(l) && l.length < 120) { intro = l; k++; continue }
    if (!title && /(Test|Passage|剑雅|剑桥|Cambridge|真题|阅读|听力|Listening)/i.test(l) && l.length < 60 && !/[.!?]$/.test(l)) { title = l; k++; continue }
    // 文章标题：短、不以句号结尾
    // 问句当标题也算（「Can the planet’s coral reefs be saved?」），只限紧跟说明后的第一行
    if (!listening && l.length < 90 && (!/[.!?]$/.test(l) || (!head.length && intro && /\?$/.test(l))) && l.split(' ').length <= 12) { head.push(l); k++; continue }
    break
  }
  // 第一行是文章标题，后面几行是副标题（导语）
  const passageTitle = head[0] || ''
  const passageSub = head.slice(1).join(' ')

  /** 段落字母后面跟着的题号（标题配对题的空位印在段首：「A 14 Conservationists…」）：拿出来，记成哪一段是哪一题 */
  const paraNos: { letter: string; no: number }[] = []
  const qRange = introRange(intro) || headsRange(lines.filter(isHead))
  // 正文：阅读是题组前面那段；听力是「听力原文」标题后面那段（在题目前后都认）
  let passageLines: string[]
  let qEnd = lines.length
  if (transcriptAt >= 0) {
    if (transcriptAt > firstQ) {
      passageLines = lines.slice(transcriptAt + 1)
      qEnd = transcriptAt
    } else {
      passageLines = lines.slice(transcriptAt + 1, firstQ)
    }
  } else {
    passageLines = listening ? [] : lines.slice(k, firstQ)
  }
  // 「You should spend about 20 minutes on Questions 14–26, which are based on Reading Passage 2…」是试卷说明，不是正文
  passageLines = passageLines.filter(l => !/^You should spend about \d+ minutes on Questions/i.test(l))
  const passage = stripParagraphNumbers(reflowPassage(passageLines), introRange(intro), paraNos)
    .filter(l => !PART_HEAD.test(l) || listening)
    // 「a . . . thorough」这种省略号拆开会被分句器当成句号
    .map(l => l.replace(/\.\s\.\s\./g, '…'))
    .join('\n\n')

  const groups: ExamGroup[] = []
  let start = firstQ
  let section = ''
  // 题组前面紧挨着的 Part 标题
  for (let j = firstQ - 1; j >= 0 && j >= firstQ - 3; j--) if (PART_HEAD.test(lines[j])) { section = lines[j]; break }
  while (start < qEnd) {
    let end = start + 1
    while (end < qEnd && !isHead(lines[end]) && !PART_HEAD.test(lines[end])) end++
    const h = GROUP_HEAD.exec(lines[start]) || SINGLE_HEAD.exec(lines[start])
    /*
     * 「PART 2 Questions 11–20」下面紧跟「Questions 11–14」：前一个是整个 Part 的总标题，不是题组。
     * 原来被当成一个空题组，11–20 题号重复、多出一组没有作答位置的「其他」题（2026-12 剑雅16、17 的 Section 2/3）。
     */
    const nh = end < qEnd ? GROUP_HEAD.exec(lines[end]) || SINGLE_HEAD.exec(lines[end]) : null
    if (h && end === start + 1 && nh && +nh[1] >= +h[1] && +(nh[2] || nh[1]) <= +(h[2] || h[1])) { start = end; continue }
    if (h) {
      const g = parseGroup(lines[start], Number(h[1]), Number(h[2] || h[1]), lines.slice(start + 1, end), !!opts.keepLines)
      if (section) { g.section = section; section = '' }
      groups.push(g)
    } else if (PART_HEAD.test(lines[start])) {
      section = lines[start]
    }
    start = end
  }

  /*
   * 「Questions 21–30」下面先是 21–24 的单选（说明写「for Questions 21–24」），后面才有「Questions 25–30」：
   * 前一组收窄到下一组开始之前，不然 25–30 两组都有（2026-12 剑雅16 Test 2 Section 3）。
   */
  for (let gi = 0; gi < groups.length; gi++) {
    const g = groups[gi]
    const n = groups.slice(gi + 1).find(x => x.from > g.from && x.from <= g.to)
    if (n && !g.items.some(it => it.no >= n.from) && !(g.notes || []).flat().some(x => 'blank' in x && x.blank >= n.from)) {
      g.to = n.from - 1
      g.title = g.from === g.to ? `Question ${g.from}` : `Questions ${g.from}–${g.to}`
    }
  }

  return {
    v: EXAM_PARSER_VERSION,
    type: listening ? 'listening' : 'reading',
    title: title || fallbackTitle, intro, passageTitle, ...(passageSub ? { passageSub } : {}), passage,
    groups: attachParagraphNos(normalizeGroups(groups), paraNos),
    ...(answerKey ? { answerKey } : {})
  }
}

/** 题组说明的第一句：一组题从这里开始 */
const GROUP_START = /^(Complete the (summary|notes|table|sentences?|flow-?chart|diagram|form)|Complete each sentence|Look at the following|Reading Passage \d has|Do the following statements|Choose the correct (letter|heading)|Choose (TWO|THREE|FOUR|FIVE) (letters|answers)|Match each|Label the|Answer the questions|Which (paragraph|section) contains|Classify the following)/i
/** 说明里写的题号范围：「in boxes 27–32」「(Questions 27–33)」「next to Questions 11–16」 */
const RANGE_IN_TEXT = new RegExp(`(?:boxes|Questions?)\\s*(\\d{1,2})\\s*(?:${DASH}|to)\\s*(\\d{1,2})`, 'i')
/** 多选题网页上印的题号「17 - 18」 */
const PAIR_LINE = /^(\d{1,2})\s*[-–]\s*(\d{1,2})$/

/**
 * 补上漏掉的题组标题。
 *
 * 新东方的页面上「Questions 27–32」常常是一张图或者跟着「点击查看答案」一起没复制下来，
 * 只剩下面的说明：「Complete the summary using the list of phrases, A–K, below.」「Reading Passage 2 has six sections…」。
 * 没有标题的那组题原来整组丢掉 —— 阅读里还会被当成正文的最后几段（2026-12 剑雅19 Test 2 Passage 3 的 27–32、
 * 剑雅20 Test 3 Passage 2 的 14–19、Passage 3 的 27–36，剑雅19 Test 3 Section 2 的 17–20）。
 *
 * 一组说明的第一句前面不是题组标题，就补一个。范围依次从：说明里写的「boxes 27–32」，
 * 前一行的「17 - 18」，后面题目的题号，最后是夹在前后两组之间（或试卷说明的范围）的空档。
 */
export function addMissingHeads(lines: string[], transcriptAt: number, intro: [number, number] | null): string[] {
  const isHead = (l: string) => GROUP_HEAD.test(l) || SINGLE_HEAD.test(l)
  const firstHead = lines.findIndex(isHead)
  // 听力原文在题目后面：原文里不找；在前面：从题目开始找
  const lo = transcriptAt >= 0 && transcriptAt < firstHead ? firstHead : 0
  let hi = transcriptAt >= 0 && transcriptAt > Math.max(firstHead, 0) ? transcriptAt : lines.length
  const rangeOf = (l: string): [number, number] | null => {
    const m = GROUP_HEAD.exec(l) || SINGLE_HEAD.exec(l)
    return m ? [+m[1], +(m[2] || m[1])] : null
  }
  // 紧挨着题组标题的「21 - 22」是重复印的题号，去掉（不挨着标题的留着，下面靠它补标题）
  const isPairNear = (i: number) => PAIR_LINE.test(lines[i]) && (isHead(lines[i - 1] || '') || isHead(lines[i + 1] || ''))
  const out = lines.filter((_, i) => !(i >= lo && i < hi && isPairNear(i)))
  hi -= lines.length - out.length
  for (let i = hi - 1; i >= lo; i--) {
    if (!GROUP_START.test(out[i])) continue
    // 说明往上找：前面两行之内是标题（或另一句说明）就不是新的一组
    let p = i - 1
    let pair: [number, number] | null = null
    if (p >= 0 && PAIR_LINE.test(out[p])) { const m = PAIR_LINE.exec(out[p])!; pair = [+m[1], +m[2]]; p-- }
    // 前面是整个 Part 的总标题（Questions 21–30）、这里是其中两题的「21 - 22」：照样补
    const ph = p >= 0 ? rangeOf(out[p]) : null
    const wrapper = !!(ph && pair && ph[0] <= pair[0] && ph[1] >= pair[1] && ph[1] - ph[0] > pair[1] - pair[0])
    // 上一行是「Which TWO … ?」这种题干，不算说明（2026-12 剑雅20 Test 3 Passage 2：多选的选项没复制下来，紧跟着就是下一组的说明）
    const instrPrev = p >= 0 && INSTRUCTION_ANY.test(out[p]) && !/^Which\b.*\?$/.test(out[p])
    if (!wrapper && p >= 0 && (isHead(out[p]) || instrPrev || (!pair && i >= 2 && isHead(out[p - 1]) && words(out[p]) <= 25))) continue
    // 这组到哪儿为止：下一个标题、下一组说明
    let next = i + 1
    while (next < hi && !isHead(out[next]) && !(GROUP_START.test(out[next]) && !INSTRUCTION_ANY.test(out[next - 1]) && !isHead(out[next - 1]))) next++
    let range: [number, number] | null = pair
    // 说明里写的范围，只在这一组里找（原来往下数五行，数到了下一组的「Questions 37–40」）
    if (!range) for (let k = i; k < Math.min(i + 5, next); k++) {
      const m = RANGE_IN_TEXT.exec(out[k])
      if (m && +m[1] <= +m[2]) { range = [+m[1], +m[2]]; break }
    }
    if (!range) {
      const nos = out.slice(i + 1, next).map(l => /^(\d{1,2})(?=[.\s]|$)/.exec(l)?.[1]).filter(Boolean).map(Number)
      if (nos.length >= 2) range = [Math.min(...nos), Math.max(...nos)]
    }
    // 夹在前后两组之间的空档
    if (!range) {
      let before = intro ? intro[0] - 1 : 0
      for (let k = i - 1; k >= 0; k--) { const r = rangeOf(out[k]); if (r) { before = r[1]; break } }
      let after = intro ? intro[1] + 1 : 0
      for (let k = next; k < out.length; k++) { const r = rangeOf(out[k]); if (r) { after = r[0]; break } }
      if (before >= 0 && after > before + 1) range = [before + 1, after - 1]
    }
    if (!range) continue
    // 和已有的标题重叠：不补（整个 Part 的总标题不算）
    const clash = out.some(l => { const r = rangeOf(l); return r && r[0] <= range![1] && r[1] >= range![0] && !(r[0] <= range![0] && r[1] >= range![1] && r[1] - r[0] >= 9) })
    if (clash) continue
    const at = pair ? i - 1 : i
    out.splice(at, 0, range[0] === range[1] ? `Question ${range[0]}` : `Questions ${range[0]}–${range[1]}`)
  }
  return out
}

/** 「answer questions 14-26」→ [14, 26] */
export function introRange(intro: string): [number, number] | null {
  const m = /questions?\s*(\d{1,2})\s*(?:[–—\-~～−－‑‒]|to)\s*(\d{1,2})/i.exec(intro || '')
  return m && +m[1] <= +m[2] ? [+m[1], +m[2]] : null
}
function headsRange(heads: string[]): [number, number] | null {
  const ns: number[] = []
  for (const h of heads) {
    const m = GROUP_HEAD.exec(h) || SINGLE_HEAD.exec(h)
    if (m) ns.push(+m[1], +(m[2] || m[1]))
  }
  return ns.length ? [Math.min(...ns), Math.max(...ns)] : null
}

/**
 * 段首的题号去掉：「A 14 Conservationists have put…」→「A Conservationists have put…」，
 * 单独一行的「14」夹在段落字母和正文之间的也去掉。只认本套题号范围内的数字，正文里的数字不碰。
 * 原来这个题号留在正文里，AI 把它译成了「14位环保主义者」。
 */
export function stripParagraphNumbers(lines: string[], range: [number, number] | null, found: { letter: string; no: number }[] = []): string[] {
  if (!range) return lines
  const inRange = (n: number) => n >= range[0] && n <= range[1]
  const out: string[] = []
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    const prev = out[out.length - 1] || ''
    const label = /^([A-H])\.?$/.exec(prev)
    if (label && /^\d{1,2}$/.test(l) && inRange(+l)) { found.push({ letter: label[1], no: +l }); continue }
    const lead = label ? /^(\d{1,2})\s+(?=[A-Z‘“"'(])/.exec(l) : null
    if (label && lead && inRange(+lead[1])) { found.push({ letter: label[1], no: +lead[1] }); out.push(l.slice(lead[0].length)); continue }
    const glued = /^([A-H])\.?\s+(\d{1,2})\s+(?=[A-Z‘“"'(])/.exec(l)
    if (glued && inRange(+glued[2])) { found.push({ letter: glued[1], no: +glued[2] }); out.push(`${glued[1]} ${l.slice(glued[0].length)}`); continue }
    out.push(l)
  }
  return out
}

const ROMAN_KEYS = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x']
/**
 * 段首拿出来的题号补成题目：标题配对题网页上只在段首放了空位，题目区里没有「Paragraph A」这一行，
 * 原来这几道题直接不见了（只认出 4 道题的那几篇）。有题组的补进题组；连题组都没认出来的，按题号补一个标题配对题组。
 */
export function attachParagraphNos(groups: ExamGroup[], found: { letter: string; no: number }[]): ExamGroup[] {
  if (!found.length) return groups
  const out = groups.map(g => ({ ...g, items: [...g.items] }))
  const orphan: { letter: string; no: number }[] = []
  for (const f of found) {
    const g = out.find(x => f.no >= x.from && f.no <= x.to)
    if (!g) { orphan.push(f); continue }
    if (g.items.some(it => it.no === f.no) || g.notes?.length) continue
    g.items.push({ no: f.no, text: `Paragraph ${f.letter}` })
    g.items.sort((a, b) => a.no - b.no)
  }
  if (orphan.length) {
    orphan.sort((a, b) => a.no - b.no)
    const from = orphan[0].no, to = orphan[orphan.length - 1].no
    out.push(normalizeGroup({
      title: `Questions ${from}–${to}`, from, to, kind: 'other',
      instructions: ['Choose the correct heading for each paragraph from the list of headings below.', 'List of Headings'],
      items: orphan.map(f => ({ no: f.no, text: `Paragraph ${f.letter}` })),
      letters: ROMAN_KEYS
    }))
    out.sort((a, b) => a.from - b.from)
  }
  return out
}

/**
 * 题目缺了哪几题：说明里写「answer questions 14-26」，认出来的题组只有 20–23，就是缺 14–19、24–26。
 * 给 Agent 和题目面板用 —— 缺的题要么重新贴题目页，要么让 Agent 补。
 */
export function missingQuestions(exam: Pick<ExamPaper, 'intro' | 'groups' | 'type'>): [number, number][] {
  const r = introRange(exam.intro)
  if (!r || !exam.groups?.length) return []
  const have = new Set<number>()
  for (const g of exam.groups) for (let n = g.from; n <= g.to; n++) have.add(n)
  const out: [number, number][] = []
  for (let n = r[0]; n <= r[1]; n++) {
    if (have.has(n)) continue
    const last = out[out.length - 1]
    if (last && last[1] === n - 1) last[1] = n
    else out.push([n, n])
  }
  return out
}
export function rangeText(rs: [number, number][]): string {
  return rs.map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`)).join('、')
}

/**
 * 修一个已经存下来的选择题组：题干被当成了说明（「27What point…」）、四道题的选项全在一张 choices 表里。
 * 认法：说明里有本组题号开头的行；选项表按 A 重新开始切块，块数和题数一样 → 一题一块。
 * 只有一块（配对题：一张选项表、每题选一个字母）时只把题干拿出来当题目，选项表不动。
 * 整本真题（src: 'book'）不按规则重新解析，旧数据只能这样就地修；AI 整理的结果也先过一遍。
 */
export function repairGroup(g: ExamGroup): ExamGroup {
  // 2026-11-05 起统一交给 examTypes.normalizeGroup（按题型摆结构），这里保留名字给旧调用
  return normalizeGroup(g)
}
export function repairExam(exam: ExamPaper): ExamPaper {
  const groups = examGroups(exam)
  return groups.length !== exam.groups.length || groups.some((g, i) => g !== exam.groups[i]) ? { ...exam, groups } : exam
}

/**
 * 显示、对答案、AI 解析用的题组：去掉整个 Part 的空总题组（「Questions 11–20」下面没题、范围盖住了别的题组），
 * 再逐组 repairGroup。旧数据和整本书拆出来的（不走重新解析）也这样摆正。
 */
export function examGroups(exam: ExamPaper): ExamGroup[] {
  const gs = exam.groups
  const empty = (g: ExamGroup) => !g.items?.length && !g.notes?.length && !g.choices?.length && !g.table
  const kept = gs.filter(g => !(empty(g) && gs.some(o => o !== g && o.from >= g.from && o.to <= g.to)))
  return kept.map(repairGroup)
}

/** 需要翻译的题目文字（去重）。填空笔记里的空位写成 ____ */
export function examTexts(exam: ExamPaper): string[] {
  const out = new Set<string>()
  const add = (t?: string) => { const x = (t || '').trim(); if (x && /[A-Za-z]{2}/.test(x)) out.add(x) }
  exam.prompt?.forEach(add)
  add(exam.passageSub)
  for (const g of exam.groups) {
    g.instructions.forEach(add)
    add(g.notesTitle)
    g.table?.head.forEach(add)
    if (g.table?.title) add(g.table.title)
    g.choices?.forEach(c => add(c.text))
    g.notes?.forEach(line => add(noteLineText(line)))
    for (const it of g.items) { add(it.text); it.options?.forEach(o => add(o.text)) }
  }
  return [...out]
}

export function noteLineText(line: NoteSeg[]): string {
  return line.map(s => ('blank' in s ? '____' : s.text)).join('').replace(/\s+/g, ' ').trim()
}

/* ------------------------------------------------------------------ */
/* 给 Agent 看的题目文字、按题号改一行                                    */
/* ------------------------------------------------------------------ */

const segText = (line: NoteSeg[]) => line.map(s => ('blank' in s ? `[${s.blank}]` : s.text)).join('').replace(/\s+/g, ' ').trim()

/**
 * 题目原样的文字，空位写成 [题号]。
 * 2026-11-21：Agent 的 readArticle 原来只给「listening Questions 1–10；答案 0 个」，看不到题干 ——
 * 用户说「8、9 题没空」，它只能一遍遍让用户重贴，改完也没法核对就说「已经好了」。
 */
export function examQuestionText(exam: ExamPaper, maxLines = 80): string {
  const out: string[] = []
  for (const g of exam.groups) {
    out.push(`【${g.title}】${g.sub || g.kind}`)
    for (const l of g.instructions || []) out.push(`  ${l}`)
    if (g.notesTitle) out.push(`  ${g.notesTitle}`)
    for (const l of g.notes || []) out.push(`  · ${segText(l)}`)
    for (const c of g.choices || []) out.push(`  ${c.key} ${c.text}`)
    for (const it of g.items || []) {
      out.push(`  ${it.no}. ${it.text}`)
      for (const o of it.options || []) out.push(`     ${o.key} ${o.text}`)
    }
  }
  const missing = missingBlanks(exam)
  if (missing.length) out.push(`  ！没有空位的题号：${missing.join('、')}`)
  const noOpts = missingOptions(exam)
  if (noOpts.length) out.push(`  ！缺选项：${noOpts.join('、')}（用 setOptions 补）`)
  return out.length > maxLines ? [...out.slice(0, maxLines), `  …（还有 ${out.length - maxLines} 行）`].join('\n') : out.join('\n')
}

/** 缺选项的地方：单选题自己没选项的题号；配对 / 多选 / 选词填空整组缺选项表的，写成「15–20 整组」 */
export function missingOptions(exam: ExamPaper): string[] {
  const out: string[] = []
  for (const g of examGroups(exam)) {
    if (g.boxMissing) out.push(`${g.from}–${g.to} 整组`)
    else if (g.sub === 'mcq') for (const it of g.items) if (!it.options?.length) out.push(String(it.no))
  }
  return out
}

/**
 * 补选项（Agent 的 setOptions）：单选题给这道题自己的 A–D；配对、多选、标题、选词填空给整组共用的选项表。
 * options 可以是 {"A": "…"} 或 ["A …", "B …"]。返回新的试题，没找到这道题返回 null。
 */
export function setQuestionOptions(exam: ExamPaper, no: number, options: unknown): { exam: ExamPaper; where: string; count: number } | null {
  let list: { key: string; text: string }[] = []
  if (Array.isArray(options)) {
    list = options.map(x => /^\s*([A-L]|[ivx]{1,4})[\s.、)）:]+(.+)$/.exec(String(x))).filter(Boolean).map(m => ({ key: m![1], text: m![2].trim() }))
  } else if (options && typeof options === 'object') {
    list = Object.entries(options as Record<string, unknown>).map(([k, v]) => ({ key: k.trim(), text: String(v ?? '').trim() }))
  }
  list = list.filter(o => o.key && o.text)
  if (!list.length) return null
  const gi = exam.groups.findIndex(g => no >= g.from && no <= g.to && (g.items?.length || g.notes?.length || g.choices?.length || g.letters?.length || g.boxMissing))
  if (gi < 0) return null
  const g = normalizeGroup(exam.groups[gi])
  const groups = [...exam.groups]
  const it = g.items.find(x => x.no === no)
  if (g.sub === 'mcq' && it) {
    groups[gi] = { ...g, items: g.items.map(x => (x.no === no ? { ...x, options: list } : x)) }
    return { exam: { ...exam, groups, edited: true }, where: `第 ${no} 题`, count: list.length }
  }
  const next: ExamGroup = { ...g, choices: list }
  delete next.boxMissing
  groups[gi] = next
  return { exam: { ...exam, groups, edited: true }, where: `${g.from}–${g.to} 题的选项表`, count: list.length }
}

/** 填空题组里该有空位、却一个空位都没找到的题号 */
export function missingBlanks(exam: ExamPaper): number[] {
  const out: number[] = []
  for (const g of exam.groups) {
    if (!g.notes?.length) continue
    const have = new Set(g.notes.flat().filter(s => 'blank' in s).map(s => (s as { blank: number }).blank))
    for (const it of g.items || []) have.add(it.no)
    for (let n = g.from; n <= g.to; n++) if (!have.has(n)) out.push(n)
  }
  return out
}

/** 一行题目文字 → 笔记段：[8]、{{8}}、8 ____ 都认成空位 */
export function lineToSegs(text: string, from: number, to: number): NoteSeg[] {
  const t = String(text || '').replace(/\[(\d{1,2})\]/g, '{{$1}}').replace(/(\d{1,2})\s*_{2,}/g, '{{$1}}').replace(/_{2,}\s*\((\d{1,2})\)/g, '{{$1}}')
  return splitBlanks(t, from, to)
}

/**
 * 按题号改题目里的一行：填空笔记里含这个空位的那行（没有就按 match 找文字相同的那行），或者这道题的题干。
 * 返回新的试题；没找到返回 null。答案、解析、翻译都不动。
 */
export function replaceQuestionLine(exam: ExamPaper, no: number, text: string, match = ''): { exam: ExamPaper; before: string; after: string } | null {
  const want = String(match || '').replace(/\s+/g, ' ').trim().toLowerCase()
  for (let gi = 0; gi < exam.groups.length; gi++) {
    const g = exam.groups[gi]
    if (g.notes?.length && (no >= g.from && no <= g.to || want)) {
      let li = g.notes.findIndex(l => l.some(s => 'blank' in s && s.blank === no))
      if (li < 0 && want) li = g.notes.findIndex(l => segText(l).replace(/\[\d+\]/g, '').trim().toLowerCase() === want.replace(/\[\d+\]/g, '').trim() || segText(l).toLowerCase() === want)
      if (li < 0 && no >= g.from && no <= g.to) li = g.notes.findIndex(l => new RegExp(`(^|\\s)${no}(\\s|$|[%.,])`).test(segText(l)))
      if (li < 0) continue
      const segs = lineToSegs(text, g.from, g.to)
      const before = segText(g.notes[li])
      const notes = g.notes.map((l, k) => (k === li ? segs : l))
      const groups = exam.groups.map((x, k) => (k === gi ? { ...x, notes } : x))
      return { exam: { ...exam, groups }, before, after: segText(segs) }
    }
    const it = (g.items || []).find(x => x.no === no)
    if (it) {
      const items = g.items.map(x => (x.no === no ? { ...x, text: String(text).trim() } : x))
      const groups = exam.groups.map((x, k) => (k === gi ? { ...x, items } : x))
      return { exam: { ...exam, groups }, before: it.text, after: String(text).trim() }
    }
  }
  return null
}

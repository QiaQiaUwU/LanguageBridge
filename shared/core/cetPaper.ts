/**
 * 四六级整套真题（PDF 按版面转出来的文字）拆成一本书：写作、听力 A/B/C、选词填空、长篇阅读、仔细阅读两篇、翻译，一部分一章。
 *
 * 和雅思不一样的地方：
 *  - 题号是「Questions 1 to 4 are based on …」，选项是「A. …」，常常两列并排（A 和 C 一行、B 和 D 一行）
 *  - 听力只有选项、没有题干（题目是念出来的）
 *  - 选词填空：正文里的空就是「26」，词库是 A–O 十五个词，排成三列
 *  - 长篇阅读：段落带字母「A. …」，十道题配段落字母
 *  - 每页底部有页码 + 网址，夹着换页符
 * 版面上靠的是连续空格分列，所以这里直接造 ExamPaper，不走雅思那套解析（examPaper.parseExamPaper）。
 */
import { EXAM_PARSER_VERSION, type ExamPaper, type ExamGroup, type ExamItem } from './examPaper.ts'
import { normalizeGroups } from './examTypes.ts'
import { passageSentences } from './examBook.ts'

export interface CetPart {
  /** 「听力 Section A」「仔细阅读 Passage One」 */
  name: string
  kind: 'writing' | 'listening' | 'reading' | 'translation'
  exam: ExamPaper
}

export function looksLikeCet(raw: string): boolean {
  const t = String(raw || '')
  return /大学英语[四六]级|College English Test|CET-?[46]/i.test(t) ||
    (/Part\s+I\s+Writing/i.test(t.replace(/\s+/g, ' ')) && /Part\s+II\s+Listening Comprehension/i.test(t.replace(/\s+/g, ' ')))
}

/** 页脚（页码 + 网址）、换页符去掉，行尾空白去掉，保留行首缩进（判断分段要用） */
function cleanLines(raw: string): string[] {
  return String(raw || '').replace(/\r\n?/g, '\n').replace(/\f/g, '\n').split('\n')
    .map(l => l.replace(/\s+$/, ''))
    .filter(l => !/^\s*\d{0,3}\s*https?:\/\/\S+$/.test(l))
}

const indentOf = (l: string) => (/^\s*/.exec(l)?.[0].length || 0)
const PART = /^\s*Part\s+(I|II|III|IV)\b\s+(Writing|Listening Comprehension|Reading Comprehension|Translation)\b/i
const SECTION = /^\s*Section\s+([A-C])\s*$/i
const BASED = /^\s*Questions?\s+(\d{1,2})\s+(?:to|-|–|and)\s+(\d{1,2})\s+are based on/i
const QLINE = /^\s*(\d{1,2})\.\s*(.*)$/

/** 一行里并排的几个选项：「A. Put in quality time.     C. Make greater efforts.」 */
function optionCells(line: string, keys = 'A-D'): { key: string; text: string }[] | null {
  const re = new RegExp(`(?:^|\\s{2,}|^\\s*)([${keys}])[.)]\\s*`, 'g')
  const hits: { key: string; at: number; end: number }[] = []
  let m: RegExpExecArray | null
  while ((m = re.exec(line))) hits.push({ key: m[1], at: m.index, end: m.index + m[0].length })
  if (!hits.length || line.slice(0, hits[0].at).trim()) return null
  return hits.map((h, i) => ({ key: h.key, text: line.slice(h.end, hits[i + 1]?.at ?? line.length).trim() }))
}

/** 按缩进和空行把版面上的行接成段落：比正文常见缩进多两格以上的行起新段 */
function paragraphs(lines: string[], startsPara: (l: string) => boolean = () => false): string[] {
  const ind = lines.filter(l => l.trim()).map(indentOf)
  const counts = new Map<number, number>()
  for (const n of ind) counts.set(n, (counts.get(n) || 0) + 1)
  const base = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0
  const out: string[] = []
  let cur = ''
  let blank = false
  for (const l of lines) {
    if (!l.trim()) { blank = true; continue }
    const t = l.trim()
    const newPara = !cur || startsPara(l) || (indentOf(l) >= base + 2 && /[.?!”"’)]$/.test(cur)) || (blank && /[.?!”"’)]$/.test(cur))
    if (newPara) { if (cur) out.push(cur); cur = t } else cur = cur.endsWith('-') ? cur + t : `${cur} ${t}`
    blank = false
  }
  if (cur) out.push(cur)
  return out.map(p => p.replace(/\s{2,}/g, ' ').trim())
}

/** 选择题：题号行（可能直接接选项）+ 题干续行 + 选项（一行一个或两列并排） */
function choiceItems(lines: string[]): ExamItem[] {
  const items: ExamItem[] = []
  let cur: ExamItem | null = null
  for (const l of lines) {
    if (!l.trim()) continue
    const q = QLINE.exec(l)
    if (q && +q[1] > 0) {
      cur = { no: +q[1], text: '', options: [] }
      items.push(cur)
      const cells = optionCells(q[2])
      if (cells) cur.options!.push(...cells)
      else cur.text = q[2].trim()
      continue
    }
    if (!cur) continue
    const cells = optionCells(l)
    if (cells) { cur.options!.push(...cells); continue }
    // 续行：接在最后一个选项后面，还没有选项就是题干的后半
    const opts = cur.options!
    if (opts.length) opts[opts.length - 1].text += ' ' + l.trim()
    else cur.text = `${cur.text} ${l.trim()}`.trim()
  }
  for (const it of items) it.options = (it.options || []).sort((a, b) => a.key.localeCompare(b.key))
  return items
}

const base = (title: string, type: ExamPaper['type']): ExamPaper => ({
  v: EXAM_PARSER_VERSION, type, title, intro: '', passageTitle: '', passage: '', groups: [], src: 'book'
})
const directions = (lines: string[]) => paragraphs(lines.filter(l => l.trim())).join(' ').replace(/^Directions:\s*/i, '').trim()

/** 拆一整套。认不出四六级就返回 null */
export function splitCetPaper(raw: string, paperTitle = ''): { title: string; parts: CetPart[] } | null {
  if (!looksLikeCet(raw)) return null
  const lines = cleanLines(raw)
  const firstText = lines.find(l => l.trim())?.trim() || ''
  // 「2026 年6 月大学英语六级考试真题（第1 套）」：PDF 转出来中文和数字之间夹着空格，去掉
  const title = paperTitle || (/[四六]级|CET/i.test(firstText) ? firstText.replace(/\s+/g, '') : '四六级真题')
  const partAt: { kind: string; at: number }[] = []
  lines.forEach((l, i) => { const m = PART.exec(l); if (m) partAt.push({ kind: m[2].toLowerCase(), at: i }) })
  if (partAt.length < 2) return null
  const slice = (k: number) => lines.slice(partAt[k].at + 1, partAt[k + 1]?.at ?? lines.length)
  const parts: CetPart[] = []

  partAt.forEach((p, k) => {
    const body = slice(k)
    if (p.kind === 'writing') {
      const e = base('Part I Writing', 'writing')
      e.prompt = [directions(body)]
      parts.push({ name: '写作', kind: 'writing', exam: e })
    } else if (p.kind === 'translation') {
      const dirEnd = body.findIndex(l => /[\u4e00-\u9fff]/.test(l))
      const e = base('Part IV Translation', 'writing')
      const zh = body.slice(Math.max(0, dirEnd)).map(l => l.trim()).filter(Boolean).join('')
      e.prompt = [directions(body.slice(0, Math.max(0, dirEnd))), zh].filter(Boolean)
      parts.push({ name: '翻译', kind: 'translation', exam: e })
    } else {
      // 按 Section 切
      const secs: { letter: string; lines: string[] }[] = []
      for (const l of body) {
        const s = SECTION.exec(l)
        if (s) secs.push({ letter: s[1].toUpperCase(), lines: [] })
        else secs[secs.length - 1]?.lines.push(l)
      }
      for (const s of secs) {
        if (p.kind.startsWith('listening')) parts.push(listeningSection(title, s.letter, s.lines))
        else if (s.letter === 'A') { const x = bankedCloze(title, s.lines); if (x) parts.push(x) }
        else if (s.letter === 'B') { const x = longReading(title, s.lines); if (x) parts.push(x) }
        else parts.push(...carefulReading(title, s.lines))
      }
    }
  })
  const lvl = /四级/.test(title) ? '四' : '六'
  for (const p of parts) p.exam.cet = lvl
  return parts.length ? { title, parts } : null
}

/** 听力：一个 Section 一章，「Questions 1 to 4 are based on …」一组 */
function listeningSection(title: string, letter: string, lines: string[]): CetPart {
  const e = base(`${title} 听力 Section ${letter}`, 'listening')
  const heads: number[] = []
  lines.forEach((l, i) => { if (BASED.test(l)) heads.push(i) })
  const dirLines = lines.slice(0, heads[0] ?? lines.length)
  const dir = directions(dirLines)
  heads.forEach((h, k) => {
    const m = BASED.exec(lines[h])!
    const items = choiceItems(lines.slice(h + 1, heads[k + 1] ?? lines.length))
    const g: ExamGroup = {
      title: `Questions ${m[1]}–${m[2]}`, from: +m[1], to: +m[2], kind: 'choice',
      instructions: [lines[h].trim(), 'Choose the correct letter, A, B, C or D.'], items
    }
    if (k === 0 && dir) g.section = `Section ${letter}`
    e.groups.push(g)
  })
  e.groups = normalizeGroups(e.groups)
  if (dir) e.intro = dir
  return { name: `听力 Section ${letter}`, kind: 'listening', exam: e }
}

/** 选词填空：正文里的「26」换成 [26]，词库 A–O 当整组选项 */
function bankedCloze(title: string, lines: string[]): CetPart | null {
  const dirEnd = lines.findIndex((l, i) => i > 0 && !lines[i - 1].trim() && l.trim() && !/^\s*Directions/i.test(l) && indentOf(l) >= 4)
  const bankAt = lines.findIndex(l => (optionCells(l, 'A-O')?.length || 0) >= 2)
  if (bankAt < 0) return null
  const bank: { key: string; text: string }[] = []
  for (const l of lines.slice(bankAt)) for (const c of optionCells(l, 'A-O') || []) bank.push(c)
  bank.sort((a, b) => a.key.localeCompare(b.key))
  const body = lines.slice(Math.max(0, dirEnd), bankAt)
  const nos = new Set<number>()
  const text = paragraphs(body).map(p => p.replace(/(^|\s)(\d{2})(?=\s|[.,;:!?”’"]|$)/g, (m0, sp, d) => {
    const n = +d
    if (n < 26 || n > 35) return m0
    nos.add(n)
    return `${sp}[${n}]`
  }).replace(/\s+([.,;:!?])/g, '$1'))
  const list = [...nos].sort((a, b) => a - b)
  if (!list.length) return null
  const e = base(`${title} 选词填空`, 'reading')
  e.passage = text.join('\n\n')
  e.intro = directions(lines.slice(0, Math.max(0, dirEnd)))
  e.groups = normalizeGroups([{
    title: `Questions ${list[0]}–${list[list.length - 1]}`, from: list[0], to: list[list.length - 1], kind: 'other',
    instructions: [`Choose the correct word, ${bank[0].key}–${bank[bank.length - 1].key}, for each blank.`],
    items: list.map(no => ({ no, text: '' })), choices: bank
  }])
  return { name: '选词填空', kind: 'reading', exam: e }
}

/** 长篇阅读：段落带字母，题目是一句陈述，配段落字母 */
function longReading(title: string, lines: string[]): CetPart | null {
  const firstPara = lines.findIndex(l => /^\s*A\.\s+\S/.test(l))
  const firstQ = lines.findIndex(l => /^\s*3[5-9]\.\s+\S/.test(l))
  if (firstPara < 0 || firstQ < 0) return null
  const head = lines.slice(0, firstPara)
  const titleLine = [...head].reverse().find(l => l.trim() && !/Directions|Answer Sheet|paragraph|statement/i.test(l))?.trim() || ''
  const paras = paragraphs(lines.slice(firstPara, firstQ), l => /^\s*[A-Z]\.\s+\S/.test(l))
  const letters = paras.map(p => /^([A-Z])\./.exec(p)?.[1]).filter(Boolean) as string[]
  const items = choiceItems(lines.slice(firstQ)).map(it => ({ no: it.no, text: it.text }))
  const e = base(`${title} 长篇阅读`, 'reading')
  e.passageTitle = titleLine
  e.passage = paras.map(p => p.replace(/^([A-Z])\.\s*/, '$1 ')).join('\n\n')
  const dirEnd = head.findIndex(l => l.trim() === titleLine)
  e.intro = directions(head.slice(0, dirEnd < 0 ? head.length : dirEnd))
  e.groups = normalizeGroups([{
    title: `Questions ${items[0].no}–${items[items.length - 1].no}`, from: items[0].no, to: items[items.length - 1].no, kind: 'other',
    instructions: ['Identify the paragraph from which the information is derived.'], items, letters
  }])
  return { name: '长篇阅读', kind: 'reading', exam: e }
}

/** 仔细阅读：两篇，各一章 */
function carefulReading(title: string, lines: string[]): CetPart[] {
  const heads: number[] = []
  lines.forEach((l, i) => { if (/^\s*Questions?\s+\d{1,2}\s+to\s+\d{1,2}\s+are based on the following passage/i.test(l)) heads.push(i) })
  const names = ['Passage One', 'Passage Two', 'Passage Three']
  return heads.map((h, k) => {
    const seg = lines.slice(h + 1, heads[k + 1] ?? lines.length)
    const m = /(\d{1,2})\s+to\s+(\d{1,2})/.exec(lines[h])!
    const qAt = seg.findIndex(l => { const q = QLINE.exec(l); return !!q && +q[1] === +m[1] })
    const e = base(`${title} 仔细阅读 ${names[k] || k + 1}`, 'reading')
    e.passage = paragraphs(seg.slice(0, qAt < 0 ? seg.length : qAt)).join('\n\n')
    const items = qAt < 0 ? [] : choiceItems(seg.slice(qAt))
    e.groups = normalizeGroups([{
      title: `Questions ${m[1]}–${m[2]}`, from: +m[1], to: +m[2], kind: 'choice',
      instructions: ['Choose the correct letter, A, B, C or D.'], items
    }])
    return { name: `仔细阅读 ${names[k] || k + 1}`, kind: 'reading', exam: e } as CetPart
  })
}

/* ------------------------------------------------------------------ */
/* 同一套卷子认出来：「2026年6月大学英语六级考试真题（第1套）」和        */
/* 「2026年6月英语六级真题(第1套) 听力原文」是同一套                      */
/* ------------------------------------------------------------------ */

/** 年-月-级别-第几套，认不出返回 '' */
export function cetKey(title: string): string {
  const t = String(title || '').replace(/\s+/g, '')
  const m = /(\d{4})年(\d{1,2})月.*?([四六])级.*?第(\d{1,2})套/.exec(t)
  return m ? `${m[1]}-${+m[2]}-${m[3]}-${+m[4]}` : ''
}

/* ------------------------------------------------------------------ */
/* 听力原文：CONVERSATION 1–2（Section A）、PASSAGE 1–2（B）、RECORDING 1–3（C）*/
/* 每段后面是念出来的题目「Q1. What are the speakers mainly talking about?」 */
/* ------------------------------------------------------------------ */

export interface CetTranscript {
  title: string
  /** Section 字母 → 这一节的原文（段与段之间空一行，含念出来的题目） */
  sections: Record<string, string>
  /** 题号 → 念出来的题目 */
  questions: Record<number, string>
}

const SCRIPT_HEAD = /^\s*(CONVERSATION|PASSAGE|RECORDING|LONG CONVERSATION|NEWS REPORT|LECTURE)\s*(\d+|ONE|TWO|THREE)?\s*$/i

export function looksLikeCetTranscript(raw: string): boolean {
  const t = String(raw || '')
  const heads = t.split(/\r?\n/).filter(l => SCRIPT_HEAD.test(l)).length
  return heads >= 2 && /^\s*Q\d{1,2}\.\s+\S/m.test(t) && (/听力原文|Transcript|Tapescript/i.test(t) || !!cetKey(t.slice(0, 200)))
}

export function parseCetTranscript(raw: string): CetTranscript | null {
  if (!looksLikeCetTranscript(raw)) return null
  const lines = String(raw).replace(/\r\n?/g, '\n').split('\n')
  const title = lines.find(l => l.trim())?.trim() || ''
  const sections: Record<string, string[]> = {}
  const questions: Record<number, string> = {}
  let sec = ''
  for (const l of lines) {
    const h = SCRIPT_HEAD.exec(l)
    if (h) {
      const kind = h[1].toUpperCase()
      // 六级：长对话 → A，短文 → B，讲座 / 讲话 → C（四级的新闻报道也落 A）
      sec = /CONVERSATION|NEWS/.test(kind) ? 'A' : /PASSAGE/.test(kind) ? 'B' : 'C'
      ;(sections[sec] ||= []).push(l.trim())
      continue
    }
    if (!sec) continue
    const q = /^\s*Q(\d{1,2})\.\s*(.+)$/.exec(l)
    if (q) questions[+q[1]] = q[2].trim()
    if (l.trim()) sections[sec].push(l.trim())
  }
  if (!Object.keys(sections).length) return null
  const out: Record<string, string> = {}
  for (const [k, v] of Object.entries(sections)) out[k] = v.join('\n\n')
  return { title, sections: out, questions }
}

/**
 * 听力原文并进一章（Section）：原文进 passage，念出来的题目填进只有选项、没有题干的题。
 * 已经有题干的不动（书后、手动、Agent 补过的）。返回新的试题，这一节没有原文返回 null
 */
export function attachCetTranscript(exam: ExamPaper, letter: string, t: CetTranscript): ExamPaper | null {
  const text = t.sections[letter]
  if (!text) return null
  const groups = exam.groups.map(g => ({
    ...g,
    items: g.items.map(it => (!it.text.trim() && t.questions[it.no] ? { ...it, text: t.questions[it.no] } : it))
  }))
  return { ...exam, passage: cetScriptPassage(text, { ...exam, groups }, letter), groups, scriptV: CET_SCRIPT_V }
}

/*
 * 听力原文按录音里实际念的补全（2026-12-02）。
 * 用户反馈：放的时候高亮的句子和录音对不上。原因是原文里没有录音里念的那些话 ——
 * 每节开头的「Section C. Directions: In this section, you will hear three recordings…」、
 * 每段后面的「Questions 16 to 18 are based on the recording you have just heard.」、
 * 题号念成「Question 16.」而原文写「Q16.」、段落标题「Recording One」原来还标成不朗读。
 * 对轴时这几十秒没有文字可对，开头几句就被挤到考试说明那段音频上，后面一路错位。
 * 现在把这些补进原文（考试说明用卷子上印的那段，录音就是照着念的），对轴才对得上。
 */
export const CET_SCRIPT_V = 2
const NUM_WORD = ['', 'One', 'Two', 'Three', 'Four', 'Five']

export function cetScriptPassage(sectionText: string, exam: ExamPaper, letter: string): string {
  const out: string[] = [`Section ${letter}`]
  if (exam.intro?.trim()) out.push(`Directions: ${exam.intro.trim().replace(/^Directions:\s*/i, '')}`)
  const said = new Set<number>()
  for (const para of sectionText.split(/\n\s*\n/).map(x => x.trim()).filter(Boolean)) {
    const h = /^(CONVERSATION|PASSAGE|RECORDING|NEWS REPORT|LECTURE)\s*(\d+)?$/i.exec(para)
    if (h) {
      const w = h[1].toLowerCase().replace(/\b\w/g, c => c.toUpperCase())
      out.push(h[2] ? `${w} ${NUM_WORD[+h[2]] || h[2]}` : w)
      continue
    }
    const q = /^Q(?:uestion)?\s*(\d{1,2})\.\s*(.+)$/i.exec(para)
    if (q) {
      const no = +q[1]
      const g = exam.groups.find(x => no >= x.from && no <= x.to)
      const based = g?.instructions.find(l => /are based on/i.test(l))
      if (g && based && !said.has(g.from)) { out.push(based); said.add(g.from) }
      out.push(`Question ${no}. ${q[2].trim()}`)
      continue
    }
    out.push(para)
  }
  return out.join('\n\n')
}

/**
 * 听力原文 → 句子。六级录音里这些全都念：考试说明、「Questions 16 to 18 are based on…」、「Question 16.」，
 * 不能沿用雅思那套把「Questions …」当不朗读的规则（isUnspokenLine），一句都不标 noAlign。
 * old 给了：译文按英文对回去（「Q16. …」和「Question 16. …」算同一句），时间作废（要重新对轴）。
 */
export function cetScriptSentences(passage: string, old: { en: string; zh?: string }[] = []) {
  const key = (en: string) => en.trim().replace(/^Q(?:uestion)?\s*\d{1,2}\.\s*/i, '')
  const zh = new Map(old.filter(x => x.zh).map(x => [key(x.en), x.zh as string]))
  return passageSentences(passage).map(({ noAlign, ...x }) => ({ ...x, zh: zh.get(key(x.en)) || '' }))
}


/* ------------------------------------------------------------------ */
/* 一级一本书：「英语六级」里放所有年份、所有套的各部分（2026-12-02）     */
/* 原来一套一本书，书架上一排「2025年12月…（第1套）」；听力原文先导进来   */
/* 找不到卷子，就成了单独一篇。                                           */
/* ------------------------------------------------------------------ */

/** 卷子里各部分的固定顺序 */
export const CET_PART_ORDER = ['写作', '听力 Section A', '听力 Section B', '听力 Section C', '选词填空', '长篇阅读', '仔细阅读 Passage One', '仔细阅读 Passage Two', '翻译']

/** 合集里一章的标题：「2025年12月六级 第1套 写作」—— 带着级别，cetKey 直接认得出 */
export function cetChapterTitle(key: string, part: string): string {
  const [y, m, lvl, n] = key.split('-')
  return `${y}年${m}月${lvl}级 第${n}套 ${part}`
}

/** 章标题 → 哪一套、哪一部分。不是这个格式返回 null */
export function cetGroup(title: string): { key: string; set: string; part: string; kind: string; kindName: string; no: number; label: string } | null {
  const m = /^(\d{4})年(\d{1,2})月([四六])级\s*第(\d{1,2})套\s+(.+)$/.exec(String(title || '').trim())
  if (!m) return null
  const part = m[5].trim()
  const key = `${m[1]}-${+m[2]}-${m[3]}-${+m[4]}`
  const set = `${m[1]}年${+m[2]}月${m[3]}级 第${+m[4]}套`
  const L = /^听力 Section ([A-C])$/.exec(part)
  if (part === '写作') return { key, set, part, kind: 'writing', kindName: '写作', no: 0, label: '' }
  if (part === '翻译') return { key, set, part, kind: 'translation', kindName: '翻译', no: 0, label: '' }
  if (L) return { key, set, part, kind: 'listening', kindName: '听力', no: 'ABC'.indexOf(L[1]) + 1, label: L[1] }
  const R: Record<string, [number, string]> = { 选词填空: [1, 'A'], 长篇阅读: [2, 'B'], '仔细阅读 Passage One': [3, 'C1'], '仔细阅读 Passage Two': [4, 'C2'] }
  if (R[part]) return { key, set, part, kind: 'reading', kindName: '阅读', no: R[part][0], label: R[part][1] }
  return null
}

const COLLECTION_TITLE = (lvl: string) => `英语${lvl}级`

interface LibArt {
  id: string
  title: string
  isBook?: boolean
  chapterIds?: string[]
  chapterNotes?: string[]
  cetCollection?: '四' | '六'
  examCollection?: boolean
  groupId?: string
  partOfBook?: string
  rawEnglish?: string
  sentences: { en: string; zh?: string; [k: string]: unknown }[]
  exam?: ExamPaper
  examAnswers?: Record<number, string>
  [k: string]: unknown
}

export interface CetLibraryPlan<T> {
  /** 要存的（新建、改了的） */
  save: T[]
  /** 要删的：拆空了的一套一本的书、已经并进去的听力原文 */
  remove: string[]
  /** 合集书 id → 旧 id 对应（删掉的听力原文 → 它并进的第一章），打开着的页面跳过去用 */
  moved: Record<string, string>
  summary: string[]
  /** 听力原文补全了、有音频的章：要重新对轴 */
  realign: string[]
}

/**
 * 把四六级的题收进「英语六级 / 英语四级」一本书。纯函数：只算出要存什么、删什么。
 *  - 一套一本的书（标题能认出年月级别套数）：它的章搬进合集，改名「2025年12月六级 第1套 写作」，原书删掉。
 *    章的 id 不变，作答、解析、划线、音频、笔记都跟着走
 *  - 单独一篇的听力原文（「听力原文_2025年12月英语六级真题(第1套)」）：并进那一套的听力 Section A / B / C，
 *    原文进正文、念出来的题目填进只有选项的题，这一篇删掉；那一套还没导进来的先留着
 *  - 写作、翻译的题目标题统一成「Part I Writing」「Part IV Translation」，标上 cet
 *  - 章按 年 → 月 → 第几套 → 卷子顺序排
 * 同一套同一部分有两章（导过两次）：留作答、解析多的那章。
 */
export function organizeCetLibrary<T extends LibArt>(articles: T[], now = new Date().toISOString()): CetLibraryPlan<T> {
  const plan: CetLibraryPlan<T> = { save: [], remove: [], moved: {}, summary: [], realign: [] }
  const byId = new Map(articles.map(a => [a.id, a]))
  for (const lvl of ['六', '四'] as const) {
    const isLvl = (t: string) => cetKey(t).split('-')[2] === lvl
    const setBooks = articles.filter(a => a.isBook && !a.cetCollection && !a.examCollection && isLvl(a.title))
    const scripts = articles.filter(a => !a.isBook && !a.exam && !a.partOfBook && /听力原文|Transcript/i.test(a.title) && isLvl(a.title))
    let coll = articles.find(a => a.isBook && a.cetCollection === lvl) ||
      articles.find(a => a.isBook && !a.examCollection && new RegExp(`^(大学)?英语${lvl}级(真题)?$`).test(a.title.trim()))
    const loose = articles.filter(a => !a.isBook && a.exam && !a.partOfBook && cetGroup(a.title) && isLvl(a.title))
    if (!coll && !setBooks.length && !loose.length) continue
    const firstGroup = setBooks[0]?.groupId ?? coll?.groupId
    const book = (coll ? { ...coll, cetCollection: lvl } : {
      id: `book-cet${lvl === '六' ? 6 : 4}-${Date.now().toString(36)}`, title: COLLECTION_TITLE(lvl), rawEnglish: '', sentences: [], source: 'file', notes: '', marks: [],
      isBook: true, cetCollection: lvl, chapterIds: [], lastLearnIndex: 0, groupId: firstGroup, createdAt: now, updatedAt: now
    }) as unknown as T
    const notes = new Map<string, string>()
    ;(coll?.chapterIds || []).forEach((id, k) => { const n = coll?.chapterNotes?.[k]; if (n) notes.set(id, n) })
    const chapters = new Map<string, T>()   // 章 id → 章（改过的）
    const order: string[] = [...(coll?.chapterIds || [])].filter(id => byId.has(id))
    for (const id of order) chapters.set(id, byId.get(id)!)
    // 一套一本的书搬进来
    for (const b of setBooks) {
      const key = cetKey(b.title)
      ;(b.chapterIds || []).forEach((id, k) => {
        const c = byId.get(id)
        if (!c) return
        const n = b.chapterNotes?.[k]
        if (n) notes.set(id, n)
        const part = c.title.startsWith(b.title) ? c.title.slice(b.title.length).trim() : (CET_PART_ORDER.find(p => c.title.endsWith(` ${p}`)) || c.title)
        chapters.set(id, { ...c, title: cetChapterTitle(key, part) })
        order.push(id)
      })
      plan.remove.push(b.id)
      if (b.chapterIds?.[0]) plan.moved[b.id] = b.chapterIds[0]
    }
    for (const c of loose) { chapters.set(c.id, c); order.push(c.id) }
    plan.summary.push(...setBooks.map(b => b.title))
    // 同一套同一部分重复的：留作答、解析多的
    const score = (c: T) => Object.keys(c.examAnswers || {}).length * 2 + Object.keys(c.exam?.explain || {}).length + c.sentences.filter(x => x.zh).length / 100 + (c.sentences.length ? 1 : 0)
    const byTitle = new Map<string, string>()
    for (const id of [...new Set(order)]) {
      const c = chapters.get(id)!
      const prev = byTitle.get(c.title)
      if (!prev) { byTitle.set(c.title, id); continue }
      const keep = score(chapters.get(prev)!) >= score(c) ? prev : id
      const drop = keep === prev ? id : prev
      byTitle.set(c.title, keep)
      chapters.delete(drop)
      plan.remove.push(drop)
      plan.moved[drop] = keep
    }
    // 听力原文并进去
    for (const s of scripts) {
      const raw = looksLikeCetTranscript(s.rawEnglish || '') ? s.rawEnglish! : s.sentences.map(x => x.en).join('\n\n')
      const t = parseCetTranscript(`${s.title}\n\n${raw}`) || parseCetTranscript(raw)
      if (!t) continue
      const key = cetKey(s.title) || cetKey(t.title)
      let hit = ''
      for (const [id, c] of chapters) {
        const g = cetGroup(c.title)
        if (!g || g.key !== key || g.kind !== 'listening' || !c.exam) continue
        const next = attachCetTranscript(c.exam, g.label, t)
        if (!next) continue
        const has = c.sentences.some(x => x.en.trim())
        chapters.set(id, (has
          ? { ...c, exam: { ...next, passage: c.exam.passage, scriptV: c.exam.scriptV } }
          : { ...c, exam: next, rawEnglish: next.passage, sentences: cetScriptSentences(next.passage, s.sentences) }) as T)
        hit ||= id
      }
      if (hit) { plan.remove.push(s.id); plan.moved[s.id] = hit; plan.summary.push(s.title) }
    }
    // 听力原文补上录音里念的考试说明、题组说明、「Question N.」（旧数据）；有音频的要重新对轴
    for (const [id, c] of chapters) {
      const g = cetGroup(c.title)
      if (!g || g.kind !== 'listening' || !c.exam?.passage || (c.exam.scriptV || 0) >= CET_SCRIPT_V || !/^Q\d{1,2}\./m.test(c.exam.passage)) continue
      const passage = cetScriptPassage(c.exam.passage, c.exam, g.label)
      chapters.set(id, { ...c, rawEnglish: passage, exam: { ...c.exam, passage, scriptV: CET_SCRIPT_V }, sentences: cetScriptSentences(passage, c.sentences) } as T)
      if ((c as { audioUrl?: string }).audioUrl) plan.realign.push(id)
    }
    // 写作、翻译的题目标题，cet 标记
    for (const [id, c] of chapters) {
      const g = cetGroup(c.title)
      if (!g || !c.exam) continue
      const title = g.kind === 'writing' ? 'Part I Writing' : g.kind === 'translation' ? 'Part IV Translation' : c.exam.title
      if (c.exam.cet !== lvl || c.exam.title !== title) chapters.set(id, { ...c, exam: { ...c.exam, cet: lvl, title } })
    }
    // 排序：年 → 月 → 第几套 → 卷子顺序；认不出的章放最后、原顺序
    const ids = [...new Set(order)].filter(id => chapters.has(id))
    const rank = (id: string) => {
      const g = cetGroup(chapters.get(id)!.title)
      if (!g) return [9999, 99, 99, 99]
      const [y, m, , n] = g.key.split('-').map(x => +x || 0)
      return [y, m, n, CET_PART_ORDER.indexOf(g.part)]
    }
    ids.sort((a, b) => { const A = rank(a), B = rank(b); for (let k = 0; k < 4; k++) if (A[k] !== B[k]) return A[k] - B[k]; return 0 })
    const old = new Map(articles.map(a => [a.id, a]))
    for (const id of ids) {
      const c = { ...chapters.get(id)!, partOfBook: book.id, groupId: book.groupId } as T
      const o = old.get(id)
      if (!o || o.title !== c.title || o.partOfBook !== c.partOfBook || o.groupId !== c.groupId || o.exam !== c.exam || o.sentences !== c.sentences) plan.save.push(c)
    }
    const hasNotes = ids.some(id => notes.get(id))
    const nextBook = { ...book, chapterIds: ids, ...(hasNotes ? { chapterNotes: ids.map(id => notes.get(id) || '') } : {}) } as T
    if (!coll || (coll.chapterIds || []).join() !== ids.join() || !coll.cetCollection) plan.save.push(nextBook)
  }
  return plan
}

/**
 * 带标题层级的 Word 文档 → 一本书。
 *
 * 雅思口语、作文这类自己整理的资料：标题 1 是书名，往下好几层（Part1 → 必考题 → 你住的地方 → 每道题），
 * 正文是英文答案、「核心语块：xx（中文）、yy（中文）」、「词伙 — 中文」、模板的英文一行 + 中文一行。
 *
 * 拆法：
 *  - 标题建成树。一个节点整棵子树不长（CHAPTER_LIMIT 字以内），或者下面没有子标题，它就是一章；
 *    太长就往下拆，它自己变成目录里的一层（章节的 tocPath）。
 *  - 一章里面更深的标题留在正文里（句子带 head 级别），同时记进这一章的 chapters，
 *    导航栏的目录在当前章下面列出来，点了跳过去 —— 和腾讯文档的大纲一样。
 *  - 正文逐行认：词伙一条一句（英文 / 中文分开放，正好拿来看中文默写英文），
 *    英文一行后面紧跟中文一行的配成一句，英文段落照常分句，中文说明单独一行。
 *
 * 全是规则，不调 AI。node 里可以直接跑（tests/outlineBook.check.ts）。
 */
import type { ArticleSentence, ArticleChapter } from '../types/Article'
import { splitEnglishSentences } from './textSplit.ts'
import { pairParagraph } from './sentencePair.ts'
import { alignWords } from './wordAlign.ts'
import type { AlignOp } from './studyRecords'

/** 一章的正文不超过这么多字就不再往下拆（口语一个话题、作文一组词伙都在这个量级） */
export const CHAPTER_LIMIT = 9000

export interface OutlineChapter {
  title: string
  /** 这一章在目录里的上级（不含书名），比如 ['Part1', '必考题'] */
  path: string[]
  sentences: ArticleSentence[]
  /** 章内大纲：句号 + 相对级别（1 = 这一章下面的第一层） */
  outline: ArticleChapter[]
  /** 原文（按行），给按段排版、导出用 */
  raw: string
}

export interface OutlineBook {
  title: string
  chapters: OutlineChapter[]
}

interface Node {
  title: string
  level: number
  body: string[]
  children: Node[]
}

const CJK = /[\u4e00-\u9fff]/g
const LATIN = /[A-Za-z]/g
const cjkCount = (t: string) => (t.match(CJK) || []).length
const latinCount = (t: string) => (t.match(LATIN) || []).length

/** 零宽字符、不换行空格、行首的项目符号 */
export function cleanLine(t: string): string {
  return String(t || '')
    .replace(/[\u200b-\u200d\u2060\ufeff]/g, '')
    .replace(/[\u00a0\u3000]/g, ' ')
    .replace(/^\s*(?:[•·▪●◦■□◆◇▶►‣⁃]|[-*+](?=\s))\s*/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function size(n: Node): number {
  return n.body.reduce((k, l) => k + l.length, 0) + n.children.reduce((k, c) => k + c.title.length + size(c), 0)
}

/* ---------- 一行正文 → 句子 ---------- */

/** 小标签：「核心语块：」「Introduction：」这种，后面可以接内容 */
const LABEL = /^((?:核心)?语块|核心词伙|词伙|扩充语料|拓展语料|题干变体|变体|思路|题型|立场|例句|例子|(?:Introduction|Body\s*\d+|Conclusion|Example|Overview|Detail\s*\d+)(?:\s*[（(][^）)]*[）)])?)\s*[：:]\s*(.*)$/i

/** 「翻译：……」放在英文下面那一行，前缀去掉就是这句的译文 */
const ZH_PREFIX = /^(?:翻译|译文|中文)\s*[：:]\s*/

/** 「gain real-life knowledge — 获得生活常识」「improve efficiency --- 提高效率」（破折号、短横一到三个） */
const DASH_PAIR = /^([^\u4e00-\u9fff]*[A-Za-z][^\u4e00-\u9fff]*?)\s+[—–―]{1,3}\s*(.*[\u4e00-\u9fff].*)$|^([^\u4e00-\u9fff]*[A-Za-z][^\u4e00-\u9fff]*?)\s+-{1,3}\s+(.*[\u4e00-\u9fff].*)$/

/** 「farming history（农耕历史）」，括号里得有中文 */
const PAREN_ITEM = /^([^\u4e00-\u9fff（）()]*[A-Za-z][^\u4e00-\u9fff（）()]*?)\s*[（(]([^（）()]*[\u4e00-\u9fff][^（）()]*)[）)]\s*[。.;；]?$/

/** 按顶层的 、；; 和两边带空格的 / 切开（括号里的不切：「升级/改进」） */
function splitTopLevel(t: string): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ''
  const chars = [...t]
  chars.forEach((ch, i) => {
    if (ch === '（' || ch === '(') depth++
    else if ((ch === '）' || ch === ')') && depth > 0) depth--
    const slash = ch === '/' && chars[i - 1] === ' ' && chars[i + 1] === ' '
    if (depth === 0 && (/[、；;]/.test(ch) || slash)) { out.push(cur); cur = ''; return }
    cur += ch
  })
  out.push(cur)
  return out.map(x => x.trim()).filter(Boolean)
}

/** 整行都是「英文（中文）」词伙：拆成一条一条；不是就返回 null */
export function parsePhraseList(t: string): { en: string; zh: string }[] | null {
  const dash = DASH_PAIR.exec(t)
  if (dash) {
    const en = (dash[1] ?? dash[3]).trim()
    const zh = (dash[2] ?? dash[4]).trim()
    if (en && zh) return [{ en, zh }]
  }
  const parts = splitTopLevel(t)
  if (!parts.length) return null
  const items: { en: string; zh: string }[] = []
  for (const p of parts) {
    const m = PAREN_ITEM.exec(p)
    if (!m) { items.length = 0; break }
    items.push({ en: m[1].trim(), zh: m[2].trim() })
  }
  if (items.length) return items
  // 「increase / rise / grow / go up(上升)」：几个同义说法共用一个中文，整行是一条（默写时几个都要写，顺序不限）
  const whole = PAREN_ITEM.exec(t)
  return whole ? [{ en: whole[1].trim(), zh: whole[2].trim() }] : null
}

/**
 * 「中文说明：英文」：表达"有购买欲"：have the desire to buy / be attracted by（被吸引）、代替 cheap：affordable（平价的）。
 * 冒号前要有中文、冒号后去掉（中文注释）后全是英文，才算。看前面写后面：注释并进中文提示里。
 */
export function parseGlossLine(t: string): { en: string; zh: string } | null {
  const m = /^([^：:]{0,24}[\u4e00-\u9fff][^：:]{0,24})[：:]\s*(.+)$/.exec(t)
  if (!m) return null
  const notes = [...m[2].matchAll(/[（(]([^（）()]*[\u4e00-\u9fff][^（）()]*)[）)]?/g)].map(x => x[1].trim()).filter(Boolean)
  const en = m[2]
    .replace(/\s*[（(][^（）()]*[\u4e00-\u9fff][^（）()]*[）)]?/g, '')
    .replace(/\s*\/\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!en || /[\u4e00-\u9fff]/.test(en) || !/[A-Za-z]{2}/.test(en)) return null
  return { en, zh: m[1].trim() + (notes.length ? `（${notes.join('；')}）` : '') }
}

/** 以中文为主的一行（说明、思路、模板的中文那一行） */
function isZhLine(t: string): boolean {
  const c = cjkCount(t)
  return c > 0 && c * 2 >= latinCount(t)
}

/** 能当上一行英文的译文：中文为主，不是注释、标签、词伙 */
function isPairableZh(t: string): boolean {
  if (ZH_PREFIX.test(t)) return true
  if (!isZhLine(t)) return false
  if (/^[（(]?\s*注[：:]/.test(t)) return false
  if (LABEL.test(t)) return false
  if (parsePhraseList(t)) return false
  return true
}

function labelRow(text: string): ArticleSentence {
  return { en: text, zh: text, label: true, noAlign: true, para: true }
}

function phraseRows(items: { en: string; zh: string }[]): ArticleSentence[] {
  return items.map(x => ({ en: x.en, zh: x.zh, para: true, recall: true }))
}

/** 英文段落：照常分句，第一句标自然段 */
function englishRows(t: string): ArticleSentence[] {
  const parts = splitEnglishSentences(t)
  return (parts.length ? parts : [t]).map((en, i) => ({ en, zh: '', ...(i === 0 ? { para: true } : {}) }))
}

/** 一行英文 + 它的中文：能按句对开就一句一条，否则整段一条。都能默写 */
function pairedRows(en: string, zh: string): ArticleSentence[] {
  const parts = splitEnglishSentences(en)
  const pairs = parts.length > 1 ? pairParagraph(parts, zh) : null
  if (!pairs || pairs.length < 2) return [{ en, zh, para: true, recall: true }]
  return pairs.map((p, k) => ({ en: p.en, zh: p.zh, recall: true, ...(k === 0 ? { para: true } : {}) }))
}

/**
 * 一段正文（同一个标题下的几行）→ 句子。
 * 要看下一行（英文模板后面跟的中文那行），所以整段一起处理。
 */
export function bodyRows(lines: string[]): ArticleSentence[] {
  const src = lines.map(cleanLine).filter(Boolean)
  const out: ArticleSentence[] = []
  for (let i = 0; i < src.length; i++) {
    let t = src[i]
    const lab = LABEL.exec(t)
    if (lab) {
      out.push(labelRow(lab[1].replace(/\s+/g, ' ')))
      t = lab[2].trim()
      if (!t) continue
    }
    const phrases = parsePhraseList(t)
    if (phrases) { out.push(...phraseRows(phrases)); continue }
    const gloss = parseGlossLine(t)
    if (gloss) { out.push(...phraseRows([gloss])); continue }
    if (isZhLine(t) || ZH_PREFIX.test(t)) { out.push({ en: '', zh: t, para: true, noAlign: true }); continue }
    // 英文一行 + 紧跟着中文一行：模板、例句、范文段落这类逐行对照的（「Introduction：英文」这种标签同行的也算）
    // 好几句的范文段落按句对开（一句英文配一句中文，看着中文一句句默写）；对不齐才整段配一条
    const next = src[i + 1]
    if (next && isPairableZh(next)) {
      out.push(...pairedRows(t, next.replace(ZH_PREFIX, '')))
      i++
      continue
    }
    out.push(...englishRows(t))
  }
  return out
}

/**
 * 已经导入的文章按新规则补认词伙（打开文章时跑，不用重新导入）。
 *
 * 只做「一行变一行」：认出来正好是一条的，原地拆出中文、标成能默写；
 * 要拆成好几条、要和下一行合并的不动 —— 句号一变，划线、笔记、默写草稿就对不上了。
 * 没有可改的返回 null。
 */
export function upgradeSentences(sentences: ArticleSentence[]): ArticleSentence[] | null {
  let changed = false
  const out = sentences.map(s => {
    if (s.recall || s.head || s.label) return s
    const en = (s.en || '').trim()
    const zh = (s.zh || '').trim()
    // 只有一边有字的行才可能是没认出来的词伙
    const t = en && !zh ? en : !en && zh ? zh : ''
    if (!t) return s
    const list = parsePhraseList(t)
    const one = list?.length === 1 ? list[0] : list ? null : parseGlossLine(t)
    if (!one) return s
    changed = true
    const { noAlign: _drop, ...rest } = s
    return { ...rest, en: one.en, zh: one.zh, recall: true }
  })
  return changed ? out : null
}

/**
 * 旧句号 → 新句号：一行可能拆成几行、几行也可能并成一行。
 * 每一段写明旧句子里 [from, end) 这几个字落到新句子 to 的第 at 个字起（划线按它挪）。
 * 被并掉的中文行没有字，给一段空的，指向它并进去的那一组。
 */
export interface RowSpan { to: number; from: number; end: number; at: number }
export type RowMap = RowSpan[][]

const plainEn = (s: ArticleSentence) =>
  !s.head && !s.label && !s.recall && !!s.en?.trim() && !s.zh?.trim() && !cjkCount(s.en)
const plainZh = (s: ArticleSentence) =>
  !s.head && !s.label && !s.recall && !s.en?.trim() && !!s.zh?.trim() && isPairableZh(s.zh.trim())

/**
 * 已导入的文章按新规则重排（会挪句号，所以单独一步，调用方按返回的 map 把划线、默写、笔记、大纲一起挪）：
 *  - 英文一段被拆成几句、中文一整段单独一行的（范文「Introduction：英文」以前就是这样导进来的）：
 *    中文按句对到英文句上，一句英文配一句中文、能默写；对不齐就整段并成一条。
 *  - 整段配成一条的范文：按句对开。
 *  - 「a --- 中」下一行「b --- 中」被当成英文 + 译文配成一条的：拆回两条词伙。
 *  - 一行里有几条「英文（中文）」的（handy（顺手的） / jot down（随手记下））：拆成几条。
 * 没有可改的返回 null。
 */
export function restructureSentences(sentences: ArticleSentence[]): { sentences: ArticleSentence[]; map: RowMap } | null {
  const out: ArticleSentence[] = []
  const map: RowMap = sentences.map(() => [])
  let changed = false
  const keep = (i: number) => {
    map[i] = [{ to: out.length, from: 0, end: (sentences[i].en || '').length, at: 0 }]
    out.push(sentences[i])
  }
  /** 一行拆成几行：每一行的英文在旧英文里按顺序找位置，找不到的（英文来自旧的中文那一栏）不挪划线 */
  const split = (i: number, rows: ArticleSentence[]) => {
    const src = sentences[i].en || ''
    let cur = 0
    map[i] = rows.map(r => {
      const p = r.en ? src.indexOf(r.en, cur) : -1
      if (p >= 0) cur = p + r.en.length
      const span = { to: out.length, from: p >= 0 ? p : 0, end: p >= 0 ? p + r.en.length : 0, at: 0 }
      out.push(r)
      return span
    })
    changed = true
  }

  for (let i = 0; i < sentences.length; i++) {
    const s = sentences[i]

    // ① 英文按句拆开的一段 + 下一行一整段中文
    if (plainEn(s)) {
      let j = i
      while (j + 1 < sentences.length && plainEn(sentences[j + 1]) && !sentences[j + 1].para) j++
      const z = sentences[j + 1]
      if (z && plainZh(z)) {
        const ens = sentences.slice(i, j + 1).map(x => x.en.trim())
        const pairs = pairParagraph(ens, z.zh.trim().replace(ZH_PREFIX, '')) ||
          [{ en: ens.join(' '), zh: z.zh.trim().replace(ZH_PREFIX, ''), from: 0, to: ens.length }]
        pairs.forEach((p, k) => {
          let at = 0
          for (let r = p.from; r < p.to; r++) {
            const en = sentences[i + r].en
            const off = p.en.indexOf(en.trim(), at)
            map[i + r] = [{ to: out.length, from: 0, end: en.length, at: off >= 0 ? off : 0 }]
            if (off >= 0) at = off + en.trim().length
          }
          const { noAlign: _n, para: _p, ...base } = sentences[i + p.from]
          out.push({ ...base, en: p.en, zh: p.zh, recall: true, ...(k === 0 && sentences[i].para ? { para: true } : {}) })
        })
        // 中文那一行并进去了：指向这一组最后一句
        map[j + 1] = [{ to: out.length - 1, from: 0, end: 0, at: 0 }]
        changed = true
        i = j + 1
        continue
      }
    }

    // ② 「a --- 中」+「b --- 中」被配成了一条：英文那栏里有中文、两栏各自是词伙
    if (s.recall && !s.head && !s.label && cjkCount(s.en || '')) {
      const a = parsePhraseList(s.en.trim())
      const b = parsePhraseList((s.zh || '').trim()) || (parseGlossLine((s.zh || '').trim()) ? [parseGlossLine(s.zh.trim())!] : null)
      if (a && b) {
        split(i, [...a, ...b].map((x, k) => ({ en: x.en, zh: x.zh, recall: true, ...(k === 0 && s.para ? { para: true } : {}) })))
        continue
      }
    }

    // ③ 一行里好几条「英文（中文）」：拆成一条条
    if (!s.recall && !s.head && !s.label) {
      const en = (s.en || '').trim()
      const zh = (s.zh || '').trim()
      const t = en && !zh ? en : !en && zh ? zh : ''
      const list = t ? parsePhraseList(t) : null
      if (list && list.length > 1) {
        split(i, list.map((x, k) => ({ en: x.en, zh: x.zh, recall: true, ...(k === 0 && s.para ? { para: true } : {}) })))
        continue
      }
    }

    // ④ 整段配成一条的范文：按句对开
    if (s.recall && !s.head && !s.label && !cjkCount(s.en || '') && s.zh?.trim()) {
      const parts = splitEnglishSentences(s.en)
      const pairs = parts.length > 1 ? pairParagraph(parts, s.zh.trim()) : null
      if (pairs && pairs.length > 1) {
        const { noAlign: _n, para: _p, ...base } = s
        split(i, pairs.map((p, k) => ({ ...base, en: p.en, zh: p.zh, recall: true, ...(k === 0 && s.para ? { para: true } : {}) })))
        continue
      }
    }

    keep(i)
  }
  return changed ? { sentences: out, map } : null
}

/* ---------- 标题树 ---------- */

export interface SrcLine { text: string; level: number }

function buildTree(lines: SrcLine[]): Node {
  const root: Node = { title: '', level: 0, body: [], children: [] }
  const stack: Node[] = [root]
  for (const l of lines) {
    const text = cleanLine(l.text)
    if (l.level > 0) {
      if (!text) continue
      while (stack.length > 1 && stack[stack.length - 1].level >= l.level) stack.pop()
      const n: Node = { title: text, level: l.level, body: [], children: [] }
      stack[stack.length - 1].children.push(n)
      stack.push(n)
    } else if (text) {
      stack[stack.length - 1].body.push(l.text)
    }
  }
  return root
}

function chapterOf(n: Node, path: string[], withChildren: boolean): OutlineChapter {
  const sentences: ArticleSentence[] = []
  const outline: ArticleChapter[] = []
  const raw: string[] = [...n.body]
  sentences.push(...bodyRows(n.body))
  const walk = (c: Node, depth: number) => {
    outline.push({ title: c.title, sentenceIndex: sentences.length, level: depth })
    sentences.push({ en: c.title, zh: cjkCount(c.title) ? c.title : '', head: depth, noAlign: true, para: true })
    raw.push('', c.title, '', ...c.body)
    const rows = bodyRows(c.body)
    if (rows.length) rows[0] = { ...rows[0], para: true }
    sentences.push(...rows)
    for (const k of c.children) walk(k, depth + 1)
  }
  if (withChildren) for (const c of n.children) walk(c, 1)
  return { title: n.title, path, sentences, outline, raw: raw.join('\n') }
}

/**
 * 再导入同一份文档时照旧书的拆法（见 outlineMerge.hintsFrom）：键是「目录路径 › 标题」。
 * split：旧书里拆开了的节点；whole：旧书里整章的节点。都没有的按长度定。
 */
export interface OutlineHints { whole: Set<string>; split: Set<string> }

/**
 * 标题树切章。
 * 根下只有一个最高级标题、正文都在它下面：它是书名，不占目录的一层。
 */
export function buildOutlineBook(lines: SrcLine[], fallbackTitle: string, limit = CHAPTER_LIMIT, hints?: OutlineHints): OutlineBook | null {
  const headCount = lines.filter(l => l.level > 0 && cleanLine(l.text)).length
  if (headCount < 3) return null
  let root = buildTree(lines)
  let title = fallbackTitle
  if (root.children.length === 1 && !root.body.some(l => cleanLine(l))) {
    title = root.children[0].title || fallbackTitle
    root = root.children[0]
  }
  const chapters: OutlineChapter[] = []
  if (root.body.some(l => cleanLine(l))) chapters.push({ ...chapterOf({ ...root, children: [] }, [], false), title: '前言' })

  const visit = (n: Node, path: string[]) => {
    const empty = !n.body.some(l => cleanLine(l))
    if (!n.children.length) {
      if (!empty) chapters.push(chapterOf(n, path, false))
      return
    }
    const key = [...path, n.title].join(' › ')
    const whole = hints?.split.has(key) ? false : hints?.whole.has(key) ? true : size(n) <= limit
    if (whole) { chapters.push(chapterOf(n, path, true)); return }
    // 太长：它自己成为目录里的一层；标题下面直接跟着的正文单成一章
    if (!empty) chapters.push(chapterOf({ ...n, children: [] }, path, false))
    for (const c of n.children) visit(c, [...path, n.title])
  }
  for (const c of root.children) visit(c, [])
  if (!chapters.length) return null
  return { title, chapters }
}

/* ---------- 默写判分 ---------- */

export interface RecallResult {
  /** 完全对（大小写、标点、引号写法不算错） */
  ok: boolean
  /** 只差拼写（每个词都对上了，有的拼错一两个字母） */
  close: boolean
  ops: AlignOp[]
}

/** 填空的横线、省略号不参与比对 */
function stripBlanks(t: string): string {
  return t.replace(/_{2,}|…+|\.{3,}/g, ' ').replace(/\s+/g, ' ').trim()
}

/** 「increase / rise / grow」：斜杠隔开的几个同义说法（句式模板里的斜杠也一样处理） */
const ALT = /\s\/|\/\s/

/**
 * 同义说法的默写：几个都要写，顺序不限，用 / , ; 、 隔开都行。
 * 每个说法找一段写得最像的：全对是 ok，只拼错是 typo，没找到是 miss；多写的标 extra。
 */
function judgeAlternatives(answer: string, typed: string): RecallResult {
  const alts = answer.split(/\s*\/\s*/).map(stripBlanks).filter(Boolean)
  const parts = typed.split(/\s*[\/,;，；、]\s*/).map(stripBlanks).filter(Boolean)
  const used = new Set<number>()
  const ops: AlignOp[] = []
  for (const alt of alts) {
    let best = -1
    let kind: 'ok' | 'typo' | '' = ''
    parts.forEach((p, k) => {
      if (used.has(k) || kind === 'ok') return
      const o = alignWords(alt, p)
      if (o.every(x => x.kind === 'ok')) { best = k; kind = 'ok' }
      else if (!kind && o.every(x => x.kind === 'ok' || x.kind === 'typo')) { best = k; kind = 'typo' }
    })
    if (best >= 0 && kind) { used.add(best); ops.push({ kind, src: alt, typed: parts[best] }) }
    else ops.push({ kind: 'miss', src: alt })
  }
  parts.forEach((p, k) => { if (!used.has(k)) ops.push({ kind: 'extra', typed: p }) })
  const ok = ops.length > 0 && ops.every(o => o.kind === 'ok')
  const close = !ok && ops.length > 0 && ops.every(o => o.kind === 'ok' || o.kind === 'typo')
  return { ok, close, ops }
}

export function judgeRecall(answer: string, typed: string): RecallResult {
  if (ALT.test(answer)) return judgeAlternatives(answer, typed)
  const ops = alignWords(stripBlanks(answer), stripBlanks(typed))
  const ok = ops.length > 0 && ops.every(o => o.kind === 'ok')
  const close = !ok && ops.length > 0 && ops.every(o => o.kind === 'ok' || o.kind === 'typo')
  return { ok, close, ops }
}

const baseRecallable = (s: ArticleSentence) =>
  !!s.en?.trim() && !!s.zh?.trim() && !s.head && !s.label && /[A-Za-z]{2}/.test(s.en) && s.en.trim() !== s.zh.trim()

/** 导入时标了能默写的（词伙、英文一行配中文一行） */
export function isRecallable(s: ArticleSentence): boolean {
  return !!s.recall && baseRecallable(s)
}

/**
 * 一篇里哪些句子能默写：导入时标过的；没标过的文章，整篇大多是短语对照（词表那种）就按短语算。
 * 普通的中英对照文章不算 —— 关掉英文只是想看中文，不该冒出一排输入框。
 */
export function recallIndexes(sentences: ArticleSentence[]): Set<number> {
  const out = new Set<number>()
  sentences.forEach((s, i) => { if (isRecallable(s)) out.add(i) })
  if (out.size) return out
  const rows = sentences.map((s, i) => [s, i] as const).filter(([s]) => !s.head && !s.label && s.en?.trim())
  const short = rows.filter(([s]) => baseRecallable(s) && s.en.trim().split(/\s+/).length <= 6 && !/[.!?]$/.test(s.en.trim()))
  if (rows.length >= 4 && short.length >= rows.length * 0.7) for (const [, i] of short) out.add(i)
  return out
}

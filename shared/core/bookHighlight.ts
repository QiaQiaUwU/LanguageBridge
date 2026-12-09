/**
 * 全书同色荧光：一本书里亲手涂过荧光的单词、短语、句型，书里其他地方出现的也用同一个颜色标出来。
 *
 * 2026-12-06 用户：「荧光标记的无论是单词还是短语句型，这本书之内全篇都用同样颜色标注出来，其他的书就不触发」
 *   - 原来只有「单个单词、当前这一章」会跟着染；短语（one of）、句型（so … that）都不跟，别的章也不跟。
 *   - 句子下面的画线（直线 / 双线 / 波浪线）不跟着标 —— 那是给这一句画结构的。
 *   - 只在同一本书里：来源只看这本书各章亲手划的荧光，别的书划过的不算。
 *
 * 句型：先涂了前面的词（so / relatively / not only），再在同一句后面涂一个连接用的词（that / than / but also），
 * 两处同色，就合成一个句型「so … that」。全书里同一句中按顺序出现这几段的地方，几段都标上。
 *
 * 只算显示，不往别的章写数据：删掉来源那一条，各处跟着就没了；换颜色，各处跟着变。
 * 这里只有纯函数，阅读页（ReadingAssistant.vue）拿来用。
 */
import type { Article, ArticleMark } from '../types/Article'
import { isBasicWord } from './basicWords.ts'

/*
 * 句型变换（2026-12-06 用户：is an important part of 换成 are / was 也该算同一个；
 * 中间换个 sb、sth，to do 换个动词也是同一个句型）。
 *   - be 动词各种形式算一个（is / are / was / were / be / been / being），have 同理，a / an 同理；
 *     物主代词 his / her / its / their… 算一个（one's）。
 *   - 实词认词形变化：regard / regards / regarded / regarding，part / parts，carry / carried。
 *   - sb / sth / to do 这种中间可以换的：用句型（先涂 enable，再同色涂 to → enable … to），中间是什么都认。
 * 查找用的「键」按这套归一：is an important part of 和 are an important part of 是同一个键、同一个颜色。
 */
const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const BE = new Set(['be', 'is', 'are', 'am', 'was', 'were', 'been', 'being'])
const HAVE = new Set(['have', 'has', 'had', 'having'])
const POSS = new Set(['my', 'your', 'his', 'her', 'its', 'our', 'their', "one's"])
/** 虚词：原样认，不变形（基础词表里还有 part、play 这种实词，它们要认 parts、played） */
const FUNC = new Set(('a an the this that these those some any no every each all both either neither one of to in on at by for from with without into onto upon about above below over under between among through during before after since until till as than and or but nor so yet also only not even too very just ' +
  'it i you he she we they me him us them what which who whom whose where when why how whether if because although though while unless ' +
  'can could will would shall should may might must do does did done there here then such more most less least much many few little other another own same').split(' '))
/** 一个词归成原形（只动实词，基础词原样）。拿不准的（太短、像 class / status）不动 */
export function canonWord(raw: string): string {
  const w = raw.toLowerCase().replace(/[’]/g, "'")
  if (BE.has(w)) return 'be'
  if (HAVE.has(w)) return 'have'
  if (w === 'an') return 'a'
  if (POSS.has(w)) return "one's"
  if (!/^[a-z]+$/.test(w) || FUNC.has(w)) return w
  let c = w
  if (/[^aeiou]ied$/.test(w) && w.length >= 6) c = w.slice(0, -3) + 'y'
  else if (/[^aeiou]ies$/.test(w) && w.length >= 6) c = w.slice(0, -3) + 'y'
  else if (w.endsWith('ing') && w.length - 3 >= 4) c = w.slice(0, -3)
  else if (w.endsWith('ed') && w.length - 2 >= 4) c = w.slice(0, -2)
  else if (/(ch|sh|x|ss|zz)es$/.test(w)) c = w.slice(0, -2)
  else if (w.endsWith('s') && !/(ss|us|is)$/.test(w) && w.length - 1 >= 4) c = w.slice(0, -1)
  // 归一以后还得认得回原词（indeed 削成 inde 就认不出 indeed 了）：认不回来就不动
  return c !== w && !new RegExp(`^${wordRe(c)}$`).test(w) ? w : c
}
/** 归一后的一个词 → 认它各种形式的正则片段 */
function wordRe(c: string): string {
  if (c === 'be') return '(?:be|is|are|am|was|were|been|being)'
  if (c === 'have') return '(?:have|has|had|having)'
  if (c === 'a') return 'an?'
  if (c === "one's") return "(?:my|your|his|her|its|our|their|one['’]s)"
  if (!/^[a-z]+$/.test(c) || FUNC.has(c)) return esc(c).replace(/'/g, "['’]")
  if (/[^aeiou]y$/.test(c)) return `${esc(c.slice(0, -1))}(?:y|ies|ied|ying)`
  const stem = c.endsWith('e') ? c.slice(0, -1) : c
  // become 归成 becom（来自 becoming）也认 become / becomes；regard 认 regards / regarded / regarding
  return `${esc(stem)}(?:e|es|s|ed|d|ing)?`
}

/** 统一成查找用的样子：小写、空白合成一个空格、弯引号换直引号，每个词按上面的规则归一 */
export const hlKey = (text: string) => String(text || '').trim().split(/\s+/).filter(Boolean).map(canonWord).join(' ')

/** 句型的显示名：几段用「 … 」连起来 */
export const patternKeyOf = (parts: string[]) => parts.map(hlKey).join(' … ')

/**
 * 能跟着全书标的单词 / 短语：一到八个英文词。
 * ~~一到四个~~（2026-12-06 用户：is an important part of 这种五个词的也要能当短语涂、全书跟着标）。
 * 收进生词仍然只收四个词以内的（阅读页 isVocabbable），长的只记笔记。
 */
export const isSpreadable = (t: string) => /^[A-Za-z][A-Za-z'’-]*(\s+[A-Za-z][A-Za-z'’-]*){0,7}$/.test(String(t || '').trim())

/** 是连接用的词：that、than、as、but also、to … 每个词都是基础词。涂了它就往前找，看能不能组成句型 */
export function isConnector(text: string): boolean {
  const ws = String(text || '').trim().split(/\s+/).filter(Boolean)
  return ws.length > 0 && ws.length <= 3 && ws.every(w => /^[A-Za-z'’]+$/.test(w) && isBasicWord(w))
}

type MarkLike = Pick<ArticleMark, 'id' | 'text' | 'color' | 'createdAt'> & Partial<ArticleMark>

export interface HlSource {
  key: string
  color: string
  /** 来源在哪一章、哪一条（点了别处的标记要改它） */
  artId: string
  markId: string
  at: string
}
export interface HlPattern extends HlSource {
  parts: string[]
  /** 来源那一组的几条 */
  markIds: string[]
}
export interface BookHlIndex {
  words: Map<string, HlSource>
  patterns: HlPattern[]
}

/**
 * 全书的来源表。只认亲手涂的荧光（自动划上的、画线都不算），基础词单独涂的不算（满篇的 to 不该亮）。
 * 同一个词在几处涂了不同颜色：最后涂（或最后换色）的那个颜色算数。
 */
export function buildBookHlIndex(
  chapters: Pick<Article, 'id' | 'marks'>[],
  isAuto: (m: MarkLike) => boolean
): BookHlIndex {
  const words = new Map<string, HlSource>()
  const pats = new Map<string, HlPattern>()
  const newer = (a: string, b: string) => String(a || '') >= String(b || '')
  for (const c of chapters) {
    const marks = (c.marks || []) as MarkLike[]
    const groups = new Map<string, MarkLike[]>()
    for (const m of marks) {
      if (m.style || isAuto(m)) continue
      const at = String(m.colorAt || m.createdAt || '')
      if (m.group && m.pattern) {
        const g = groups.get(m.group) || []
        g.push(m)
        groups.set(m.group, g)
        continue
      }
      const t = (m.text || '').trim()
      if (!isSpreadable(t) || isBasicWord(t)) continue
      const key = hlKey(t)
      const old = words.get(key)
      if (!old || newer(at, old.at)) words.set(key, { key, color: m.color || 'sand', artId: c.id, markId: m.id, at })
    }
    for (const g of groups.values()) {
      const parts = g
        .slice()
        .sort((a, b) => (a.sentIdx ?? 0) - (b.sentIdx ?? 0) || (a.localStart ?? 0) - (b.localStart ?? 0))
        .map(m => hlKey(m.text))
      if (parts.length < 2 || parts.some(p => !p)) continue
      const key = parts.join(' … ')
      const at = g.reduce((x, m) => (String(m.colorAt || m.createdAt || '') > x ? String(m.colorAt || m.createdAt || '') : x), '')
      const old = pats.get(key)
      if (!old || newer(at, old.at)) {
        pats.set(key, { key, parts, color: g[g.length - 1].color || 'sand', artId: c.id, markId: g[0].id, markIds: g.map(m => m.id), at })
      }
    }
  }
  // 长句型先配：not only … but also 先于 only … also
  const patterns = [...pats.values()].sort((a, b) => b.parts.join(' ').length - a.parts.join(' ').length)
  return { words, patterns }
}

/** 一个词 / 短语的正则：两头是词界，中间的空白随便几个，' 和 ’ 都认 */
const reCache = new Map<string, RegExp>()
/** 键（已经归一过）里每个词都换成认各种形式的片段 */
const keyRe = (key: string) => {
  let re = reCache.get(key)
  if (!re) {
    // 一本书几百个词、每句都要配一遍：正则建一次就留着（用之前把 lastIndex 归零）
    re = new RegExp(`(?<![A-Za-z'’-])${key.split(' ').map(wordRe).join('\\s+')}(?![A-Za-z'’-])`, 'gi')
    if (reCache.size > 5000) reCache.clear()
    reCache.set(key, re)
  }
  re.lastIndex = 0
  return re
}

/** 句子里这个词 / 短语出现的每一处 */
export function findKeyHits(text: string, key: string): [number, number][] {
  const out: [number, number][] = []
  if (!key) return out
  const re = keyRe(key)
  for (let m = re.exec(text); m; m = re.exec(text)) {
    out.push([m.index, m.index + m[0].length])
    if (m[0].length === 0) re.lastIndex++
  }
  return out
}

/**
 * 句子里句型出现的每一处：第一段出现后，往后找最近的第二段、第三段……（同一句里），几段之间至少隔一个字。
 * 返回每一处各段的位置。
 */
export function findPatternHits(text: string, parts: string[]): [number, number][][] {
  const out: [number, number][][] = []
  if (parts.length < 2) return out
  const first = findKeyHits(text, parts[0])
  let from = 0
  for (const [s, e] of first) {
    if (s < from) continue
    const spans: [number, number][] = [[s, e]]
    let cur = e
    let okAll = true
    for (const p of parts.slice(1)) {
      const re = keyRe(p)
      re.lastIndex = cur
      let hit: RegExpExecArray | null = null
      for (let m = re.exec(text); m; m = re.exec(text)) {
        if (/\S/.test(text.slice(cur, m.index))) { hit = m; break }
      }
      if (!hit) { okAll = false; break }
      spans.push([hit.index, hit.index + hit[0].length])
      cur = hit.index + hit[0].length
    }
    if (!okAll) break   // 后面几处的第一段更靠后，更配不上
    out.push(spans)
    from = cur
  }
  return out
}

export interface SpreadHit {
  start: number
  end: number
  color: string
  /** 来自哪个词 / 句型（hlKey 或 patternKeyOf） */
  key: string
  source: HlSource
  /** 句型这一处的几段里的第几段 */
  part?: number
  /** 这一处从哪开始（句型是第一段的起点）：同一处的几段共用，「单独去掉这一处」按它记 */
  anchor: number
}

/**
 * 这一句要跟着标的地方。taken 是这一句已经有荧光的位置（盖住的就不再标）；
 * skip 是这一章里单独去掉的那几处（key@句号:起点）。
 */
export function spreadHitsForSentence(
  text: string,
  sentIdx: number,
  index: BookHlIndex,
  taken: [number, number][],
  skip: Set<string> = new Set()
): SpreadHit[] {
  const out: SpreadHit[] = []
  if (!text || !/[A-Za-z]/.test(text)) return out
  const used = taken.slice()
  const free = (s: number, e: number) => !used.some(([a, b]) => s < b && e > a)
  for (const p of index.patterns) {
    for (const spans of findPatternHits(text, p.parts)) {
      // 已经亲手涂过这几段（来源本身）也算 —— 只要有一段被别的荧光占着就跳过整处，免得只标半个句型
      if (spans.some(([s, e]) => !free(s, e))) continue
      if (skip.has(`${p.key}@${sentIdx}:${spans[0][0]}`)) continue
      spans.forEach(([s, e], k) => { used.push([s, e]); out.push({ start: s, end: e, color: p.color, key: p.key, source: p, part: k, anchor: spans[0][0] }) })
    }
  }
  if (index.words.size) {
    // 长的先配：relatively stable 先于 stable
    const keys = [...index.words.keys()].sort((a, b) => b.length - a.length)
    for (const k of keys) {
      const src = index.words.get(k)!
      for (const [s, e] of findKeyHits(text, k)) {
        if (!free(s, e) || skip.has(`${k}@${sentIdx}:${s}`)) continue
        used.push([s, e])
        out.push({ start: s, end: e, color: src.color, key: k, source: src, anchor: s })
      }
    }
  }
  return out.sort((a, b) => a.start - b.start)
}

/**
 * 新涂了一段荧光：要不要和这一句前面涂过的合成句型。
 * 条件：新涂的是连接词（that / than / but also…），同一句前面有同色的亲手荧光，中间隔着字。
 * 前面那条已经是句型的一段，就接在那个句型后面。返回要合成的几条（按顺序，含新的那条），合不成返回 null。
 */
export function patternPartsFor(
  marks: MarkLike[],
  fresh: MarkLike,
  isAuto: (m: MarkLike) => boolean,
  sentText: string
): MarkLike[] | null {
  if (fresh.style || fresh.sentIdx == null || fresh.sentIdx < 0 || !isConnector(fresh.text)) return null
  const fs = fresh.localStart ?? -1
  if (fs < 0) return null
  const before = marks
    .filter(m => m.id !== fresh.id && !m.style && !isAuto(m) && m.sentIdx === fresh.sentIdx && m.color === fresh.color && (m.localEnd ?? 0) <= fs)
    .sort((a, b) => (b.localEnd ?? 0) - (a.localEnd ?? 0))
  const prev = before[0]
  if (!prev || !/[A-Za-z0-9]/.test(sentText.slice(prev.localEnd ?? 0, fs))) return null
  const group = prev.group ? marks.filter(m => m.group === prev.group) : [prev]
  return [...group.sort((a, b) => (a.localStart ?? 0) - (b.localStart ?? 0)), fresh]
}

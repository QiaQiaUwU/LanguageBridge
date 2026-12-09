/**
 * 造句练习：拿学过的词伙造句。
 *
 * 单独的一个练习（页面 SentenceMaking.vue，界面参考逐句听写）。
 * 词伙按文档里的小标题勾（「核心词伙 › 1. 教育作用/目的」「2. 免费大学」……，可以跨章多选），
 * AI 用这些词伙出一句句短句：只给中文，该用哪个词伙要自己想起来（提交后才亮出来），人写英文。
 * 不考词伙本身怎么拼 —— 那是正文里关掉英文的默写。
 * 做完之后，没写对的一次性交给 AI 批改：意思对、语法对、词伙用对就算对（不要求和参考一字不差），
 * 不对的讲清楚错在哪、给一句改好的。
 *
 * 这里只有纯逻辑；调 AI 的函数由页面把 askAi / extractJson 传进来，node 里可以直接测（tests/sentenceMaking.check.ts）。
 */
import type { Article } from '../types/Article'
import { alignWords, scoreOps } from './wordAlign.ts'
import { recallIndexes } from './outlineBook.ts'
import type { AlignOp } from './studyRecords'

/**
 * 一道题：中文、参考英文、要用上的词伙。
 * 出过的题进题库（存在词伙所在那一章的 article.makeBank），下次勾到同一个小标题直接拿来用，不再调 AI。
 */
export interface MakeItem {
  zh: string
  en: string
  uses: string[]
  /** 用到的词伙在哪：「文章 id:句号」。按它判断这道题属于哪个小标题 */
  at: string[]
  /** 做过几次 */
  done?: number
  /** 上一次做对没有（AI 批改说可以的也算对） */
  ok?: boolean
}

export interface Phrase {
  en: string
  zh: string
  /** 「文章 id:句号」 */
  at?: string
}

/** 勾词伙用的一行：一章，或章里的一个小标题 */
export interface PhraseSection {
  /** 「文章 id:小标题句号」，整章是 -1 */
  key: string
  articleId: string
  sentenceIndex: number
  title: string
  /** 0 = 章，1 起 = 章里的小标题层级 */
  depth: number
  /** 这一段里有几条词伙 */
  count: number
}

const hasCjk = (t: string) => /[\u4e00-\u9fff]/.test(t)

/** 大纲里一个小标题管到哪：到下一个同级或更高级的小标题为止 */
export function sectionRange(a: Pick<Article, 'sentences' | 'chapters'>, section: number): [number, number] {
  const n = a.sentences.length
  if (section < 0) return [0, n]
  const list = a.chapters || []
  const k = list.findIndex(c => c.sentenceIndex === section)
  if (k < 0) return [0, n]
  const lv = list[k].level || 1
  const next = list.slice(k + 1).find(c => (c.level || 1) <= lv)
  return [section, next ? next.sentenceIndex : n]
}

/** 一段里的词伙：能默写的短条目（整段的范文、模板句不算） */
export function phrasesIn(a: Pick<Article, 'id' | 'sentences'>, from = 0, to = a.sentences.length): Phrase[] {
  const rec = recallIndexes(a.sentences)
  const out: Phrase[] = []
  for (let i = from; i < to; i++) {
    const s = a.sentences[i]
    if (!rec.has(i)) continue
    const en = s.en.trim()
    if (en.split(/\s+/).length > 8 || /[.!?]$/.test(en)) continue
    out.push({ en, zh: s.zh.trim(), at: `${a.id}:${i}` })
  }
  return out
}

/**
 * 勾词伙的列表：每一章一行，下面是这一章里有词伙的小标题（没词伙的不列，比如母题那些范文）。
 */
export function phraseSections(chapters: Article[]): PhraseSection[] {
  const out: PhraseSection[] = []
  for (const a of chapters) {
    const total = phrasesIn(a).length
    if (!total) continue
    out.push({ key: `${a.id}:-1`, articleId: a.id, sentenceIndex: -1, title: a.title, depth: 0, count: total })
    for (const c of a.chapters || []) {
      const [from, to] = sectionRange(a, c.sentenceIndex)
      const count = phrasesIn(a, from, to).length
      if (count) out.push({ key: `${a.id}:${c.sentenceIndex}`, articleId: a.id, sentenceIndex: c.sentenceIndex, title: c.title, depth: c.level || 1, count })
    }
  }
  return out
}

/** 勾了的小标题 → 词伙（去重；上下级都勾了也只算一次） */
const splitKey = (key: string): [string, number] => [key.slice(0, key.lastIndexOf(':')), Number(key.slice(key.lastIndexOf(':') + 1))]

export function pickPhrases(chapters: Article[], picks: string[]): Phrase[] {
  const seen = new Set<string>()
  const out: Phrase[] = []
  for (const key of picks) {
    const [id, si] = splitKey(key)
    const a = chapters.find(c => c.id === id)
    if (!a) continue
    const [from, to] = sectionRange(a, si)
    for (const p of phrasesIn(a, from, to)) {
      const k = p.en.toLowerCase()
      if (seen.has(k)) continue
      seen.add(k)
      out.push(p)
    }
  }
  return out
}

/* ---------- 难度 ---------- */

/**
 * 造句难度：一级一级往上加句子结构。每轮结算（有批改按批改后的分）做得好升一级、错得多降一级（见 nextLevel）。
 * 出题时把这一级要练的结构写进提示词；批改时参考句里有学生没用上的结构，会单独讲。
 */
export const MAKE_LEVELS = [
  { n: 1, name: '简单句', rule: '简单句（主谓宾、主系表，可以带情态动词 can / should / must），每句 8~15 个词' },
  { n: 2, name: '并列与简单复合句', rule: '并列句和简单的复合句（and / but / so / because / when / if 连接），每句 10~18 个词' },
  { n: 3, name: '定语从句与非谓语', rule: '大部分句子带一个定语从句（who / which / that）或状语从句（although / unless / so that），或用不定式、动名词作主语宾语，每句 12~22 个词' },
  { n: 4, name: '名词性从句与分词', rule: '大部分句子带名词性从句（what / whether / that / how 引导的主语、宾语从句）、分词短语作状语或定语，或比较结构，每句 15~25 个词' },
  { n: 5, name: '复合长句', rule: '雅思 7 分以上的长句：多重从句嵌套、让步与对比（while / whereas / not only…but also）、强调句、倒装或虚拟语气，每句 18~30 个词' }
] as const

export function levelInfo(n: number) {
  return MAKE_LEVELS[Math.max(1, Math.min(MAKE_LEVELS.length, Math.round(n))) - 1]
}

/**
 * 这一轮 → 下一轮的难度。能升也能降：
 * 平均分 65 以下，或者一半以上的题没写对，降一级（错得多就退回去练稳）；
 * 平均分 85 以上、而且没写对的不超过三成，才升一级；其余不变。
 * wrongRatio：错题占几成（0~1）。错题是低于 80 分的 —— 词伙用错、语法错、句子不完整这类实质性的错；
 * 只拼错一两个字母（90、95 分）不算，否则一轮里稍有笔误就被降级。跳过的算 0 分。
 */
export function nextLevel(level: number, roundScore: number, wrongRatio = 0): number {
  const cur = levelInfo(level).n
  if (roundScore < 65 || wrongRatio >= 0.5) return Math.max(1, cur - 1)
  if (roundScore >= 85 && wrongRatio <= 0.3) return Math.min(MAKE_LEVELS.length, cur + 1)
  return cur
}

/* ---------- 出题 ---------- */

/** 词伙最多带 120 条，避免请求太长 */
export function buildMakePrompt(phrases: Phrase[], words: string[], n: number, level = 1): string {
  const list = phrases.slice(0, 120)
  const lv = levelInfo(level)
  return `你是雅思写作老师，给学生出造句题，练他学过的词伙。

【学过的词伙】
${list.map(p => `${p.en} / ${p.zh}`).join('\n')}
${words.length ? `\n【阅读里划线的单词】\n${words.join(', ')}\n` : ''}
出 ${n} 道题，每道是一句话：
- 每句用上 1~2 个上面的词伙（原样或按时态、单复数变形），不同的句子尽量用不同的词伙${list.length > n * 2 ? '，从里面挑最常用、最值得练的' : '，尽量都用到'}
- 难度第 ${lv.n} 级（共 ${MAKE_LEVELS.length} 级，${lv.name}）：${lv.rule}；是雅思大作文里会写的那种句子，可以带 This is because / Therefore / For example / As a result 这类连接
- 中文里用词伙表给的那个中文说法：做题时不告诉学生该用哪个词伙，他要看中文自己想起来
- 给中文（学生看着它写英文）、参考英文、这句用到的词伙（uses，写词伙表里的原文）

只返回 JSON，不要 markdown 代码块：
{"items":[{"zh":"...","en":"...","uses":["..."]}]}`
}

const words = (t: string) => t.toLowerCase().replace(/[^a-z' ]/g, ' ').split(/\s+/).filter(w => w.length > 2)
/**
 * 这句用的是哪条词伙：先按 AI 给的 uses 原文对；对不上就看词伙是不是原样出现在句子里；
 * 再不行按词重合（时态、单复数变了也能认出来：maintain social order ↔ maintained social order）。
 */
export function locateUses(uses: string[], en: string, phrases: Phrase[]): Phrase[] {
  const low = en.toLowerCase()
  const hit = new Map<string, Phrase>()
  const byText = new Map(phrases.map(p => [p.en.toLowerCase(), p]))
  for (const u of uses) { const p = byText.get(u.toLowerCase()); if (p) hit.set(p.en, p) }
  if (!hit.size) for (const p of phrases) if (low.includes(p.en.toLowerCase())) hit.set(p.en, p)
  if (!hit.size) {
    // 两边都去掉常见词尾再比：obeyed ↔ obey、laws ↔ law
    const stem = (w: string) => w.replace(/(ing|ed|es|s)$/, '')
    const sw = new Set(words(en).map(stem))
    for (const p of phrases) {
      const pw = words(p.en).map(stem)
      if (pw.length && pw.filter(w => sw.has(w)).length / pw.length >= 0.75) hit.set(p.en, p)
    }
  }
  return [...hit.values()]
}

export function parseMakeSet(data: any, phrases: Phrase[] = []): MakeItem[] {
  const arr = Array.isArray(data) ? data : Array.isArray(data?.items) ? data.items : Array.isArray(data?.sentences) ? data.sentences : []
  const out: MakeItem[] = []
  for (const x of arr) {
    const en = String(x?.en || '').replace(/\s+/g, ' ').trim()
    const zh = String(x?.zh || '').trim()
    if (!/[A-Za-z]{2}/.test(en) || hasCjk(en) || !hasCjk(zh)) continue
    const given = (Array.isArray(x?.uses) ? x.uses : []).map((u: any) => String(u || '').trim()).filter((u: string) => /[A-Za-z]/.test(u))
    const found = locateUses(given, en, phrases)
    // 词伙表里找不到用了哪条：说明这句没练到勾的词伙，不要
    if (phrases.length && !found.length) continue
    out.push({ zh, en, uses: found.length ? found.map(p => p.en) : given, at: found.map(p => p.at!).filter(Boolean) })
  }
  return out
}

/** 一次最多出这么多题：题数改成自己填以后可能一轮几十题，一次全要容易超时、被截断 */
export const MAKE_BATCH = 15

/**
 * 出 n 道题。超过 MAKE_BATCH 分几批出，每批练不同的一段词伙（phrases 已按「用得少的在前」排好）；
 * 同一句英文不重复。第一批失败照常抛错；后面的批失败就停，返回已经出好的。
 */
export async function generateMakeSet(
  phrases: Phrase[],
  words: string[],
  n: number,
  ask: (prompt: string) => Promise<string>,
  parse: (text: string) => any,
  level = 1
): Promise<MakeItem[]> {
  const batches = Math.max(1, Math.ceil(n / MAKE_BATCH))
  const out: MakeItem[] = []
  const seen = new Set<string>()
  for (let b = 0; b < batches && out.length < n; b++) {
    const k = Math.min(MAKE_BATCH, n - out.length)
    // 词伙按批切开；词伙不够分的，每批都给全部
    const per = Math.ceil(phrases.length / batches)
    const part = phrases.length >= batches * 4 ? phrases.slice(b * per, (b + 1) * per) : phrases
    let got: MakeItem[]
    try {
      got = parseMakeSet(parse(await ask(buildMakePrompt(part, words, k, level))), phrases)
    } catch (e) {
      if (!out.length) throw e
      console.warn('[造句] 第', b + 1, '批出题失败，先用已出的', out.length, '题：', e)
      break
    }
    for (const it of got) {
      const key = it.en.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      out.push(it)
    }
  }
  return out
}

/* ---------- 题库 ---------- */

/** 一道题属不属于勾的这些小标题：它用的词伙落在任何一个勾的范围里就算 */
export function coveredBy(item: MakeItem, chapters: Article[], picks: string[]): boolean {
  return picks.some(key => {
    const [id, si] = splitKey(key)
    const a = chapters.find(c => c.id === id)
    if (!a) return false
    const [from, to] = sectionRange(a, si)
    return item.at.some(x => { const [aid, i] = splitKey(x); return aid === id && i >= from && i < to })
  })
}

/** 勾的小标题下题库里有的题 */
export function bankFor(chapters: Article[], picks: string[]): MakeItem[] {
  return chapters.flatMap(a => (a.makeBank || []).filter(it => coveredBy(it, chapters, picks)))
}

/** 新题并进题库：同一句英文不重复 */
export function mergeBank(bank: MakeItem[], add: MakeItem[]): MakeItem[] {
  const seen = new Set(bank.map(b => b.en.toLowerCase()))
  return [...bank, ...add.filter(x => { const k = x.en.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true })]
}

/**
 * 组一轮：这几个小标题下以前做错的先拿来（最多占六成，留位置给新题），
 * 再用题库里出过还没做的，剩下的让 AI 出新题。
 * 新题优先练题库里还没覆盖到的词伙（一个都没出过题的），不够再加用得最少的 —— 一轮一轮下来覆盖整个模块。
 */
export function planRound(bank: MakeItem[], phrases: Phrase[], n: number): { reuse: MakeItem[]; need: number; target: Phrase[] } {
  const wrong = bank.filter(x => x.done && x.ok === false)
  const fresh = bank.filter(x => !x.done)
  // 新题至少四成；错题多出来的留到下一轮
  const keepNew = Math.min(n, Math.max(1, Math.ceil(n * 0.4)))
  const reuse = wrong.slice(0, n - keepNew)
  reuse.push(...fresh.slice(0, n - reuse.length))
  const need = Math.max(0, n - reuse.length)
  const used = new Map<string, number>()
  for (const b of bank) for (const at of b.at) used.set(at, (used.get(at) || 0) + 1)
  const target = [...phrases]
    .map((p, i) => ({ p, i, u: used.get(p.at || '') || 0 }))
    .sort((a, b) => a.u - b.u || a.i - b.i)
    .slice(0, Math.max(need * 2, 4))
    .map(x => x.p)
  return { reuse, need, target }
}

/** 这一轮做哪几道：上次错的先来，再是没做过的，再是做得少的 */
export function pickRound(items: MakeItem[], n: number): MakeItem[] {
  const rank = (x: MakeItem) => (x.done && x.ok === false ? 0 : !x.done ? 1 : 2)
  return [...items].map((x, i) => ({ x, i })).sort((a, b) => rank(a.x) - rank(b.x) || (a.x.done || 0) - (b.x.done || 0) || a.i - b.i).slice(0, n).map(v => v.x)
}

/* ---------- 判分 ---------- */

/** 和参考句按词对齐（和听写同一套）。造句不要求一字不差，最后对不对以 AI 批改为准 */
export function judgeMake(answer: string, typed: string, strict = false): { ops: AlignOp[]; accuracy: number } {
  const ops = alignWords(answer, typed, { strict })
  return { ops, accuracy: scoreOps(ops) }
}

/* ---------- AI 批改 ---------- */

export interface ReviewInput { prompt: string; answer: string; typed: string; uses: string[] }
export interface MakeReview {
  ok: boolean
  explain: string
  better?: string
  /** AI 给的分（0~100）：换种说法但语法意思都对的给满分，拼写错少扣，语法错多扣 */
  score?: number
  /** 参考句里有、学生没用上的句式（what 从句、分词作状语……）：叫什么、怎么构成、参考句里的例子 */
  grammar?: string
}

/** 一道题最后算多少分：有 AI 批改就按批改的分（说可以的是 100），没有就是和参考句逐词比的分 */
export function finalScore(it: { accuracy: number; review?: MakeReview }): number {
  const r = it.review
  if (!r) return it.accuracy
  if (r.ok) return 100
  return typeof r.score === 'number' ? r.score : it.accuracy
}

export function buildReviewPrompt(list: ReviewInput[]): string {
  return `学生在做造句练习：看中文、用指定的词伙写英文句子。下面是和参考句不完全一样的题，请逐题批改。

判定标准：意思准确、语法正确、用词自然，并且用上了指定的词伙（时态、单复数可以变），就算对（ok=true），不要求和参考句一字不差。
- ok=true 的也写 explain：用一句中文说说学生的写法和参考句差在哪、各自的语法点（比如 should 和 must 的语气、动名词作主语），学生借这个顺便学语法；不扣分。
- 有错就 ok=false，用一两句中文讲清楚错在哪（语法、搭配、词伙没用上或用错、拼写、意思偏了），并给一句改好的写法（better，尽量贴近学生原句改）。
- grammar：参考句里用了学生没想到、没用上的句式（比如 what 引导的宾语从句、定语从句、分词作状语、不定式作目的状语、倒装）时，用两三句中文讲这个结构：叫什么、怎么构成、什么时候用，再拿参考句里的那一段当例子。学生已经用对了的、或者两句结构一样的就留空。
- score：0~100。ok=true 给 100；只有拼写错误每处扣 5；主谓一致、时态、冠词这类语法错误每处扣 10~15；漏词让句子不完整扣 15~20；词伙没用上或意思偏了扣 30 以上。

${list.map((x, i) => `${i + 1}. 中文：${x.prompt}\n   词伙：${x.uses.join('; ') || '（无）'}\n   参考：${x.answer}\n   学生：${x.typed || '（没写）'}`).join('\n')}

只返回 JSON 数组，顺序和题号一致，不要 markdown 代码块：
[{"no":1,"ok":false,"score":85,"explain":"...","better":"...","grammar":"..."}]`
}

export function parseReviews(data: any, n: number): (MakeReview | null)[] {
  const out: (MakeReview | null)[] = new Array(n).fill(null)
  const arr = Array.isArray(data) ? data : Array.isArray(data?.reviews) ? data.reviews : []
  arr.forEach((r: any, k: number) => {
    const i = Number.isInteger(r?.no) ? r.no - 1 : k
    if (i < 0 || i >= n || !r) return
    const explain = String(r.explain || '').trim()
    const better = String(r.better || '').trim()
    if (!explain && !better && r.ok !== true) return
    const sc = Number(r.score)
    const grammar = String(r.grammar || '').trim()
    out[i] = {
      ok: r.ok === true,
      explain,
      ...(grammar ? { grammar } : {}),
      ...(better ? { better } : {}),
      ...(Number.isFinite(sc) ? { score: Math.max(0, Math.min(100, Math.round(sc))) } : {})
    }
  })
  return out
}

/** 一批 12 题，避免一次太长被截断 */
export async function reviewMakeAnswers(
  list: ReviewInput[],
  ask: (prompt: string) => Promise<string>,
  parse: (text: string) => any
): Promise<(MakeReview | null)[]> {
  const out: (MakeReview | null)[] = []
  for (let i = 0; i < list.length; i += 12) {
    const part = list.slice(i, i + 12)
    const reply = await ask(buildReviewPrompt(part))
    out.push(...parseReviews(parse(reply), part.length))
  }
  return out
}

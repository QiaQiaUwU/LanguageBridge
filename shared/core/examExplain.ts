/**
 * 试题的答案、解析、出处，交给 AI 写。
 *
 * 做题网站的「解析模式」：左边原文、右边题目，原文里答案所在的那句标出 Q1、Q2，
 * 点题号两边互相跳。这里管三件事：
 *  - 给模型的提示词：原文逐句编号，题目按题组给；书后有答案的题只让它找出处、写解析，不许改答案
 *  - 模型的回复并进试题：答案（标准答案不动）、中文解析、出处句
 *  - 出处句 → 正文第几句：存的是句子原文而不是下标，正文重新分句以后照样认得出来
 *
 * AI 写的答案可能错，题号记在 exam.aiKey 里，界面上标「AI」，和书后答案区分开。
 */

import { examGroups, examQuestionText, type ExamPaper, type ExamGroup } from './examPaper.ts'
import { answerMatches } from './examBook.ts'

export const EXPLAIN_SYSTEM =
  '你是雅思 / 英语考试的解题老师。根据原文逐题找出答案所在的原句，给出答案和简短的中文解析。只输出 JSON，不要解释，不要代码块标记。'

/** 送去给模型看的正文句子：小标题、空句不算 */
export interface ExplainSentence { idx: number; en: string }

export function explainSentences(sentences: { en: string; head?: unknown; label?: unknown }[]): ExplainSentence[] {
  const out: ExplainSentence[] = []
  sentences.forEach((s, idx) => {
    const en = (s.en || '').trim()
    if (en && /[A-Za-z]{2}/.test(en) && !s.head && !s.label) out.push({ idx, en })
  })
  return out
}

/** 题组里的全部题号 */
function nosOf(g: ExamGroup): number[] {
  const out: number[] = []
  for (let n = g.from; n <= g.to; n++) out.push(n)
  return out
}

/** 这道题有书后（或网页、Agent 补的）标准答案，不是 AI 写的 */
export function hasStandardKey(exam: ExamPaper, no: number): boolean {
  return !!exam.answerKey?.[no]?.trim() && !(exam.aiKey || []).includes(no)
}

/**
 * 要让 AI 写的题号。默认只挑还缺东西的：没解析，或者有原文却没出处；all 就是全部重写。
 * 作文没有题号，不算。
 */
export function explainTargets(exam: ExamPaper, hasText: boolean, all = false): number[] {
  if (exam.type === 'writing') return []
  const out: number[] = []
  for (const g of examGroups(exam)) {
    // 选项没复制下来的题判断不了（不知道 A、B、C 各是什么）：不做，等补了选项再说
    if (g.boxMissing) continue
    const noOpts = new Set(g.sub === 'mcq' ? g.items.filter(it => !it.options?.length).map(it => it.no) : [])
    for (const n of nosOf(g)) {
      if (noOpts.has(n)) continue
      if (all || !exam.explain?.[n]?.trim() || (hasText && !exam.evidence?.[n]?.length) || !exam.answerKey?.[n]?.trim()) out.push(n)
    }
  }
  return out
}

/** 一次请求做几道题：按题组凑，一个题组不拆开（多选题几个题号共用一组选项，拆开模型看不全） */
export function explainChunks(exam: ExamPaper, nos: number[], size = 10): { groups: ExamGroup[]; nos: number[] }[] {
  const want = new Set(nos)
  const out: { groups: ExamGroup[]; nos: number[] }[] = []
  let cur: { groups: ExamGroup[]; nos: number[] } = { groups: [], nos: [] }
  for (const g of examGroups(exam)) {
    const mine = nosOf(g).filter(n => want.has(n))
    if (!mine.length) continue
    if (cur.nos.length && cur.nos.length + mine.length > size) { out.push(cur); cur = { groups: [], nos: [] } }
    cur.groups.push(g)
    cur.nos.push(...mine)
  }
  if (cur.nos.length) out.push(cur)
  return out
}

export function explainPrompt(exam: ExamPaper, chunk: { groups: ExamGroup[]; nos: number[] }, sents: ExplainSentence[]): string {
  const listening = exam.type === 'listening'
  const qText = examQuestionText({ ...exam, groups: chunk.groups }, 400)
  const given = chunk.nos.filter(n => hasStandardKey(exam, n))
  const todo = chunk.nos.filter(n => !hasStandardKey(exam, n))
  const lines: string[] = []
  lines.push(`这是一份${listening ? '听力' : '阅读'}试题。下面是题目（填空题的空位写成 [题号]），和${listening ? '录音原文' : '文章'}（每句前面是句子编号）。`)
  lines.push('')
  lines.push('【题目】')
  lines.push(qText)
  lines.push('')
  if (given.length) {
    lines.push('【标准答案】这些题的答案已经确定，answer 照抄，不许改，只找出处、写解析：')
    for (const n of given) lines.push(`${n}: ${exam.answerKey![n]}`)
    lines.push('')
  }
  if (todo.length) lines.push(`【需要你作答的题号】${todo.join(', ')}`)
  lines.push(`【这次要输出的题号】${chunk.nos.join(', ')}`)
  lines.push('')
  lines.push(listening ? '【录音原文】' : '【原文】')
  for (const s of sents) lines.push(`[${s.idx}] ${s.en}`)
  lines.push('')
  lines.push('输出一个 JSON 数组，每道题一项，格式：')
  lines.push('[{"no":1,"answer":"leader","evidence":[12],"explain":"……"}]')
  lines.push('要求：')
  lines.push('- evidence：答案所在原句的编号（方括号里的数字），一般 1 个，最多 3 个，必须是上面出现过的编号。NOT GIVEN 给最相关、但没说到这一点的那句。')
  lines.push('- answer：填空题用原文里的词，遵守题目说明里的字数限制（ONE WORD / NO MORE THAN TWO WORDS 等），不要加题干里已有的词；选择、配对题只给字母或罗马数字；判断题给 TRUE / FALSE / NOT GIVEN 或 YES / NO / NOT GIVEN；几道题共用一组选项、要选两个字母的，每个题号给一个字母，不重复。')
  lines.push(`- explain：中文，50–120 字。先说题干关键词在原文哪里、对应的是哪个说法（同义替换写成「A = B」），再说为什么是这个答案；判断题说清是一致、矛盾还是没提到；${listening ? '听力里有说话人改口、干扰信息的点出来。' : '有明显干扰项的点一句。'}不要把原句整句抄一遍。`)
  return lines.join('\n')
}

export interface ExplainItem { no: number; answer: string; evidence: number[]; explain: string }

/** 回复里的 JSON：可能夹着代码块标记、前后有话，或者包成 {"items":[...]} */
function pickJson(reply: string): unknown {
  const t = String(reply || '').replace(/```(?:json)?/gi, '').trim()
  try { return JSON.parse(t) } catch { /* 往下找 */ }
  for (const [open, close] of [['[', ']'], ['{', '}']] as const) {
    const a = t.indexOf(open)
    const b = t.lastIndexOf(close)
    if (a >= 0 && b > a) {
      try { return JSON.parse(t.slice(a, b + 1)) } catch { /* 下一种 */ }
    }
  }
  return null
}

export function parseExplain(reply: string): ExplainItem[] {
  let data = pickJson(reply)
  if (data && !Array.isArray(data) && typeof data === 'object') {
    const obj = data as Record<string, unknown>
    data = Array.isArray(obj.items) ? obj.items : Array.isArray(obj.answers) ? obj.answers : Array.isArray(obj.questions) ? obj.questions : null
  }
  if (!Array.isArray(data)) return []
  const out: ExplainItem[] = []
  const seen = new Set<number>()
  for (const x of data) {
    if (!x || typeof x !== 'object') continue
    const r = x as Record<string, unknown>
    const no = Number(r.no ?? r.q ?? r.question)
    if (!Number.isInteger(no) || no <= 0 || seen.has(no)) continue
    seen.add(no)
    const ev = Array.isArray(r.evidence) ? r.evidence : r.evidence != null ? [r.evidence] : []
    out.push({
      no,
      answer: String(r.answer ?? '').replace(/\s+/g, ' ').trim().slice(0, 80),
      evidence: ev.map(Number).filter(n => Number.isInteger(n) && n >= 0).slice(0, 3),
      explain: String(r.explain ?? r.explanation ?? '').trim().slice(0, 600)
    })
  }
  return out
}

/**
 * 模型的结果并进试题。只收 allowed 里的题号；标准答案不动，其余的答案记成 AI 写的。
 * 出处存成句子原文（不是下标），句子编号对不上正文的丢掉。
 */
export function applyExplain(
  exam: ExamPaper,
  items: ExplainItem[],
  sentences: { en: string }[],
  allowed: Set<number>
): { exam: ExamPaper; count: number } {
  const answerKey = { ...(exam.answerKey || {}) }
  const explain = { ...(exam.explain || {}) }
  const evidence = { ...(exam.evidence || {}) }
  const ai = new Set(exam.aiKey || [])
  let count = 0
  for (const it of items) {
    if (!allowed.has(it.no)) continue
    let touched = false
    if (it.answer && !hasStandardKey(exam, it.no)) { answerKey[it.no] = it.answer; ai.add(it.no); touched = true }
    if (it.explain) { explain[it.no] = it.explain; touched = true }
    const quotes = it.evidence.map(i => (sentences[i]?.en || '').trim()).filter(Boolean)
    if (quotes.length) { evidence[it.no] = [...new Set(quotes)]; touched = true }
    if (touched) count++
  }
  return { exam: { ...exam, answerKey, explain, evidence, aiKey: [...ai].sort((a, b) => a - b) }, count }
}

/* ---------- 出处句 → 正文第几句 ---------- */

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const bag = (s: string) => s.toLowerCase().match(/[a-z0-9]{2,}/g) || []
/** quote 的词有多少比例出现在 s 里 */
function cover(s: string, quote: string): number {
  const have = new Map<string, number>()
  for (const w of bag(s)) have.set(w, (have.get(w) || 0) + 1)
  const ws = bag(quote)
  if (!ws.length) return 0
  let hit = 0
  for (const w of ws) { const n = have.get(w) || 0; if (n > 0) { hit++; have.set(w, n - 1) } }
  return hit / ws.length
}

export interface EvidenceMap {
  /** 正文第几句 → 哪几道题的出处 */
  bySent: Map<number, number[]>
  /** 题号 → 出处在正文第几句 */
  byQ: Map<number, number[]>
}

export function evidenceMap(exam: ExamPaper, sentences: { en: string }[]): EvidenceMap {
  const bySent = new Map<number, number[]>()
  const byQ = new Map<number, number[]>()
  const exact = new Map<string, number>()
  sentences.forEach((s, i) => { const k = norm(s.en || ''); if (k && !exact.has(k)) exact.set(k, i) })
  const nos = Object.keys(exam.evidence || {}).map(Number).sort((a, b) => a - b)
  for (const no of nos) {
    const hits: number[] = []
    for (const q of exam.evidence![no] || []) {
      let at = exact.get(norm(q))
      if (at == null) {
        // 重新分过句：找词最像的一句（句子被拆开时，取盖住引文最多的那句）
        let best = -1
        let score = 0.6
        sentences.forEach((s, i) => {
          const c = Math.min(cover(s.en || '', q), 1) * 0.7 + Math.min(cover(q, s.en || ''), 1) * 0.3
          if (c > score) { score = c; best = i }
        })
        if (best >= 0) at = best
      }
      if (at != null && !hits.includes(at)) hits.push(at)
    }
    if (!hits.length) continue
    hits.sort((a, b) => a - b)
    byQ.set(no, hits)
    for (const i of hits) {
      const list = bySent.get(i) || []
      if (!list.includes(no)) list.push(no)
      bySent.set(i, list)
    }
  }
  return { bySent, byQ }
}

/** 一道题对不对：'right' / 'wrong'；没作答或没答案是 ''。多选按这个题号对应的那个字母算 */
export function questionMark(exam: ExamPaper, answers: Record<number, string>, no: number): '' | 'right' | 'wrong' {
  const key = exam.answerKey?.[no]?.trim()
  if (!key) return ''
  const g = examGroups(exam).find(x => no >= x.from && no <= x.to)
  const multi = !!g && !g.items.length && !!g.choices?.length && g.kind !== 'fill'
  if (multi) {
    const mine = (answers[g!.from] || '').split(',').filter(Boolean)
    if (!mine.length) return ''
    const want = key.toUpperCase().match(/\b[A-L]\b/g) || []
    return want.length && want.every(k => mine.includes(k)) ? 'right' : 'wrong'
  }
  const mine = answers[no] || ''
  if (!mine.trim()) return ''
  return answerMatches(mine, key) ? 'right' : 'wrong'
}

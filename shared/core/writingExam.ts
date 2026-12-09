/**
 * 范文限时默写：把一篇范文藏起来，像考场一样看题目、限时写一整篇，交卷后 AI 按雅思评分标准打分，
 * 并对照范文指出漏掉的要点和词伙。
 *
 * 范文就是笔记里「套模板范文」这类小标题下面的英文段落（Introduction / Body 1 / … 每段英文配一行中文）。
 * 题目取所在母题的标题，同级有「题干变体」的再带上第一句题干。
 * 页面是 WritingExam.vue；计时用悬浮球上的那个计时器（shared/core/ballTimer.ts）。
 *
 * 这里只有纯逻辑，node 里可以直接测（tests/writingExam.check.ts）。
 */
import type { Article, ArticleSentence } from '../types/Article'
import { sectionRange } from './sentenceMaking.ts'

const wordsOf = (t: string) => (t.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g) || []).length
const isEssayRow = (s: ArticleSentence) => !s.head && !s.label && wordsOf(s.en || '') >= 12

/** 一段里够不够一篇范文：至少两段像样的英文、合计 60 词以上 */
function looksLikeEssay(rows: ArticleSentence[]): boolean {
  const body = rows.filter(isEssayRow)
  return body.length >= 2 && body.reduce((n, s) => n + wordsOf(s.en), 0) >= 60
}

/**
 * 这篇文章里哪些小标题下面是范文（句号 = 那个小标题在正文里的位置）。
 * 只要最里层的：「母题1」下面有「套模板范文」，标的是「套模板范文」，不是「母题1」。
 */
export function essaySections(a: Pick<Article, 'sentences' | 'chapters'>): number[] {
  const list = a.chapters || []
  const ok = list.filter(c => {
    const [from, to] = sectionRange(a, c.sentenceIndex)
    return looksLikeEssay(a.sentences.slice(from + 1, to))
  })
  return ok
    .filter(c => {
      const [from, to] = sectionRange(a, c.sentenceIndex)
      return !ok.some(d => d !== c && d.sentenceIndex > from && d.sentenceIndex < to)
    })
    .map(c => c.sentenceIndex)
}

export interface EssayParagraph {
  /** Introduction / Body 1 …（没有标签的段落为空） */
  label: string
  en: string
  zh: string
}

/** 范文：小标题下面的段落，按「Introduction：」这类小标签分段；同一段里的几行英文接起来 */
export function essayOf(a: Pick<Article, 'sentences' | 'chapters'>, si: number): EssayParagraph[] {
  const [from, to] = sectionRange(a, si)
  const out: EssayParagraph[] = []
  let cur: EssayParagraph | null = null
  for (const s of a.sentences.slice(from + 1, to)) {
    if (s.head) break
    if (s.label) { cur = { label: s.en || s.zh, en: '', zh: '' }; out.push(cur); continue }
    if (!s.en?.trim() && !s.zh?.trim()) continue
    if (!cur || (s.para && cur.en && !cur.label)) { cur = { label: '', en: '', zh: '' }; out.push(cur) }
    if (s.en?.trim()) cur.en = (cur.en ? cur.en + ' ' : '') + s.en.trim()
    if (s.zh?.trim() && s.zh.trim() !== s.en?.trim()) cur.zh = (cur.zh ? cur.zh : '') + s.zh.trim()
  }
  return out.filter(p => p.en)
}

export interface EssayQuestion {
  /** 母题标题（或章名） */
  title: string
  /** 题干（同级「题干变体」的第一句；没有就空） */
  prompt: string
  /** 小作文（Task 1）还是大作文（Task 2） */
  task: 1 | 2
  /** 范文用的是哪个模板（小标题括号里的，比如 Discuss both views） */
  hint: string
}

/** 题目：往上找最近的一层上级小标题当标题（没有就用章名）；同一个上级下面有「题干」的，取第一句 */
export function questionOf(a: Pick<Article, 'title' | 'sentences' | 'chapters' | 'tocPath'>, si: number): EssayQuestion {
  const list = a.chapters || []
  const k = list.findIndex(c => c.sentenceIndex === si)
  const me = list[k]
  const lv = me?.level || 1
  // 上级：前面最近的一个层级更浅的小标题
  const parent = list.slice(0, Math.max(0, k)).reverse().find(c => (c.level || 1) < lv)
  const title = (parent?.title || a.title || '').replace(/[：:]\s*$/, '')
  // 同级里找题干
  const [pFrom, pTo] = parent ? sectionRange(a, parent.sentenceIndex) : [0, a.sentences.length]
  const sib = list.find(c => (c.level || 1) === lv && c.sentenceIndex >= pFrom && c.sentenceIndex < pTo && /题干|题目/.test(c.title))
  let prompt = ''
  if (sib) {
    const [f, t] = sectionRange(a, sib.sentenceIndex)
    const first = a.sentences.slice(f + 1, t).find(s => !s.head && !s.label && (s.zh?.trim() || s.en?.trim()))
    const raw = (first?.zh?.trim() || first?.en?.trim() || '')
    // 一行里好几问（「……？……？」）只取第一问
    prompt = (raw.match(/^[^？?]*[？?]/) || [raw])[0].trim()
  }
  const path = [...(a.tocPath || []), a.title].join(' ')
  const task: 1 | 2 = /小作文|task\s*1/i.test(path) ? 1 : 2
  const hint = (/[（(]([^）)]+)[）)]/.exec(me?.title || '')?.[1] || '').replace(/模板$/, '')
  return { title, prompt, task, hint }
}

export const countWords = wordsOf

/* ---------- AI 打分 ---------- */

export interface WritingScore {
  /** 总分（雅思 band，0~9，0.5 一档） */
  overall: number
  criteria: { name: string; band: number; comment: string }[]
  /** 总评 */
  summary: string
  /** 改句：原句 → 改好的 + 为什么 */
  corrections: { original: string; better: string; why: string }[]
  /** 对照范文：漏掉的要点、该用没用上的词伙 */
  missing: string[]
}

export function buildScorePrompt(q: EssayQuestion, essay: string, reference: EssayParagraph[], minutes: number, usedSec: number): string {
  const crit = q.task === 1
    ? 'Task Achievement、Coherence and Cohesion、Lexical Resource、Grammatical Range and Accuracy'
    : 'Task Response、Coherence and Cohesion、Lexical Resource、Grammatical Range and Accuracy'
  return `你是雅思写作考官。学生在限时默写一篇范文（雅思${q.task === 1 ? '小作文 Task 1' : '大作文 Task 2'}），请按雅思官方评分标准给他写的这篇打分。

【题目】${q.title}${q.prompt ? `\n${q.prompt}` : ''}${q.hint ? `\n（范文用的是 ${q.hint} 模板）` : ''}
【限时】${minutes ? `${minutes} 分钟` : '不限时'}，实际用了 ${Math.round(usedSec / 60)} 分钟；${countWords(essay)} 词（${q.task === 1 ? 'Task 1 要求至少 150 词' : 'Task 2 要求至少 250 词'}）

【范文】
${reference.map(p => (p.label ? `${p.label}: ` : '') + p.en).join('\n')}

【学生写的】
${essay}

要求：
1. 按 ${crit} 四项各给一个 band（0~9，0.5 一档），每项用一两句中文说理由；overall 是四项的平均（按雅思规则取整到 0.5）。字数不够要按规则扣。
2. summary：两三句中文总评。
3. corrections：挑最多 6 句写得有问题的原句（照抄学生的），给改好的写法和一句中文原因。
4. missing：对照范文，学生漏掉的论点、该用而没用上的关键词伙（中文说明，英文词伙照写），最多 6 条。

只返回 JSON，不要 markdown 代码块：
{"overall":6.5,"criteria":[{"name":"Task Response","band":6.5,"comment":"..."}],"summary":"...","corrections":[{"original":"...","better":"...","why":"..."}],"missing":["..."]}`
}

const band = (v: any) => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.max(0, Math.min(9, Math.round(n * 2) / 2)) : NaN
}

export function parseScore(data: any): WritingScore | null {
  if (!data || typeof data !== 'object') return null
  const criteria = (Array.isArray(data.criteria) ? data.criteria : [])
    .map((c: any) => ({ name: String(c?.name || '').trim(), band: band(c?.band), comment: String(c?.comment || '').trim() }))
    .filter((c: { name: string; band: number }) => c.name && Number.isFinite(c.band))
  let overall = band(data.overall)
  if (!Number.isFinite(overall) && criteria.length) overall = band(criteria.reduce((s: number, c: { band: number }) => s + c.band, 0) / criteria.length)
  if (!Number.isFinite(overall)) return null
  return {
    overall,
    criteria,
    summary: String(data.summary || '').trim(),
    corrections: (Array.isArray(data.corrections) ? data.corrections : [])
      .map((c: any) => ({ original: String(c?.original || '').trim(), better: String(c?.better || '').trim(), why: String(c?.why || '').trim() }))
      .filter((c: { original: string; better: string }) => c.original && c.better),
    missing: (Array.isArray(data.missing) ? data.missing : []).map((x: any) => String(x || '').trim()).filter(Boolean)
  }
}

/**
 * 分部分导入的真题，理成一套一套、一本一本。
 *
 * 雅思一套题的结构是固定的：
 *   听力 Part/Section 1–4（每部分 10 题，原文可能是对话也可能是独白）
 *   阅读 Passage 1–3（文章和题目通常在同一页）
 *   写作 Task 1–2，口语 Part 1–3
 * 从刷题网站复制时，同一部分的「题目页」和「原文页」常常是分两次导入的两篇，标题一样（或只差空格）。
 * 这里不看原文长什么样（对话还是独白都行），只看两篇的角色：
 *   一篇有题目、没正文；另一篇有正文、没题目；标题相同 → 就是同一部分，合成一篇。
 *
 * 纯函数，不碰 store：阅读助手、Agent、单测共用一套规则。
 */
import { parseExamPaper, looksLikeExam, EXAM_PARSER_VERSION, missingBlanks, type ExamPaper } from './examPaper.ts'
import { stripSiteNoise, titleKey } from './sitePaste.ts'

export interface LibArticle {
  id: string
  title: string
  rawEnglish?: string
  sentences: { en: string; zh: string; [k: string]: any }[]
  exam?: ExamPaper
  examAnswers?: Record<number, string>
  isBook?: boolean
  chapterIds?: string[]
  partOfBook?: string
  groupId?: string
  marks?: any[]
  [k: string]: any
}

/** 标题里能看出的部分：Section/Part 是听力（口语 Part 另算），Passage 是阅读，Task 是写作 */
export function partKindOf(title: string): 'listening' | 'reading' | 'writing' | 'speaking' | null {
  const t = String(title || '')
  if (/口语|speaking/i.test(t)) return 'speaking'
  if (/听力|listening|Section\s*\d/i.test(t)) return 'listening'
  if (/阅读|reading|Passage\s*\d/i.test(t)) return 'reading'
  if (/写作|writing|Task\s*[12]\b/i.test(t)) return 'writing'
  if (/Part\s*[1-4]\b/i.test(t)) return 'listening'
  return null
}

const hasText = (a: LibArticle) => a.sentences.some(s => stripSiteNoise(s.en || '').trim())

/**
 * 这一篇是不是「只有题目」：已经是试题但没正文，
 * 或者以前按普通文章导进来、正文其实全是题目（规则旧的时候没认出来）。
 * 返回按当前规则解析出的题目。
 */
export function questionsOnly(a: LibArticle): ExamPaper | null {
  if (a.isBook) return null
  const raw = a.rawEnglish || ''
  // 试题结构来自整本书拆分的，不重新解析
  if (a.exam?.src === 'book') return a.exam.groups.length && !hasText(a) ? a.exam : null
  const fresh = raw && looksLikeExam(raw) ? parseExamPaper(raw, a.title) : null
  /*
   * 原文页里一句正文都没有（按现在的规则解析，passage 是空的）：就是只有题目，哪怕当初存下的结构把笔记当成了正文。
   * 2026-11-21：笔记填空「Area: 1 hectares」「Habitats: …」被当成对话，题目页存成了「16 句 + 10 题」，
   * 跟原文那篇配不上对，贴一次多一篇。
   */
  if (fresh?.groups.length && !fresh.passage.trim() && !/听力原文/.test(raw)) {
    return { ...fresh, answerKey: fresh.answerKey || a.exam?.answerKey, zh: a.exam?.zh || fresh.zh, images: a.exam?.images || fresh.images }
  }
  const exam = fresh && (!a.exam || (a.exam.v || 0) < EXAM_PARSER_VERSION) ? fresh : a.exam || fresh
  if (!exam || !exam.groups.length) return null
  // 试题有自己的正文（阅读文章、听力原文）：不是「只有题目」
  if (a.exam ? hasText(a) : exam.passage.trim()) return null
  return { ...exam, answerKey: exam.answerKey || a.exam?.answerKey, zh: a.exam?.zh || exam.zh, images: a.exam?.images || exam.images }
}

/** 这一篇是不是「只有正文」：不是试题、不是书，至少三句英文（对话、独白、阅读文章都算） */
export function textOnly(a: LibArticle): boolean {
  if (a.isBook || a.exam?.groups?.length) return false
  if (looksLikeExam(a.rawEnglish || '')) return false
  return a.sentences.filter(s => stripSiteNoise(s.en || '').trim()).length >= 3
}

export interface PartPair { q: LibArticle; t: LibArticle; exam: ExamPaper }
/** 已经有「题目 + 正文」的那篇，又多出来的同名「只有题目」：题目比它的好就换上，多出来的这篇删掉 */
export interface PartDup { q: LibArticle; full: LibArticle; exam: ExamPaper; replace: boolean }

const qRange = (e: ExamPaper) => e.groups.length ? `${Math.min(...e.groups.map(g => g.from))}-${Math.max(...e.groups.map(g => g.to))}` : ''

/** 同名的「只有题目」：同一页贴了几次的（原文一样）只留一篇；已经合好的那篇在，就并进去 */
export function findDuplicates(articles: LibArticle[], skip: Set<string>): { dups: PartDup[]; same: string[] } {
  const byKey = new Map<string, LibArticle[]>()
  for (const a of articles) {
    if (a.isBook || skip.has(a.id)) continue
    const k = titleKey(String(a.title || '').replace(/[\s\-—_·]*(题目|原文|听力原文|questions?|transcripts?)\s*$/i, ''))
    if (k) (byKey.get(k) || byKey.set(k, []).get(k)!).push(a)
  }
  const dups: PartDup[] = []
  const same: string[] = []
  for (const list of byKey.values()) {
    if (list.length < 2) continue
    const qs = list.map(a => ({ a, exam: questionsOnly(a) })).filter(x => x.exam) as { a: LibArticle; exam: ExamPaper }[]
    if (!qs.length) continue
    qs.sort((x, y) => String(y.a.updatedAt || '').localeCompare(String(x.a.updatedAt || '')))
    // 同一页贴了好几次：原文一样的只留最新那篇
    const seen = new Set<string>()
    const keep: typeof qs = []
    for (const x of qs) {
      const raw = (x.a.rawEnglish || '').replace(/\s+/g, ' ').trim()
      if (raw && seen.has(raw)) { same.push(x.a.id); continue }
      seen.add(raw)
      keep.push(x)
    }
    const full = list.find(a => a.exam?.groups?.length && hasText(a) && !qs.some(x => x.a.id === a.id))
    if (!full) continue
    for (const x of keep) {
      if (skip.has(x.a.id) || qRange(x.exam) !== qRange(full.exam as ExamPaper)) continue
      // 已经合好的那篇题目坏了（一个空位都没认出来的题号比这篇多）：换成这篇的题目
      const replace = missingBlanks(full.exam as ExamPaper).length > missingBlanks(x.exam).length
      dups.push({ q: x.a, full, exam: x.exam, replace })
    }
  }
  return { dups, same }
}

/** 找出所有能配成一套的「题目 + 正文」。每篇最多配一次；同名的有多篇时取最近更新的 */
export function findPairs(articles: LibArticle[]): PartPair[] {
  const byKey = new Map<string, LibArticle[]>()
  for (const a of articles) {
    if (a.isBook) continue
    // 「…题目」「…原文」是为了区分同名两篇加的后缀（Agent 也会这么改名），配对时去掉
    const k = titleKey(String(a.title || '').replace(/[\s\-—_·]*(题目|原文|听力原文|questions?|transcripts?)\s*$/i, ''))
    if (!k) continue
    ;(byKey.get(k) || byKey.set(k, []).get(k)!).push(a)
  }
  const out: PartPair[] = []
  const newest = (xs: LibArticle[]) => [...xs].sort((x, y) => String(y.updatedAt || '').localeCompare(String(x.updatedAt || '')))
  for (const list of byKey.values()) {
    if (list.length < 2) continue
    const qs = newest(list.map(a => ({ a, exam: questionsOnly(a) })).filter(x => x.exam).map(x => x.a))
    const ts = newest(list.filter(textOnly))
    if (!qs.length || !ts.length) continue
    const q = qs[0], t = ts[0]
    out.push({ q, t, exam: questionsOnly(q)! })
  }
  return out
}

/** 题目并进正文那一篇：保留正文那篇的 id（音频、对轴、划线都挂在它上面） */
export function mergePair(p: PartPair): LibArticle {
  const { q, t, exam } = p
  const sentences = t.sentences
    .map(s => ({ ...s, en: stripSiteNoise(s.en || ''), zh: stripSiteNoise(s.zh || '') }))
    .filter(s => s.en.trim())
  const kind = exam.type || (partKindOf(t.title) === 'reading' ? 'reading' : 'listening')
  return {
    ...t,
    partOfBook: t.partOfBook || q.partOfBook,
    groupId: t.groupId || q.groupId,
    rawEnglish: kind === 'listening'
      ? `${q.rawEnglish || ''}\n\n听力原文\n${t.rawEnglish || ''}`
      : `${t.rawEnglish || ''}\n\n${q.rawEnglish || ''}`,
    sentences,
    chapters: undefined,
    exam: { ...exam, type: kind, v: EXAM_PARSER_VERSION },
    examAnswers: { ...(t.examAnswers || {}), ...(q.examAnswers || {}) },
    needsCleanup: false
  }
}

/* ---------- 收进书 ---------- */

const SERIES = /^\s*(?:剑雅|剑桥雅思|剑桥|Cambridge\s*IELTS|IELTS)\s*(\d{1,2})(?!\d)/i

/** 「剑雅20 Test 1-Section 2」→「剑雅20」；不是系列真题返回空 */
export function seriesOf(title: string): string {
  const m = SERIES.exec(String(title || ''))
  return m ? `剑雅${Number(m[1])}` : ''
}

/** 书里的顺序：册 → Test → 听力 1–4 → 阅读 1–3 → 写作 1–2 → 口语 */
export function partOrder(title: string): number {
  const vol = Number(/(\d{1,2})/.exec(seriesOf(title))?.[1] || 0)
  const test = Number(/Test\s*(\d+)/i.exec(title)?.[1] || 0)
  const no = Number(/(?:Section|Part|Passage|Task)\s*(\d+)/i.exec(title)?.[1] || 0)
  const base = { listening: 0, reading: 20, writing: 40, speaking: 60 }[partKindOf(title) || 'listening']
  return vol * 10000 + test * 100 + base + no
}

/**
 * 所有剑雅收在同一本合集里：目录一级是册（剑雅19、剑雅20），二级是 Test 1–4，再往下是各部分。
 * 合集书带 examCollection 标记，用户改了书名也认得出来。
 */
export const COLLECTION_TITLE = '剑桥雅思真题'

export interface ShelfPlan {
  /** 要保存的书（新建或更新了章节顺序） */
  book: LibArticle
  isNew: boolean
  /** 要收进这本书的文章 id */
  attach: string[]
  /** 以前按册分开建的书（《剑雅20》），章节搬走后空了，要删掉 */
  emptied: string[]
}

/** 以前自动建的分册书：书名就是「剑雅N」 */
const isVolumeBook = (b: LibArticle) => !!b.isBook && !b.examCollection && !!seriesOf(b.title) && titleKey(seriesOf(b.title)) === titleKey(b.title)

/**
 * 把系列真题收进合集书，返回要做的改动（不执行）。
 * 用户手动放进别的书（不是自动建的分册书）的不动。
 */
export function planShelves(articles: LibArticle[], now = new Date().toISOString()): ShelfPlan[] {
  const byId = new Map(articles.map(a => [a.id, a]))
  const series = articles.filter(a => !a.isBook && seriesOf(a.title))
  if (!series.length) return []
  const existing = articles.find(x => x.isBook && x.examCollection) ||
    articles.find(x => x.isBook && titleKey(x.title) === titleKey(COLLECTION_TITLE))
  const plan: ShelfPlan = existing
    ? { book: { ...existing, examCollection: true, chapterIds: [...(existing.chapterIds || [])] }, isNew: false, attach: [], emptied: [] }
    : {
        book: {
          id: 'bk-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
          title: COLLECTION_TITLE, source: 'book', rawEnglish: '', notes: '', sentences: [],
          isBook: true, examCollection: true, chapterIds: [], lastLearnIndex: 0, groupId: series[0].groupId,
          createdAt: now, updatedAt: now
        },
        isNew: true, attach: [], emptied: []
      }
  for (const a of series) {
    const owner = a.partOfBook ? byId.get(a.partOfBook) : null
    if (owner?.isBook && owner.id !== plan.book.id && !isVolumeBook(owner)) continue
    if (!plan.book.chapterIds!.includes(a.id)) plan.book.chapterIds!.push(a.id)
    if (a.partOfBook !== plan.book.id) plan.attach.push(a.id)
  }
  // 分册书里的系列真题都搬走了：剩下空书就删，还有别的章节就只把搬走的拿掉
  const moved = new Set(plan.attach)
  for (const b of articles.filter(isVolumeBook)) {
    const left = (b.chapterIds || []).filter(id => byId.has(id) && !moved.has(id))
    if (!left.length) plan.emptied.push(b.id)
  }
  const before = (existing?.chapterIds || []).join()
  plan.book.chapterIds = plan.book.chapterIds!.filter(id => byId.has(id))
    .sort((x, y) => partOrder(byId.get(x)!.title) - partOrder(byId.get(y)!.title))
  const changed = plan.isNew || plan.attach.length || plan.emptied.length || before !== plan.book.chapterIds.join() || !existing?.examCollection
  return changed ? [plan] : []
}

/**
 * 整个文章库理一遍要做的事：先配对合并，再收进书。
 * store 一侧按顺序执行：deleted 删掉，saved 保存，然后对 shelves 建书、挂章节。
 */
export function planLibrary(articles: LibArticle[]): { merged: LibArticle[]; deleted: string[]; shelves: ShelfPlan[] } {
  const pairs = findPairs(articles)
  const merged = pairs.map(mergePair)
  const deleted = pairs.map(p => p.q.id)
  const { dups, same } = findDuplicates(articles, new Set(pairs.map(p => p.t.id)))
  for (const id of same) if (!deleted.includes(id)) deleted.push(id)
  const replaced = new Set<string>()
  for (const d of dups) {
    deleted.push(d.q.id)
    if (d.replace && !replaced.has(d.full.id)) {
      replaced.add(d.full.id)
      const ex = d.full.exam as ExamPaper
      // 换题目结构，答案、解析、配图、作答都留着；src: 'book' 让它不再被规则重排
      merged.push({ ...d.full, exam: { ...ex, groups: d.exam.groups, zh: {}, src: 'book', answerKey: ex.answerKey || d.exam.answerKey } as any, examAnswers: d.full.examAnswers || d.q.examAnswers, updatedAt: new Date().toISOString() })
    }
  }
  const gone = new Set(deleted)
  const after = articles
    .filter(a => !gone.has(a.id))
    .map(a => merged.find(m => m.id === a.id) || a)
    .map(a => a.isBook && a.chapterIds ? { ...a, chapterIds: a.chapterIds.filter(id => !gone.has(id)) } : a)
  return { merged, deleted, shelves: planShelves(after) }
}

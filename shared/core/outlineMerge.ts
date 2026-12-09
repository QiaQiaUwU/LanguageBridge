/**
 * 同一份带标题层级的 Word 改过以后再导入：不另起一本书，并进原来那本。
 *
 * 规矩：学过的不动，只加新的。
 *  - 章按「目录路径 + 标题」对上；对不上的新章插在它前一章后面，旧书里有、新文档里没有的章留着。
 *  - 章里的句子按英文（没有英文按中文）逐行对（最长公共子序列），旧句子一条不删、一个字不改；
 *    新文档多出来的行插在它前后对上的那两行中间。旧句子没有中文、新文档里有的，补上中文。
 *  - 句号会挪：返回 RowMap，调用方用 sentenceRemap 把划线、默写、笔记链接、题库、书签一起挪。
 *  - 拆章跟着旧书走：旧书里整章的节点这次也整章（哪怕加了内容超过长度），旧书里拆开的这次也拆开，
 *    不然一章变成几章，对不上，学过的那章就成了重复的一份。
 *
 * 纯逻辑，node 里直接测（tests/outlineMerge.check.ts）。
 */
import type { Article, ArticleSentence, ArticleChapter } from '../types/Article'
import type { OutlineBook, OutlineChapter, OutlineHints, RowMap } from './outlineBook.ts'

/** 章的身份：目录路径 + 标题 */
export function chapterKey(path: string[] | undefined, title: string): string {
  return [...(path || []), title].map(t => t.trim()).join(' › ')
}

/** 比对用：大小写、空白、标点不算 */
const norm = (t: string) => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
function rowKey(s: ArticleSentence): string {
  const kind = s.head ? 'h' : s.label ? 'l' : ''
  const en = norm(s.en)
  return `${kind}|${en || 'zh:' + norm(s.zh)}`
}

export interface SentenceMerge {
  sentences: ArticleSentence[]
  map: RowMap
  /** 新加的行 */
  added: number
  /** 补上中文的旧行 */
  filled: number
}

/** 两串行按最长公共子序列对齐：返回旧行 i 对上的新行号（没对上是 -1） */
function lcsPairs(a: string[], b: string[]): number[] {
  const n = a.length
  const m = b.length
  const w = m + 1
  const dp = new Int32Array((n + 1) * w)
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i * w + j] = a[i] === b[j] ? dp[(i + 1) * w + j + 1] + 1 : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1])
    }
  }
  const pair = new Array<number>(n).fill(-1)
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) { pair[i] = j; i++; j++ }
    else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) i++
    else j++
  }
  return pair
}

/**
 * 一章的句子：旧的全留着，新的插进去。没有可加、可补的返回 null。
 *
 * 对不上的那一段里，新文档的一行要是正好等于旧的连着几行拼起来（断句不同，比如这次英文下面加了一段中文，
 * 导入时整段配成了一句），不算新内容，不再插一份：只拿它的中文 ——
 * 对的是一行就补到那一行上；对的是几行就在它们后面放一行中文，打开时按句配回各句（restructureSentences）。
 */
export function mergeSentences(old: ArticleSentence[], next: ArticleSentence[]): SentenceMerge | null {
  const pair = lcsPairs(old.map(rowKey), next.map(rowKey))
  const out: ArticleSentence[] = []
  const map: RowMap = old.map(() => [])
  let added = 0
  let filled = 0
  const hasZh = (s: ArticleSentence) => !!s.zh?.trim() && s.zh.trim() !== (s.en || '').trim()
  const keepOld = (i: number, row: ArticleSentence) => {
    map[i] = [{ to: out.length, from: 0, end: (old[i].en || '').length, at: 0 }]
    out.push(row)
  }
  const fillFrom = (s: ArticleSentence, n: ArticleSentence): ArticleSentence => {
    if (hasZh(s) || !hasZh(n)) return s
    filled++
    return { ...s, zh: n.zh, ...(n.recall && !s.recall ? { recall: true } : {}) }
  }
  /** 一段没对上的：旧的照旧，新的里断句不同的拿中文，剩下的插在这一段后面 */
  const gap = (O: number[], N: number[]) => {
    const plain = (s: ArticleSentence) => !s.head && !s.label && !!norm(s.en)
    const cover = new Map<number, number>() // 旧行号 → 拼成的那行新行（记在这几行的最后一行上）
    const span = new Map<number, number>() // 最后一行 → 几行
    const covered = new Set<number>()
    let p = 0
    for (const j of N) {
      const t = norm(next[j].en)
      if (!t || !plain(next[j])) continue
      for (let st = p; st < O.length; st++) {
        let acc = ''
        let q = st
        while (q < O.length && acc.length < t.length && plain(old[O[q]]) && t.startsWith(acc + norm(old[O[q]].en))) acc += norm(old[O[q++]].en)
        if (acc === t && q > st) {
          cover.set(O[q - 1], j)
          span.set(O[q - 1], q - st)
          covered.add(j)
          p = q
          break
        }
      }
    }
    for (const i of O) {
      const j = cover.get(i)
      if (j == null) { keepOld(i, old[i]); continue }
      const n = next[j]
      if (span.get(i) === 1) { keepOld(i, fillFrom(old[i], n)); continue }
      keepOld(i, old[i])
      const group = O.slice(O.indexOf(i) - span.get(i)! + 1, O.indexOf(i) + 1)
      if (hasZh(n) && group.every(k => !hasZh(old[k]))) { out.push({ en: '', zh: n.zh }); filled++ }
    }
    for (const j of N) {
      if (covered.has(j)) continue
      out.push({ ...next[j] })
      added++
    }
  }
  let pi = 0
  let pj = 0
  const anchors: [number, number][] = []
  pair.forEach((j, i) => { if (j >= 0) anchors.push([i, j]) })
  anchors.push([old.length, next.length])
  for (const [ai, aj] of anchors) {
    gap(range(pi, ai), range(pj, aj))
    if (ai < old.length) keepOld(ai, fillFrom(old[ai], next[aj]))
    pi = ai + 1
    pj = aj + 1
  }
  if (!added && !filled) return null
  return { sentences: out, map, added, filled }
}
const range = (a: number, b: number) => Array.from({ length: Math.max(0, b - a) }, (_, k) => a + k)

/** 章内大纲按句子上的小标题重建（插了新题，大纲也要有） */
export function outlineOf(sentences: ArticleSentence[]): ArticleChapter[] {
  const out: ArticleChapter[] = []
  sentences.forEach((s, i) => { if (s.head) out.push({ title: s.en || s.zh, sentenceIndex: i, level: s.head }) })
  return out
}

/** 旧书是怎么拆章的，告诉 buildOutlineBook 照着拆 */
export function hintsFrom(chapters: Pick<Article, 'title' | 'tocPath'>[]): OutlineHints {
  const whole = new Set<string>()
  const split = new Set<string>()
  for (const c of chapters) {
    whole.add(chapterKey(c.tocPath, c.title))
    const p = c.tocPath || []
    for (let k = 1; k <= p.length; k++) split.add(chapterKey(p.slice(0, k - 1), p[k - 1]))
  }
  return { whole, split }
}

export interface ChapterPlan {
  /** 新文档的每一章对上的旧章 id（新章是 null） */
  match: (string | null)[]
  /** 合并后的章序：旧章 id 或新文档里的章号 */
  order: (string | number)[]
}

/**
 * 章对章。同名同路径的有好几章就按先后一一对。
 * 章序：旧书原来的顺序不动，新章插在新文档里它前面那一章（对上的旧章）后面。
 */
export function planChapters(old: Pick<Article, 'id' | 'title' | 'tocPath'>[], next: Pick<OutlineChapter, 'title' | 'path'>[]): ChapterPlan {
  const pool = new Map<string, string[]>()
  for (const c of old) {
    const k = chapterKey(c.tocPath, c.title)
    pool.set(k, [...(pool.get(k) || []), c.id])
  }
  const match = next.map(c => {
    const q = pool.get(chapterKey(c.path, c.title))
    return q?.length ? q.shift()! : null
  })
  const order: (string | number)[] = old.map(c => c.id)
  let anchor = -1 // 上一个对上的旧章在 order 里的位置；新文档开头就是新章的，插到最前
  match.forEach((id, j) => {
    if (id) { anchor = order.indexOf(id); return }
    order.splice(anchor + 1, 0, j)
    anchor++
  })
  return { match, order }
}

/** 一本书 / 一篇算不算按标题拆的资料（不是真题、不是合集） */
function isOutlineArticle(a: Article): boolean {
  return !a.exam && !a.isBook && !!(a.tocPath?.length || a.sentences?.some(s => s.head))
}

export interface MergeTarget {
  target: Article
  /** 书的各章（单篇就是它自己） */
  chapters: Article[]
}

/**
 * 找这份文档以前导进来的那本：书名一样的优先；改过书名的，看章对上了多少（一半以上）。
 * 只拆出一章的存成单篇，单篇按标题认。
 */
export function findMergeTarget(articles: Article[], book: OutlineBook): MergeTarget | null {
  const byId = new Map(articles.map(a => [a.id, a]))
  const keys = new Set(book.chapters.map(c => chapterKey(c.path, c.title)))
  let best: { t: MergeTarget; score: number } | null = null
  for (const a of articles) {
    if (a.isBook) {
      if (a.examCollection) continue
      const chapters = (a.chapterIds || []).map(id => byId.get(id)).filter(Boolean) as Article[]
      if (!chapters.length || chapters.some(c => c.exam) || !chapters.some(isOutlineArticle)) continue
      const hit = chapters.filter(c => keys.has(chapterKey(c.tocPath, c.title))).length
      const same = a.title.trim() === book.title.trim()
      if (!same && (hit < 2 || hit < keys.size * 0.5)) continue
      const score = (same ? 1e6 : 0) + hit
      if (!best || score > best.score) best = { t: { target: a, chapters }, score }
    } else if (book.chapters.length === 1 && !a.partOfBook && isOutlineArticle(a) && a.title.trim() === book.title.trim()) {
      if (!best) best = { t: { target: a, chapters: [a] }, score: 1 }
    }
  }
  return best?.t || null
}

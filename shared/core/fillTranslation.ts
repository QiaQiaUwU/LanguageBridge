/**
 * 补中文：从带标题层级的 Word 拆出来的书，英文小标题（口语的一道道题）导入时没有中文，
 * 答案里也有只有英文的句子。Agent 的 fillTranslation 一批批翻（用现成的 aiTranslateLines），翻好写回句子的 zh。
 *
 * 和已有的两个翻译入口的区别：AI 面板的「AI 翻译全文」（translateAll）只管正在看的这一章；
 * 「整理」里的 translateChapter 跳过 noAlign 的行 —— 小标题都带 noAlign，所以题目一直没人翻。
 * 这里可以整本书、可以只翻题目。
 *
 * 只补空着的，已有的中文不动；英文、断句、句号都不变（划线、默写、笔记不受影响）。
 * 翻译函数从外面传进来，node 里能直接测（tests/fillTranslation.check.ts）。
 */
import type { ArticleSentence } from '../types/Article'

const CJK = /[\u4e00-\u9fff]/

/** 要补中文的句子：英文的、中文空着的。heads=true 只要小标题（题目），否则小标题和正文都要；小标签不翻 */
export function missingZh(sentences: ArticleSentence[], headsOnly: boolean): number[] {
  const out: number[] = []
  sentences.forEach((s, i) => {
    const en = (s.en || '').trim()
    if (!en || s.label || !/[A-Za-z]{2}/.test(en) || CJK.test(en)) return
    const zh = (s.zh || '').trim()
    if (zh && zh !== en) return
    if (headsOnly && !s.head) return
    out.push(i)
  })
  return out
}

export interface FillChapter { id: string; title: string; sentences: ArticleSentence[] }

/**
 * 一批批翻。翻译本身用项目里现成的 aiTranslateLines（transcriptClean.ts，「整理」补译文也是它），
 * 由调用方传进来；每批 25 条，和 translateChapter 一样。
 * 返回每一章翻好的：句号 → 中文。某一批失败了不影响前面翻好的，失败原因放在 error 里。
 */
export async function fillTranslations(
  chapters: FillChapter[],
  opts: {
    headsOnly: boolean
    translate: (lines: string[]) => Promise<string[]>
    progress?: (done: number, total: number) => void
    cancelled?: () => boolean
    batch?: number
  }
): Promise<{ result: Map<string, Map<number, string>>; total: number; done: number; error?: string }> {
  const jobs: { id: string; i: number; en: string }[] = []
  for (const c of chapters) for (const i of missingZh(c.sentences, opts.headsOnly)) jobs.push({ id: c.id, i, en: c.sentences[i].en.trim() })
  const result = new Map<string, Map<number, string>>()
  const size = Math.max(1, opts.batch || 25)
  let done = 0
  for (let k = 0; k < jobs.length; k += size) {
    if (opts.cancelled?.()) break
    const part = jobs.slice(k, k + size)
    let out: string[]
    try {
      out = await opts.translate(part.map(x => x.en))
    } catch (e) {
      return { result, total: jobs.length, done, error: e instanceof Error ? e.message : String(e) }
    }
    part.forEach((x, n) => {
      const zh = String(out[n] || '').trim()
      if (!CJK.test(zh)) return
      if (!result.has(x.id)) result.set(x.id, new Map())
      result.get(x.id)!.set(x.i, zh)
      done++
    })
    opts.progress?.(Math.min(k + size, jobs.length), jobs.length)
  }
  return { result, total: jobs.length, done }
}

/** 翻好的写回去：只写英文没变、中文还空着的（翻的时候用户可能改过） */
export function applyFill(sentences: ArticleSentence[], zhByIdx: Map<number, string>, enByIdx?: Map<number, string>): ArticleSentence[] | null {
  let changed = false
  const out = sentences.map((s, i) => {
    const zh = zhByIdx.get(i)
    if (!zh) return s
    if (enByIdx && (s.en || '').trim() !== enByIdx.get(i)) return s
    const cur = (s.zh || '').trim()
    if (cur && cur !== (s.en || '').trim()) return s
    changed = true
    return { ...s, zh }
  })
  return changed ? out : null
}

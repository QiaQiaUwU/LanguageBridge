import type { WordItem } from '@/shared/types/WordItem'

/**
 * 按词库的格式补词条 —— 和设置 → AI 补全走同一条路，不另写提示词。
 *
 * 1. 本地释义库（一万多个词的讲解、例句、短语、近反义词、词源都在本机）能填的先填；
 * 2. 再用 AI 补全词库固定的那几项（释义、音标、例句、考纲、话题、词根词缀 + 构词逻辑、词族），缺什么补什么；
 * 3. 改过的写回词库和释义库（persistEnriched）。
 *
 * 原来阅读助手补词条用的是自己另写的一段提示词，格式和词库不一样（没有词根词缀、词族、考纲、话题），
 * 从阅读里补出来的词到哪都看不到构词。现在阅读里展开详情、生成笔记都走这里。
 *
 * 原地改传进来的词条（应当是词库里的那个对象，界面跟着更新）。返回改过的。
 */
export async function completeLikeLibrary(words: WordItem[]): Promise<WordItem[]> {
  const list = words.filter(Boolean)
  if (!list.length) return []
  const changed = new Set<WordItem>()
  const { enrichFromLocalOnly } = await import('./enrichment')
  for (const w of list) {
    try { if (await enrichFromLocalOnly(w)) changed.add(w) } catch { /* 本地没有就算了 */ }
  }
  const { isAiConfigured } = await import('./aiSettings')
  if (isAiConfigured()) {
    const { enrichWordsWithAi, needsAiEnrich } = await import('./aiEnrich')
    const targets = list.filter(w => needsAiEnrich(w))
    if (targets.length) for (const w of await enrichWordsWithAi(targets)) changed.add(w)
  }
  const out = [...changed]
  if (out.length) {
    const { persistEnriched } = await import('./enrichPersist')
    await persistEnriched(out)
  }
  return out
}

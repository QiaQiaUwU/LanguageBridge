/**
 * 词条信息补全的统一出口。
 *
 * 释义、音标、例句、考纲、话题、词根、词族这些信息，项目里只有一个准：释义库（resources/word_explanations）。
 * 补全只有一条路：先查本地释义库，本地没有的交给 AI 补全（设置 → AI 补全 用的 aiEnrichRunner），
 * 结果写回本地库、后端、释义库三处（persistEnriched）。
 * 原来设置页、Agent、阅读助手各补各的：Agent 和阅读助手补完只改了内存和本机，不回写释义库，
 * 下次重建缓存就被盖回去，看起来「补了也没释义」。现在三处都走这里。
 */
import type { WordItem } from '@/shared/types/WordItem'
import * as be from './backendClient'
import { wordDB } from './database'
import { isAiConfigured } from './aiSettings'

export async function persistEnriched(changed: WordItem[]): Promise<void> {
  if (!changed.length) return
  await wordDB.saveWordsBulk(JSON.parse(JSON.stringify(changed)))
  await be.beBulkSaveWords(changed)
  try {
    /**
     * 回写释义库时要带上全部七项。
     *
     * 之前只回写了考纲/话题/词根/词族四项 —— 释义、音标、例句只进了
     * data/words.json 这个缓存。而 resources/word_explanations/ 才是准，
     * 下次重扫或重建缓存就把缓存里那份盖回去了，
     * 表现出来就是「跑完一千七百多，刷新一下数字一点没变」，白跑。
     *
     * meanings 要转成释义库的 pos_definitions 结构（pos / definition_zh /
     * definition_en），字段名对不上就等于没写。
     */
    await be.bePatchWordLibrary(changed.map(w => ({
      word: w.word,
      exam_tags: w.tags,
      topics: w.topics,
      morphemes: w.morphemes,
      word_family: w.word_family,
      phonetic: w.phonetic,
      pos_definitions: (w.meanings || []).map(m => ({
        pos: m.partOfSpeech || '',
        definition_zh: m.chinese || '',
        definition_en: (m as any).english || ''
      })),
      example_sentences: w.example_sentences || []
    })))
  } catch {
  }
}


/** 缺不缺基本信息（释义） */
const lacksMeaning = (w: WordItem) => !(w.meanings || []).some(m => (m.chinese || '').trim())

/**
 * 补全一批词：先本地释义库（不联网、不花钱），再交给统一的 AI 补全（缺什么补什么）。
 * 词条对象就地更新（传进来的是词库里的响应式对象，页面马上能看到），并写回三处。
 * 返回本地补了几个、AI 补了几个（null = 没配 AI；busy = 已经有一轮 AI 补全在跑，这批等它跑完再补）
 */
export async function enrichThroughLibrary(targets: WordItem[]): Promise<{ local: number; ai: number | null; busy?: boolean }> {
  const { enrichFromLocalOnly } = await import('./enrichment')
  const local: WordItem[] = []
  for (const w of targets) if (lacksMeaning(w) && await enrichFromLocalOnly(w)) local.push(w)
  await persistEnriched(local)
  if (!isAiConfigured()) return { local: local.length, ai: null }
  const { startAiRun, aiRunState } = await import('./aiEnrichRunner')
  if (aiRunState.running.value) return { local: local.length, ai: 0, busy: true }
  await startAiRun({ targets, onBatchDone: persistEnriched })
  return { local: local.length, ai: aiRunState.saved.value }
}

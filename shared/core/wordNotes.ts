/**
 * 一个单词的笔记：散落在各处的、跟这个词有关的记录，按条收拢到一起。
 *
 *   word.notesLog   这个词自己的笔记流水：AI 讲解存的、单词详情里手写的（跟着词条一起存、一起同步）
 *   word.userNote   练习卡片上「笔记」按钮写的那一条
 *   文章里的划线     阅读助手里给这个词（含变形）划过线、并在划线上写了笔记的
 *
 * 单词详情的「笔记」页就是把这三处拼成一条条按时间排的列表。
 */
import type { WordItem, WordNoteEntry } from '../types/WordItem.ts'
import { tokenIsWord } from './studyPlan.ts'

export interface ShownNote {
  key: string
  text: string
  source: string
  at: string
  /** 来自哪篇文章（划线笔记、或者在读那篇时存的讲解） */
  articleTitle?: string
  articleId?: string
  /** 只有 notesLog 里的能在单词详情里删 */
  deletable: boolean
}

export async function addWordNote(
  wordStore: any,
  word: string,
  entry: { text: string; source: string; articleId?: string; articleTitle?: string }
): Promise<WordItem | null> {
  const w = word.trim()
  const text = entry.text.trim()
  if (!w || !text) return null
  const now = new Date().toISOString()
  let hit: WordItem | undefined = wordStore.words.find((x: WordItem) => x.word.toLowerCase() === w.toLowerCase())
  if (!hit) {
    hit = {
      id: `w-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      word: w, phonetic: '', meanings: [], status: 'unmarked', source: entry.source,
      createdAt: now, updatedAt: now
    } as any
    await wordStore.addWord(hit)
  }
  const note: WordNoteEntry = { id: `n-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, text, source: entry.source, at: now, articleId: entry.articleId, articleTitle: entry.articleTitle }
  await wordStore.updateWordFields(hit!.id, { notesLog: [...(hit!.notesLog || []), note] } as any)
  return hit!
}

export async function removeWordNote(wordStore: any, wordId: string, noteId: string) {
  const hit: WordItem | undefined = wordStore.words.find((x: WordItem) => x.id === wordId)
  if (!hit) return
  await wordStore.updateWordFields(wordId, { notesLog: (hit.notesLog || []).filter(n => n.id !== noteId) } as any)
}

/** 把一个词的笔记从三处收拢起来，新的在前 */
export function collectWordNotes(word: WordItem, articles: any[] = []): ShownNote[] {
  const out: ShownNote[] = []
  for (const n of word.notesLog || []) {
    out.push({ key: n.id, text: n.text, source: n.source, at: n.at, articleId: n.articleId, articleTitle: n.articleTitle, deletable: true })
  }
  if (word.userNote?.trim()) {
    out.push({ key: 'user', text: word.userNote.trim(), source: '练习笔记', at: word.updatedAt || '', deletable: false })
  }
  for (const a of articles) {
    if (a?.isBook) continue
    for (const m of a?.marks || []) {
      const note = String(m?.note || '').trim()
      const txt = String(m?.text || '').trim()
      if (!note || !txt) continue
      if (txt.toLowerCase() !== word.word.toLowerCase() && !tokenIsWord(txt, word.word)) continue
      out.push({ key: `${a.id}:${m.id}`, text: note, source: '阅读划线', at: m.createdAt || a.updatedAt || '', articleId: a.id, articleTitle: a.title, deletable: false })
    }
  }
  return out.sort((x, y) => String(y.at).localeCompare(String(x.at)))
}

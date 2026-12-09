/**
 * 句子重排以后（一行拆成几行、几行并成一行），按句号存的东西跟着挪。
 *
 * 按句号存的有：划线（sentIdx + 句内位置）、默写草稿（recallDrafts）、章内大纲（chapters.sentenceIndex）、
 * 书签（lastChapter）、造句题库里词伙的位置（makeBank 的 at：「文章 id:句号」）、
 * 笔记里词条的链接（data-art + data-sent-idx）、造句勾的小标题和范文默写的草稿（localStorage 的键）。
 * 漏挪一样，划线就落到别的词上、笔记点了跳错句、默写草稿配到别的句子。
 *
 * map 由 outlineBook.restructureSentences 给出。纯逻辑，node 里直接测（tests/sentencePair.check.ts）。
 */
import type { Article, ArticleMark } from '../types/Article'
import type { RowMap } from './outlineBook.ts'
import { splitEnglishSentences } from './textSplit.ts'

/** 旧句号 → 新句号（拆开的取第一行；越界原样返回） */
export function remapIndex(i: number, map: RowMap): number {
  const spans = map[i]
  return spans?.length ? spans[0].to : i
}

/**
 * 划线跟着挪：按旧句子里的字落在哪一段算新位置，再拿划线的原文核对一遍；
 * 对不上就在这一行拆出来的几行里找原文；还找不到就丢掉（留着只会划在别的字上）。
 */
export function remapMarks(marks: ArticleMark[], map: RowMap, next: { en: string }[]): ArticleMark[] {
  const out: ArticleMark[] = []
  for (const m of marks) {
    if (m.sentIdx == null || m.sentIdx < 0 || !map[m.sentIdx]) { out.push(m); continue }
    const spans = map[m.sentIdx]
    const ls = m.localStart ?? 0
    const text = m.text || ''
    let hit: { to: number; at: number } | null = null
    const span = spans.find(sp => ls >= sp.from && ls < sp.end)
    if (span) {
      const at = span.at + (ls - span.from)
      if (next[span.to]?.en.slice(at, at + text.length) === text) hit = { to: span.to, at }
    }
    if (!hit && text) {
      for (const sp of spans) {
        const p = next[sp.to]?.en.indexOf(text) ?? -1
        if (p >= 0) { hit = { to: sp.to, at: p }; break }
      }
    }
    if (!hit) continue
    out.push({ ...m, sentIdx: hit.to, localStart: hit.at, localEnd: hit.at + text.length })
  }
  return out
}

/**
 * 默写草稿：一对一照搬；几行并成一行的接起来；一行拆成几行的，写的也按句拆开，句数对得上就分过去，对不上整段放第一行（不丢）。
 */
export function remapRecallDrafts(drafts: Record<number, string>, map: RowMap): Record<number, string> {
  const out: Record<number, string> = {}
  const put = (k: number, v: string) => { out[k] = out[k] ? `${out[k]} ${v}` : v }
  for (const [key, val] of Object.entries(drafts || {})) {
    const i = Number(key)
    const v = String(val || '').trim()
    if (!v) continue
    const spans = (map[i] || []).filter((sp, k, arr) => arr.findIndex(x => x.to === sp.to) === k)
    if (!spans.length) { put(i, v); continue }
    if (spans.length === 1) { put(spans[0].to, v); continue }
    const parts = splitEnglishSentences(v)
    if (parts.length === spans.length) spans.forEach((sp, k) => put(sp.to, parts[k]))
    else put(spans[0].to, v)
  }
  return out
}

/** 一篇文章自己身上按句号存的：划线、默写、大纲、书签、本篇题库里指向本篇的词伙位置 */
export function remapArticle(a: Article, next: Article['sentences'], map: RowMap): Article {
  const at = (x: string) => {
    const k = x.lastIndexOf(':')
    return x.slice(0, k) === a.id ? `${a.id}:${remapIndex(Number(x.slice(k + 1)), map)}` : x
  }
  return {
    ...a,
    sentences: next,
    ...(a.marks ? { marks: remapMarks(a.marks, map, next) } : {}),
    ...(a.recallDrafts ? { recallDrafts: remapRecallDrafts(a.recallDrafts, map) } : {}),
    ...(a.chapters ? { chapters: a.chapters.map(c => ({ ...c, sentenceIndex: remapIndex(c.sentenceIndex, map) })) } : {}),
    ...(typeof a.lastChapter === 'number' ? { lastChapter: remapIndex(a.lastChapter, map) } : {}),
    ...(a.makeBank ? { makeBank: a.makeBank.map(b => ({ ...b, at: b.at.map(at) })) } : {})
  }
}

/** 别的章的题库里指向这一篇的词伙位置 */
export function remapMakeBankRefs(bank: Article['makeBank'], articleId: string, map: RowMap): Article['makeBank'] {
  if (!bank) return bank
  let changed = false
  const next = bank.map(b => {
    const at = b.at.map(x => {
      const k = x.lastIndexOf(':')
      if (x.slice(0, k) !== articleId) return x
      const y = `${articleId}:${remapIndex(Number(x.slice(k + 1)), map)}`
      if (y !== x) changed = true
      return y
    })
    return { ...b, at }
  })
  return changed ? next : bank
}

/**
 * 笔记里的词条链接：<a class="note-mark-link" data-art="文章" data-sent-idx="N">。
 * 整本一份的笔记里各章的词条混在一起，只挪 data-art 是这一篇的；
 * ownNote = 这份笔记就是这一篇自己的（单篇、或按章分页的那一页），没写 data-art 的也算它的。
 */
export function remapNoteHtml(html: string, articleId: string, map: RowMap, ownNote: boolean): string {
  if (!html || !html.includes('data-sent-idx')) return html
  return html.replace(/<a\b[^>]*\bdata-sent-idx="(-?\d+)"[^>]*>/g, (tag, n: string) => {
    const art = /\bdata-art="([^"]*)"/.exec(tag)?.[1]
    if (art ? art !== articleId : !ownNote) return tag
    const i = Number(n)
    if (i < 0) return tag
    return tag.replace(/\bdata-sent-idx="-?\d+"/, `data-sent-idx="${remapIndex(i, map)}"`)
  })
}

/** 「文章 id:句号」这种键（造句勾的小标题）；句号 -1（整章）不动 */
export function remapKey(key: string, articleId: string, map: RowMap): string {
  const k = key.lastIndexOf(':')
  if (k < 0 || key.slice(0, k) !== articleId) return key
  const i = Number(key.slice(k + 1))
  return i < 0 ? key : `${articleId}:${remapIndex(i, map)}`
}

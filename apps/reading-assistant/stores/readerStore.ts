import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { wordDB } from '@/shared/core/database'
import * as be from '@/shared/core/backendClient'
import { trackSync } from '@/shared/core/syncStatus'
import type { Article, ArticleGroup } from '@/shared/types/Article'
import { planLibrary } from '@/shared/core/examLibrary'
import { mergeRecords, readIdSet, writeIdSet, addTombstones, readTombstones, removeTombstones } from '@/shared/core/articleSync'

export const useReaderStore = defineStore('reader', () => {
  const articles = ref<Article[]>([])
  const groups = ref<ArticleGroup[]>([])
  const currentId = ref<string | null>(null)
  const isLoading = ref(false)
  const backendReachable = ref(false)

  const current = computed(() => articles.value.find(a => a.id === currentId.value) || null)

  /*
   * 2026-12-02 文章和后端双向合并（照词库 wordStore 的做法）。
   *
   * 原来后端能连上时，界面直接换成后端那份 —— 后端没起来那阵子存的文章、改的内容只在浏览器 IndexedDB 里，
   * 下次后端起来一打开就看不见了（IndexedDB 里其实还在，但界面不显示、也不会再补传），这就是「文章丢了」。
   * 现在：按 id 合并、同一篇取 updatedAt 新的；本地有而后端没有、或者本地更新的，补传上去；
   * 删过的记墓碑，不会被另一边灌回来；存后端失败的记下来，后端恢复后自动重传。
   */
  const PENDING_KEY = 'lb-article-pending'
  const TOMB_KEY = 'lb-deleted-article-ids'
  const GROUP_TOMB_KEY = 'lb-deleted-article-group-ids'

  async function pushArticle(a: Article): Promise<boolean> {
    const ok = await be.beSaveArticle(a)
    const pend = readIdSet(PENDING_KEY)
    if (ok) pend.delete(a.id)
    else pend.add(a.id)
    writeIdSet(PENDING_KEY, pend)
    return ok
  }

  /** 存后端失败过的文章，后端恢复后重传。返回还剩几篇没传上 */
  async function flushPending(): Promise<number> {
    const pend = readIdSet(PENDING_KEY)
    for (const id of [...pend]) {
      const a = articles.value.find(x => x.id === id)
      if (!a) { pend.delete(id); continue }
      if (!(await be.beSaveArticle(a))) break
      pend.delete(id)
    }
    writeIdSet(PENDING_KEY, pend)
    return pend.size
  }
  if (typeof window !== 'undefined') {
    setInterval(() => { if (readIdSet(PENDING_KEY).size) void flushPending() }, 60_000)
  }

  async function loadArticles() {
    isLoading.value = true
    try {
      const [beArticles, beGroups] = await Promise.all([be.beListArticles(), be.beListArticleGroups()])
      if (beArticles !== null && beGroups !== null) {
        const localA = await wordDB.getAllArticles()
        const localG = await wordDB.getAllArticleGroups()
        const ma = mergeRecords(beArticles, localA, readTombstones(TOMB_KEY), readIdSet(PENDING_KEY))
        const mg = mergeRecords(beGroups, localG, readTombstones(GROUP_TOMB_KEY))
        articles.value = ma.list
        groups.value = mg.list
        backendReachable.value = true
        for (const a of ma.toLocal) await wordDB.saveArticle(JSON.parse(JSON.stringify(a)))
        for (const g of mg.toLocal) await wordDB.saveArticleGroup(JSON.parse(JSON.stringify(g)))
        if (ma.toRemote.length || mg.toRemote.length) {
          console.log(`[文章] 本地有 ${ma.toRemote.length} 篇后端没有或更新，补传`)
          for (const g of mg.toRemote) await be.beSaveArticleGroup(g)
          for (const a of ma.toRemote) await pushArticle(a)
        }
        void flushPending()
      } else {
        articles.value = await wordDB.getAllArticles()
        groups.value = await wordDB.getAllArticleGroups()
        backendReachable.value = false
      }
    } finally {
      isLoading.value = false
    }
  }

  async function saveArticle(article: Article) {
    article.updatedAt = new Date().toISOString()
    await wordDB.saveArticle(JSON.parse(JSON.stringify(article)))
    const idx = articles.value.findIndex(a => a.id === article.id)
    /**
     * 整个替换，不用 Object.assign。
     *
     * Object.assign 是就地合并：整理之后句子数变少、或者某些字段被删掉时，
     * 旧值会留在对象上，界面看到的还是老样子 —— "重新整理完打开还是原样"
     * 就是这么来的。
     */
    if (idx >= 0) articles.value[idx] = { ...article }
    else articles.value.unshift({ ...article })
    trackSync('beSaveArticle', pushArticle(article))
  }

  async function deleteArticle(id: string) {
    addTombstones(TOMB_KEY, [id])
    await wordDB.deleteArticle(id)
    articles.value = articles.value.filter(a => a.id !== id)
    if (currentId.value === id) currentId.value = null
    trackSync('beDeleteArticle', be.beDeleteArticle(id))
  }

  async function deleteArticles(ids: string[]) {
    addTombstones(TOMB_KEY, ids)
    for (const id of ids) await wordDB.deleteArticle(id)
    const idSet = new Set(ids)
    articles.value = articles.value.filter(a => !idSet.has(a.id))
    if (currentId.value && idSet.has(currentId.value)) currentId.value = null
    for (const id of ids) trackSync('beDeleteArticle', be.beDeleteArticle(id))
  }

  function selectArticle(id: string | null) {
    currentId.value = id
  }

  async function createGroup(name: string): Promise<ArticleGroup> {
    const now = new Date().toISOString()
    const group: ArticleGroup = { id: `ag-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, name: name.trim() || '未命名分组', createdAt: now, updatedAt: now }
    await wordDB.saveArticleGroup(JSON.parse(JSON.stringify(group)))
    groups.value.push(group)
    trackSync('beSaveArticleGroup', be.beSaveArticleGroup(group))
    return group
  }

  /** 改分组的任意字段（书的章节顺序、读到第几章都走这里） */
  async function updateGroup(id: string, patch: Partial<ArticleGroup>) {
    const g = groups.value.find(x => x.id === id)
    if (!g) return
    Object.assign(g, patch)
    g.updatedAt = new Date().toISOString()
    await wordDB.saveArticleGroup(JSON.parse(JSON.stringify(g)))
    trackSync('beSaveArticleGroup', be.beSaveArticleGroup(g))
  }

  async function renameGroup(id: string, name: string) {
    const g = groups.value.find(x => x.id === id)
    if (!g) return
    g.name = name.trim() || g.name
    g.updatedAt = new Date().toISOString()
    await wordDB.saveArticleGroup(JSON.parse(JSON.stringify(g)))
    trackSync('beSaveArticleGroup', be.beSaveArticleGroup(g))
  }

  function articlesOfGroup(groupId: string) {
    return articles.value
      .filter(a => a.groupId === groupId)
      .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''))
  }

  /**
   * 书的分章笔记。
   *
   * key 有两种来源，必须都认：
   *  - 新模型：书本身是一条 isBook 的文章，key 是那条文章的 id
   *  - 旧模型：书 = 一个分组，key 是分组 id
   *
   * 原来只按分组查，`groups.find(...)` 找不到就直接 return ——
   * 新模型下笔记从来没被保存过，而且一声不吭。
   */
  function getBookNote(key: string, page: number): string {
    const book = articles.value.find(a => a.id === key && a.isBook)
    if (book) return book.chapterNotes?.[page] ?? ''
    const g = groups.value.find(x => x.id === key)
    return g?.bookNotes?.[page] ?? ''
  }

  async function saveBookNote(key: string, page: number, html: string) {
    // 新模型：存在书那条文章记录上
    const book = articles.value.find(a => a.id === key && a.isBook)
    if (book) {
      const notes = [...(book.chapterNotes || [])]
      while (notes.length <= page) notes.push('')
      notes[page] = html
      await saveArticle({ ...book, chapterNotes: notes })
      return
    }

    // 旧模型：存在分组上
    const g = groups.value.find(x => x.id === key)
    if (!g) {
      console.warn('[笔记] 找不到这本书，笔记没保存：', key)
      return
    }
    const notes = [...(g.bookNotes || [])]
    while (notes.length <= page) notes.push('')
    notes[page] = html
    g.bookNotes = notes
    g.updatedAt = new Date().toISOString()
    await wordDB.saveArticleGroup(JSON.parse(JSON.stringify(g)))
    trackSync('beSaveArticleGroup', be.beSaveArticleGroup(g))
  }

  async function deleteGroup(id: string) {
    addTombstones(GROUP_TOMB_KEY, [id])
    await wordDB.deleteArticleGroup(id)
    groups.value = groups.value.filter(g => g.id !== id)
    trackSync('beDeleteArticleGroup', be.beDeleteArticleGroup(id))
    for (const a of articles.value) {
      if (a.groupId === id) {
        a.groupId = undefined
        await saveArticle(a)
      }
    }
  }

  /**
   * 移动到分组。
   *
   * 书要带着它的章节一起走：章节也是独立的文章记录，
   * 只改书那一条的话，章节仍然留在「未分组」，分组计数和筛选都对不上。
   */
  async function moveArticlesToGroup(ids: string[], groupId: string | undefined) {
    const idSet = new Set(ids)
    for (const a of articles.value) {
      if (!idSet.has(a.id)) continue
      a.groupId = groupId
      await saveArticle(a)
      if (a.isBook && a.chapterIds?.length) {
        const chapters = new Set(a.chapterIds)
        for (const c of articles.value) {
          if (chapters.has(c.id) && c.groupId !== groupId) {
            c.groupId = groupId
            await saveArticle(c)
          }
        }
      }
    }
  }

  async function restoreFromBackend(): Promise<{ articlesRestored: number; groupsRestored: number; backendReachable: boolean }> {
    const beGroups = await be.beListArticleGroups()
    const beArticles = await be.beListArticles()
    if (beGroups === null && beArticles === null) {
      return { articlesRestored: 0, groupsRestored: 0, backendReachable: false }
    }
    let groupsRestored = 0
    let articlesRestored = 0
    if (beGroups) {
      for (const g of beGroups) {
        if (!groups.value.find(x => x.id === g.id)) {
          await wordDB.saveArticleGroup(JSON.parse(JSON.stringify(g)))
          groups.value.push(g)
          groupsRestored++
        }
      }
    }
    if (beArticles) {
      for (const a of beArticles) {
        if (!articles.value.find(x => x.id === a.id)) {
          await wordDB.saveArticle(JSON.parse(JSON.stringify(a)))
          articles.value.push(a)
          articlesRestored++
        }
      }
    }
    return { articlesRestored, groupsRestored, backendReachable: true }
  }

  /**
   * 真题整理：同名的「题目」和「原文」合成一篇，系列真题收进对应的书（《剑雅20》）。
   * 导入后、打开阅读助手时、Agent 要求时都走这一个。返回做了什么，给提示和 Agent 用。
   */
  let organizing: Promise<{ merged: string[]; shelved: string[] }> | null = null
  function organizeExams() {
    if (organizing) return organizing
    organizing = (async () => {
      const plan = planLibrary(articles.value as any)
      const gone = new Set(plan.deleted)
      for (const m of plan.merged) await saveArticle(m as Article)
      for (const id of plan.deleted) await deleteArticle(id)
      // 被并掉的那篇如果在某本书的章节表里，拿掉
      for (const b of articles.value.filter(x => x.isBook && x.chapterIds?.some(id => gone.has(id)))) {
        await saveArticle({ ...b, chapterIds: b.chapterIds!.filter(id => !gone.has(id)) })
      }
      const shelved: string[] = []
      for (const sh of plan.shelves) {
        /*
         * 书的章节笔记是按下标存的（chapterNotes[i]）。章节重新排序、从分册书搬过来时，
         * 先按章节 id 记下每条笔记，排好之后再按新顺序放回去，笔记跟着章节走。
         */
        const noteById = new Map<string, string>()
        for (const b of articles.value.filter(x => x.isBook && (x.id === sh.book.id || sh.emptied.includes(x.id)))) {
          ;(b.chapterIds || []).forEach((id, k) => { const n = b.chapterNotes?.[k]; if (n) noteById.set(id, n) })
        }
        const ids = sh.book.chapterIds || []
        const chapterNotes = ids.map(id => noteById.get(id) || '')
        const book = { ...(sh.book as Article), chapterNotes: chapterNotes.some(Boolean) ? chapterNotes : sh.book.chapterNotes }
        await saveArticle(book)
        for (const id of sh.attach) {
          const a = articles.value.find(x => x.id === id)
          if (a) { await saveArticle({ ...a, partOfBook: book.id, groupId: book.groupId }); shelved.push(a.title) }
        }
        // 搬空了的分册书（以前一册一本的《剑雅20》）删掉
        for (const id of sh.emptied) {
          if (articles.value.find(x => x.id === id)?.isBook) await deleteArticle(id)
        }
      }
      return { merged: plan.merged.map(m => m.title), shelved }
    })().finally(() => { organizing = null })
    return organizing
  }

  /** 回收站里恢复了这些（后端已经放回去了）：撤掉墓碑，重新合并一次 */
  async function undelete(ids: string[]) {
    removeTombstones(TOMB_KEY, ids)
    await loadArticles()
  }

  return {
    undelete,
    flushPending,
    organizeExams,
    articles,
    groups,
    currentId,
    current,
    isLoading,
    backendReachable,
    loadArticles,
    saveArticle,
    deleteArticle,
    deleteArticles,
    selectArticle,
    createGroup,
    updateGroup,
    articlesOfGroup,
    getBookNote,
    saveBookNote,
    renameGroup,
    deleteGroup,
    moveArticlesToGroup,
    restoreFromBackend
  }
})

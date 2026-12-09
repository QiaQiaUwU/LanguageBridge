/**
 * 阅读里划出来的生词收进哪个词表。
 *
 * 两层：词库（词汇中心的一张卡片）→ 分类（这个词出自哪一篇）。
 *   - 书里的一章：词库 = 书名（《剑桥雅思真题》），分类 = 这一章（「剑雅19 Test 1-Passage 3」）
 *   - 不在书里、在文章文件夹里：词库 = 文件夹名，分类 = 这篇文章
 *   - 不在书里也不在文件夹里：词库 = 文章名，不再分一层
 *   - 手动指定的词表：词库 = 那个词表，分类 = 这篇
 * ~~书里的章节跟着书走、词表叫书名、根是文件夹或「未分组生词」~~（2026-11-05 推翻：用户明确不要「未分组生词」，
 *  书叫什么就进哪个词库，下面的分类是哪篇文章；原来所有剑雅的词都挤在「未分组生词 → 剑桥雅思真题」一个分类里）。
 * 原来的「书名词表」用 relocateReadingVocab 按词出自哪一章拆开搬过去。
 */
export const UNGROUPED_ROOT = 'book-notes-ungrouped'
const AUTO_ROOT_PREFIX = 'book-notes-'
const LIST_PREFIX = 'book-reading-'

export interface VocabTarget {
  rootId: string
  rootName: string
  rootDesc: string
  /** 根是自动建的（文件夹同名 / 未分组），不是用户手动指定的词表 */
  autoRoot: boolean
  listId: string
  listName: string
  listDesc: string
  /** 这篇是书里的一章，生词记在书上 */
  viaBook: boolean
}

/** 这篇文章的生词归谁：书里的章节归书，其余归自己 */
export function vocabOwner(a: Article, reader: ReaderStore): Article {
  if (a.partOfBook) {
    const book = reader.articles.find(x => x.id === a.partOfBook)
    if (book) return book
  }
  return a
}

export function vocabTargetOf(a: Article, reader: ReaderStore, words: WordStore): VocabTarget {
  const owner = vocabOwner(a, reader)
  const viaBook = owner.id !== a.id
  const listId = LIST_PREFIX + a.id
  const listName = a.title
  const listDesc = viaBook ? `《${owner.title}》里「${a.title}」的标注生词` : `文章《${a.title}》的标注生词`

  // 手动指定的词表：书上指定的优先，其次是这一章自己的
  const manualId = [owner.vocabBookId, a.vocabBookId].find(id => id && words.groups.some(g => g.id === id))
  if (manualId) {
    const g = words.groups.find(x => x.id === manualId)!
    return { rootId: manualId, rootName: g.name, rootDesc: g.description || '', autoRoot: false, listId, listName, listDesc, viaBook }
  }
  // 书里的一章：词库就是这本书
  if (viaBook || owner.isBook) {
    return { rootId: `${AUTO_ROOT_PREFIX}for-book-${owner.id}`, rootName: owner.title, rootDesc: `《${owner.title}》里划线的生词`, autoRoot: true, listId, listName, listDesc, viaBook }
  }
  const folder = a.groupId ? reader.groups.find(g => g.id === a.groupId) : null
  if (folder) {
    return { rootId: `${AUTO_ROOT_PREFIX}for-artgroup-${folder.id}`, rootName: folder.name, rootDesc: `文章文件夹「${folder.name}」里划线的生词`, autoRoot: true, listId, listName, listDesc, viaBook }
  }
  // 单篇文章：词库就是这篇，不再套一层同名分类
  const rootId = `${AUTO_ROOT_PREFIX}for-art-${a.id}`
  return { rootId, rootName: a.title, rootDesc: listDesc, autoRoot: true, listId: rootId, listName: a.title, listDesc, viaBook }
}

/** 建好（或校正）两层词表，返回下层词表的 id */
export async function ensureVocabTarget(t: VocabTarget, words: WordStore): Promise<string> {
  const now = new Date().toISOString()
  const root = words.groups.find(g => g.id === t.rootId)
  if (!root) {
    await words.createGroup({ id: t.rootId, name: t.rootName, description: t.rootDesc, wordIds: [], createdAt: now, updatedAt: now })
  } else if (t.autoRoot && root.name !== t.rootName) {
    // 文件夹改了名，词表跟着改
    await words.updateGroup(t.rootId, { name: t.rootName })
  }
  if (t.listId === t.rootId) return t.rootId
  const list = words.groups.find(g => g.id === t.listId)
  if (!list) {
    await words.createGroup({
      id: t.listId, name: t.listName, description: t.listDesc, parentId: t.rootId,
      wordIds: [], createdAt: now, updatedAt: now
    })
  } else {
    const patch: Record<string, string> = {}
    if (list.parentId !== t.rootId) patch.parentId = t.rootId
    if (list.name !== t.listName) patch.name = t.listName
    if (Object.keys(patch).length) await words.updateGroup(t.listId, patch)
  }
  return t.listId
}

/**
 * 把已有的阅读生词词表搬到该在的位置。
 *
 * 两种情况要搬：
 *  - 书里的章节原来各开一个词表 → 并进书的词表，章节词表删掉
 *  - 文章 / 书换了文件夹，词表还挂在旧的根下 → 挂到新根下
 * 词从旧根里拿掉（旧根下别的词表还用着的除外），自动建的根空了就删掉。
 * 幂等：已经在对的位置的不动。返回搬了几个词。
 */
let relocating: Promise<number> | null = null
export function relocateReadingVocab(words: WordStore, reader: ReaderStore): Promise<number> {
  // 词汇中心和阅读助手都会调；同时进来的共用一次，别两边一起搬
  if (!relocating) relocating = doRelocate(words, reader).finally(() => { relocating = null })
  return relocating
}

/** 这个词出自书里的哪一章：先看词条记的来源（「阅读：标题」），再看哪一章划过它 */
function chapterOf(w: any, chapters: Article[]): Article | null {
  const src = String(w?.source || '').replace(/^阅读[:：]\s*/, '')
  const bySrc = src ? chapters.find(c => c.title === src) : null
  if (bySrc) return bySrc
  const word = String(w?.word || '').toLowerCase()
  return chapters.find(c => (c.marks || []).some((m: any) => !m.style && String(m.text || '').toLowerCase() === word)) || null
}

async function doRelocate(words: WordStore, reader: ReaderStore): Promise<number> {
  let moved = 0
  const touchedRoots = new Set<string>()
  const lists = words.groups.filter(g => g.id.startsWith(LIST_PREFIX) && g.parentId)

  for (const g of lists) {
    const art = reader.articles.find(a => a.id === g.id.slice(LIST_PREFIX.length))
    if (!art) continue
    const oldRoot = g.parentId!
    const ids = [...g.wordIds]

    // 原来按整本书开的一个词表：按词出自哪一章拆到各章的分类里，拆不出来的留在书的词库里
    if (art.isBook) {
      const chapters = reader.articles.filter(c => c.partOfBook === art.id)
      const t0 = vocabTargetOf(chapters[0] || art, reader, words)
      for (const id of ids) {
        const w = words.words.find((x: any) => x.id === id)
        const ch = w ? chapterOf(w, chapters) : null
        const t = ch ? vocabTargetOf(ch, reader, words) : t0
        const lid = await ensureVocabTarget(t, words)
        if (ch) await words.addWordToGroup(id, lid)
        await words.addWordToGroup(id, t.rootId)
      }
      await words.deleteGroup(g.id)
      moved += ids.length
      if (oldRoot !== t0.rootId) touchedRoots.add(oldRoot)
      if (oldRoot !== t0.rootId) {
        const stillUsed = new Set(words.groups.filter(x => x.parentId === oldRoot).flatMap(x => x.wordIds))
        for (const id of ids) if (!stillUsed.has(id)) await words.removeWordFromGroup(id, oldRoot)
      }
      continue
    }

    const t = vocabTargetOf(art, reader, words)
    if (g.id === t.listId && g.parentId === t.rootId) continue
    await ensureVocabTarget(t, words)
    for (const id of ids) {
      if (t.listId !== t.rootId) await words.addWordToGroup(id, t.listId)
      await words.addWordToGroup(id, t.rootId)
    }
    if (g.id !== t.listId) await words.deleteGroup(g.id)
    moved += ids.length
    if (oldRoot !== t.rootId) {
      touchedRoots.add(oldRoot)
      const stillUsed = new Set(words.groups.filter(x => x.parentId === oldRoot).flatMap(x => x.wordIds))
      for (const id of ids) if (!stillUsed.has(id)) await words.removeWordFromGroup(id, oldRoot)
    }
  }

  // 自动建的根，搬空了就删掉（「未分组生词」搬空以后整个消失）；「未分组生词」里没被任何分类认领的词也挪不走时保留
  touchedRoots.add(UNGROUPED_ROOT)
  for (const rid of touchedRoots) {
    if (!rid.startsWith(AUTO_ROOT_PREFIX)) continue
    const root = words.groups.find(x => x.id === rid)
    const hasKids = words.groups.some(x => x.parentId === rid)
    if (root && !hasKids && !root.wordIds.length) await words.deleteGroup(rid)
  }
  return moved
}

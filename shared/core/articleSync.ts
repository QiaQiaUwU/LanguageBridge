/**
 * 文章 / 文章分组：浏览器 IndexedDB 和本机后端两份的合并（readerStore.loadArticles 用）。
 *
 * 2026-12-02：原来后端能连上就整个换成后端那份，后端没起来时存进浏览器的文章、改动，
 * 后端一恢复就从界面上消失，也不会补传 —— 用户说的「之前丢过」。
 * 规则和词库（wordStore.mergeById）一样：
 *  - 按 id 求并集；两边都有时取 updatedAt 新的
 *  - 本地有、后端没有的，或者本地更新的 → 补传后端（toRemote）
 *  - 后端更新的 → 写回本地（toLocal）
 *  - 删过的 id 记墓碑（30 天），不让另一边灌回来
 *  - 存后端失败过的 id（pending）：两边时间一样也算本地的，补传
 */

const TOMB_TTL = 30 * 24 * 3600 * 1000

function store(): Storage | null {
  try { return typeof localStorage !== 'undefined' ? localStorage : null } catch { return null }
}

export function readIdSet(key: string): Set<string> {
  try {
    const raw = JSON.parse(store()?.getItem(key) || '[]')
    return new Set(Array.isArray(raw) ? raw.map(String) : [])
  } catch { return new Set() }
}

export function writeIdSet(key: string, ids: Set<string>) {
  try { store()?.setItem(key, JSON.stringify([...ids])) } catch { /* 存不下：下次合并时按时间戳照样能补 */ }
}

export function readTombstones(key: string): Record<string, number> {
  try {
    const raw = JSON.parse(store()?.getItem(key) || '{}')
    const now = Date.now()
    const alive: Record<string, number> = {}
    for (const [id, at] of Object.entries(raw || {})) if (typeof at === 'number' && now - at < TOMB_TTL) alive[id] = at
    return alive
  } catch { return {} }
}

export function addTombstones(key: string, ids: string[]) {
  const cur = readTombstones(key)
  const now = Date.now()
  for (const id of ids) cur[id] = now
  try { store()?.setItem(key, JSON.stringify(cur)) } catch { /* 存不下就退化成老行为 */ }
}

export interface MergeResult<T> {
  list: T[]
  /** 要补传后端的 */
  toRemote: T[]
  /** 要写回本地 IndexedDB 的 */
  toLocal: T[]
}

export function mergeRecords<T extends { id: string; updatedAt?: string }>(
  remote: T[],
  local: T[],
  tombs: Record<string, number> = {},
  pending: Set<string> = new Set()
): MergeResult<T> {
  const byId = new Map<string, T>()
  const toRemote: T[] = []
  const toLocal: T[] = []
  const remoteAlive = remote.filter(r => r && r.id && !tombs[r.id])
  for (const r of remoteAlive) byId.set(r.id, r)
  const localIds = new Set<string>()
  for (const l of local) {
    if (!l?.id || tombs[l.id]) continue
    localIds.add(l.id)
    const r = byId.get(l.id)
    if (!r) { byId.set(l.id, l); toRemote.push(l); continue }
    const lt = l.updatedAt || ''
    const rt = r.updatedAt || ''
    if (lt > rt || (lt === rt && pending.has(l.id))) { byId.set(l.id, l); toRemote.push(l) }
    else if (rt > lt) toLocal.push(r)
  }
  for (const r of remoteAlive) if (!localIds.has(r.id)) toLocal.push(r)
  return { list: [...byId.values()], toRemote, toLocal }
}

/** 从回收站恢复：撤掉墓碑，下次合并时后端那份才会回到界面 */
export function removeTombstones(key: string, ids: string[]) {
  const cur = readTombstones(key)
  for (const id of ids) delete cur[id]
  try { store()?.setItem(key, JSON.stringify(cur)) } catch { /* 存不下就算了 */ }
}

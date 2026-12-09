<template>
  <!--
    数据管理（2026-12-02）：删掉的文章进回收站、看不见的章节、没用到的音频、还没传到后端的改动。
    删书时手滑可以在这里恢复；删掉以后后端还剩什么，这里一眼看清、能清干净。
  -->
  <section class="card">
    <h3 class="card-title">数据管理</h3>
    <p v-if="!backend" class="op-desc warn">后端未连接</p>

    <div class="op-row">
      <div class="op-info">
        <span class="op-name">回收站</span>
        <span class="op-desc">{{ trashTop.length }} 项 · {{ fmtSize(trashSize) }} · 30 天后清除</span>
      </div>
      <button class="ghost-btn" :disabled="!trash.length || busy" @click="purgeAll">清空</button>
    </div>
    <ul v-if="trashTop.length" class="dc-list">
      <li v-for="t in trashTop" :key="t.file" class="dc-item">
        <i :class="t.isBook ? 'ri-book-2-line' : 'ri-file-text-line'"></i>
        <span class="dc-title" :title="t.title">{{ t.title }}</span>
        <span class="dc-meta">{{ t.isBook ? `${kidsOf(t).length} 章 · ` : '' }}{{ fmtTime(t.deletedAt) }}</span>
        <button class="ghost-btn small" :disabled="busy" @click="restore(t)">恢复</button>
        <button class="ghost-btn small danger" :disabled="busy" @click="purge(t)">删除</button>
      </li>
    </ul>

    <div class="op-row">
      <div class="op-info">
        <span class="op-name">看不见的章节</span>
        <span class="op-desc">{{ orphans.length }} 篇</span>
      </div>
      <button class="ghost-btn" :disabled="!orphans.length || busy" @click="releaseOrphans">放回列表</button>
      <button class="ghost-btn danger" :disabled="!orphans.length || busy" @click="trashOrphans">删除</button>
    </div>
    <ul v-if="orphans.length" class="dc-list">
      <li v-for="o in orphans.slice(0, 8)" :key="o.id" class="dc-item">
        <i class="ri-file-unknow-line"></i>
        <span class="dc-title" :title="o.title">{{ o.title }}</span>
      </li>
      <li v-if="orphans.length > 8" class="dc-item dc-more">… {{ orphans.length - 8 }} 篇</li>
    </ul>

    <div class="op-row">
      <div class="op-info">
        <span class="op-name">没用到的音频</span>
        <span class="op-desc">{{ unusedMedia.length }} 个 · {{ fmtSize(unusedSize) }}</span>
      </div>
      <button class="ghost-btn danger" :disabled="!unusedMedia.length || busy" @click="purgeMedia">删除</button>
    </div>

    <div class="op-row">
      <div class="op-info">
        <span class="op-name">待传后端</span>
        <span class="op-desc">{{ pending }} 篇</span>
      </div>
      <button class="ghost-btn" :disabled="!pending || busy" @click="flush">重传</button>
    </div>
    <p v-if="msg" class="op-desc">{{ msg }}</p>
  </section>
</template>

<script setup lang="ts">
import { ref, computed, onMounted } from 'vue'
import { useReaderStore } from '@/apps/reading-assistant/stores/readerStore'
import { readIdSet } from '@/shared/core/articleSync'

interface TrashItem { file: string; deletedAt: number; size: number; id: string; title: string; isBook: boolean; partOfBook: string; chapters: number }
interface MediaItem { name: string; size: number; used: string }

const readerStore = useReaderStore()
const trash = ref<TrashItem[]>([])
const media = ref<MediaItem[]>([])
const backend = ref(true)
const busy = ref(false)
const msg = ref('')
const pending = ref(0)

async function getJson<T>(url: string, body?: unknown): Promise<T | null> {
  try {
    const res = await fetch(url, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    return res.ok ? await res.json() : null
  } catch { return null }
}

async function refresh() {
  if (!readerStore.articles.length) await readerStore.loadArticles()
  const [t, m] = await Promise.all([getJson<TrashItem[]>('/api/maintenance/trash'), getJson<MediaItem[]>('/api/maintenance/media')])
  backend.value = t !== null
  trash.value = t || []
  media.value = m || []
  pending.value = readIdSet('lb-article-pending').size
}
onMounted(refresh)

/** 回收站里的书和单篇；跟着书一起删的章收在书下面，不单列 */
const trashTop = computed(() => {
  const books = new Set(trash.value.filter(t => t.isBook).map(t => t.id))
  return trash.value.filter(t => !(t.partOfBook && books.has(t.partOfBook)))
})
function kidsOf(t: TrashItem) {
  return trash.value.filter(x => x.partOfBook === t.id)
}
const trashSize = computed(() => trash.value.reduce((n, t) => n + t.size, 0))

/** 章节的书不在了、或者书里已经没有它：列表里看不见，还占着地方 */
const orphans = computed(() => {
  const byId = new Map(readerStore.articles.map(a => [a.id, a]))
  return readerStore.articles.filter(a => {
    if (!a.partOfBook || a.isBook) return false
    const b = byId.get(a.partOfBook)
    return !b || !(b.chapterIds || []).includes(a.id)
  })
})

const unusedMedia = computed(() => media.value.filter(m => !m.used))
const unusedSize = computed(() => unusedMedia.value.reduce((n, m) => n + m.size, 0))

function fmtSize(n: number) {
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}
function fmtTime(t: number) {
  const d = new Date(t)
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

async function run(fn: () => Promise<string>) {
  busy.value = true
  try { msg.value = await fn() } finally { busy.value = false; await refresh() }
}

function restore(t: TrashItem) {
  return run(async () => {
    const files = [t.file, ...kidsOf(t).map(k => k.file)]
    const back = await getJson<{ id: string }[]>('/api/maintenance/trash/restore', { files })
    if (!back) return '恢复失败'
    await readerStore.undelete(back.map(a => a.id))
    return `已恢复《${t.title}》${t.isBook ? ` · ${back.length - 1} 章` : ''}`
  })
}
function purge(t: TrashItem) {
  if (!confirm(`彻底删除《${t.title}》？`)) return
  return run(async () => {
    const r = await getJson<{ removed: number }>('/api/maintenance/trash/purge', { files: [t.file, ...kidsOf(t).map(k => k.file)] })
    return r ? `已删除 ${r.removed} 篇` : '删除失败'
  })
}
function purgeAll() {
  if (!confirm(`清空回收站？${trash.value.length} 篇彻底删除`)) return
  return run(async () => {
    const r = await getJson<{ removed: number }>('/api/maintenance/trash/purge', { all: true })
    return r ? `已删除 ${r.removed} 篇` : '删除失败'
  })
}
function releaseOrphans() {
  return run(async () => {
    const list = orphans.value
    for (const a of list) await readerStore.saveArticle({ ...a, partOfBook: undefined })
    return `${list.length} 篇已放回列表`
  })
}
function trashOrphans() {
  if (!confirm(`删除 ${orphans.value.length} 篇看不见的章节？回收站可恢复`)) return
  return run(async () => {
    const ids = orphans.value.map(a => a.id)
    await readerStore.deleteArticles(ids)
    return `${ids.length} 篇已进回收站`
  })
}
function purgeMedia() {
  if (!confirm(`删除 ${unusedMedia.value.length} 个没用到的音频（${fmtSize(unusedSize.value)}）？删除后不能恢复`)) return
  return run(async () => {
    const r = await getJson<{ removed: number }>('/api/maintenance/media/purge', { names: unusedMedia.value.map(m => m.name) })
    return r ? `已删除 ${r.removed} 个音频` : '删除失败'
  })
}
function flush() {
  return run(async () => {
    const left = await readerStore.flushPending()
    return left ? `还有 ${left} 篇没传上` : '已全部传上'
  })
}
</script>

<style scoped>
/* 设置页的卡片样式是 scoped 的，子组件里的行拿不到，照着它写一份（用 token） */
.card-title { margin: 0 0 var(--space-xs); font-size: var(--text-base); font-weight: 600; }
.op-row {
  display: flex; align-items: center; gap: var(--space-sm); flex-wrap: wrap;
  padding: var(--space-sm) 0; border-top: 1px solid var(--c-line);
}
.op-row:first-of-type { border-top: none; }
.op-info { flex: 1; min-width: 220px; display: flex; flex-direction: column; gap: var(--space-2xs); }
.op-name { font-size: var(--text-sm); font-weight: 500; }
.op-desc { font-size: var(--text-xs); color: var(--c-text-2); line-height: 1.6; margin: 0; }
.op-desc.warn { color: var(--c-danger); }
.dc-list { list-style: none; margin: 0 0 var(--space-sm); padding: 0; display: flex; flex-direction: column; gap: var(--space-2xs); }
.dc-item {
  display: flex; align-items: center; gap: var(--space-xs);
  padding: var(--space-2xs) var(--space-xs); border-radius: var(--radius-sm);
  font-size: var(--text-sm); color: var(--c-text);
}
.dc-item:hover { background: var(--c-hover); }
.dc-item > i { color: var(--c-text-3); }
.dc-title { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dc-meta { color: var(--c-text-3); font-size: var(--text-xs); font-variant-numeric: tabular-nums; }
.dc-more { color: var(--c-text-3); }
</style>

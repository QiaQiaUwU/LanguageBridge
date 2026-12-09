<template>
  <div class="app-layout">
    <aside class="side-nav" data-own-scroll :class="{ collapsed: navCollapsed, 'toc-on': tocOn }">
      <div class="nav-head">
        <span v-if="!navCollapsed" class="logo">LanguageBridge</span>
      </div>

      <!-- 这一栏有两面：索引，和正在读的这本书的目录。目录的内容由阅读页送进 #nav-toc-slot -->
      <div id="nav-toc-slot" class="nav-toc"></div>

      <nav class="nav-list">
        <button v-if="navToc.has" class="nav-item nav-toc-entry" title="目录" @click="showToc">
          <i class="nav-icon ri-list-unordered"></i>
          <span v-if="!navCollapsed">目录</span>
        </button>
        <router-link
          v-for="it in navItems"
          :key="it.to"
          :to="it.to"
          class="nav-item"
          active-class="active"
          :title="it.label"
        >
          <i class="nav-icon" :class="it.icon"></i>
          <span v-if="!navCollapsed">{{ it.label }}</span>
        </router-link>

        <button class="nav-item nav-qr-btn" title="手机/平板连接" @click="openQR">
          <i class="nav-icon ri-qr-code-line"></i>
          <span v-if="!navCollapsed">手机连接</span>
        </button>
      </nav>

      <FoldToggle class="nav-fold" :folded="navCollapsed" title="导航" @update:folded="toggleNav" />
    </aside>

    <!-- 一直在 DOM 里（v-show）：阅读页把返回、换章 Teleport 进来，目标不能时有时无 -->
    <div v-show="readingArticleTitle" class="article-topbar">
      <div id="atb-start" class="atb-start"></div>
      <span class="header-article-title">{{ readingArticleTitle }}</span>
      <div id="atb-nav" class="atb-nav"></div>
      <!-- 阅读页的中英开关放这儿（2026-12-02），和笔记入口在同一边 -->
      <div id="atb-end" class="atb-end"></div>
      <!-- 笔记面板在右边，入口就放右边。原来按钮在最左、面板在最右，
           点一个东西结果对面弹出来，方向对不上。 -->
      <FoldToggle class="header-article-toggle" side="right" :folded="!readingSidePanelOpen" @update:folded="(v: boolean) => readingSidePanelOpen = !v" />
    </div>

    <div v-if="storagePersisted === false && !storagePersistDismissed" class="storage-warning">
      <span>未获持久化存储</span>
      <CloseButton class="storage-warning-close" @click="storagePersistDismissed = true" />
    </div>

    <div v-if="showQR" class="qr-overlay" @click.self="showQR = false">
      <div class="qr-box">
        <div class="qr-head"><span>手机/平板连接</span><CloseButton class="qr-close" @click="showQR = false" /></div>
        <div class="qr-img-wrap">
          <img v-if="qrUrl" :src="`https://api.qrserver.com/v1/create-qr-code/?size=200x200&margin=0&data=${encodeURIComponent(qrUrl)}`" alt="二维码" />
          <span v-else class="qr-loading">获取地址中…</span>
        </div>
        <p class="qr-url">{{ qrUrl || '获取中' }}</p>
        <p v-if="qrError" class="qr-error">{{ qrError }}</p>
      </div>
    </div>

    <main class="app-main">
      <!-- 阅读助手切走也不卸载：音频接着在后台播，整理、对轴任务也不中断 -->
      <router-view v-slot="{ Component }">
        <keep-alive include="ReadingAssistant">
          <component :is="Component" />
        </keep-alive>
      </router-view>
    </main>

    <div v-if="syncWarn" class="sync-warn" @click="dismissSyncWarn">{{ syncWarn }}</div>

    <!-- 浏览器版的定时提醒提示条：不用系统通知，那个弹一下就没了 -->
    <div v-if="reminderToast.length" class="remind-bar">
      <span class="rb-icon">⏰</span>
      <span class="rb-text">{{ reminderToast.map(r => r.label).join('、') }}</span>
      <button class="rb-close" @click="reminderToast = []">知道了</button>
    </div>

    <FloatingAgentButton />
    <!-- 长按单词打开的单词小窗口（词汇宇宙同款详解），全应用一个 -->
    <WordUniversePopup />
    <AgentPanel />
    <CornerStack />
  </div>
</template>

<script setup lang="ts">
import { onSyncStatus } from '@/shared/core/syncStatus'
import { beLastFailure } from '@/shared/core/backendClient'

import { ref, onMounted, watch, onUnmounted, computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useWordStore } from '@/shared/stores/wordStore'
import { useThemeStore } from '@/shared/stores/themeStore'
import FloatingAgentButton from './components/FloatingAgentButton.vue'
import WordUniversePopup from './components/WordUniversePopup.vue'
import AgentPanel from './components/AgentPanel.vue'
import CornerStack from './components/CornerStack.vue'
import { storagePersisted, storagePersistDismissed } from '@/shared/core/storagePersistence'
import { readingSidePanelOpen, readingArticleTitle } from '@/shared/core/readingPanelState'
import { navToc } from '@/shared/core/navPanelState'
import { agentPanelOpen } from '@/shared/core/agentPanelState'

const route = useRoute()
const router = useRouter()
const wordStore = useWordStore()
useThemeStore()

function goWordsIfNeeded() {
  if (route.path !== '/words') router.push('/words')
}

const showQR = ref(false)

const navCollapsed = ref(localStorage.getItem('lb-nav-collapsed') === '1')
function toggleNav() {
  navCollapsed.value = !navCollapsed.value
  localStorage.setItem('lb-nav-collapsed', navCollapsed.value ? '1' : '0')
}
/** 导航栏现在显示的是目录那一面（收成图标条时只显示索引） */
const tocOn = computed(() => navToc.has && navToc.show && !navCollapsed.value)
function showToc() {
  if (navCollapsed.value) toggleNav()
  navToc.show = true
}

const navItems = [
  { to: '/home', label: '主页', icon: 'ri-home-5-line' },
  { to: '/words', label: '词汇中心', icon: 'ri-book-2-line' },
  { to: '/universe', label: '词汇宇宙', icon: 'ri-globe-line' },
  { to: '/reading', label: '阅读助手', icon: 'ri-book-open-line' },
  { to: '/study-notes', label: '学习记录', icon: 'ri-sticky-note-line' },
  { to: '/settings', label: '设置', icon: 'ri-settings-3-line' }
]
const qrUrl = ref('')
const qrError = ref('')
async function openQR() {
  showQR.value = true
  qrUrl.value = ''
  qrError.value = ''
  try {
    const res = await fetch('/__serverinfo')
    if (!res.ok) throw new Error()
    const info = await res.json()
    if (!info.lan_url || info.ip === '127.0.0.1') {
      qrError.value = '没检测到局域网网卡，可能是虚拟网络环境，或者本机没连 WiFi/网线'
      return
    }
    qrUrl.value = info.lan_url
  } catch {
    qrError.value = '获取局域网地址失败，请确认是通过 启动LanguageBridge.bat（或 npm run dev）打开的'
  }
}

const updateTitle = () => {
  const title = route.meta.title as string
  document.title = title ? `LanguageBridge - ${title}` : 'LanguageBridge'
}

/**
 * 后端备份失败提示。
 *
 * beSaveXxx 全是即发即忘、失败静默返回 null。后端没起的时候数据只落在本地
 * IndexedDB，而 IndexedDB 会坏 —— 两边都没有就是真丢了，还全程没提示。
 * 累计失败 5 次以上、且这次会话里一次都没成功过，就报出来。
 */
const syncWarn = ref('')

/**
 * 后端备份提示。
 *
 * 原来只要失败数 ≥5 就一直弹，而后端没启动时失败数只会越涨越多 ——
 * 每跑一会儿就冒出来一次，很烦。改成：
 *  - 整个会话只提醒一次
 *  - 点掉之后记进 localStorage，这台机器不再提醒（除非后端真的连上过又断了）
 *  - 后端连上过再断，才是值得重新提醒的情况
 */
const SYNC_DISMISS_KEY = 'lb-sync-warn-dismissed'
let syncWarned = false

const stopSync = onSyncStatus(s => {
  if (s.lastOkAt > 0) {
    // 连上过：清掉"不再提醒"，这样真出问题时还会提示
    localStorage.removeItem(SYNC_DISMISS_KEY)
    if (syncWarn.value) syncWarn.value = ''
    return
  }
  if (syncWarned || localStorage.getItem(SYNC_DISMISS_KEY)) return
  if (s.failed >= 5) {
    syncWarned = true
    /**
     * 把失败的接口名和原因带出来。
     *
     * 原来只说"没有连上后端"，可后端多半是连着的 —— 真正的原因通常是
     * 某一个接口超时或报错（批量写入慢、某个路由不存在）。
     * 光看这句话没人知道该查什么，只能干着急。
     */
    const why = beLastFailure()
    const detail = s.lastError ? `（最近一次：${s.lastError}${why ? ' · ' + why : ''}）` : ''
    syncWarn.value =
      `有 ${s.failed} 次数据同步没成功${detail}，这些改动暂时只在浏览器本地。` +
      '本机服务没起来的话，双击「启动LanguageBridge.bat」；不需要磁盘备份就点掉，不再提醒。'
  }
})
function dismissSyncWarn() {
  syncWarn.value = ''
  localStorage.setItem(SYNC_DISMISS_KEY, '1')
}

/**
 * 给 Electron 桌面悬浮球用的两个入口。
 *
 * 主进程通过 executeJavaScript 调这两个函数：窗口收起时球上的播放键、
 * 长按开对话，都要落到页面里真正的逻辑上。挂在 window 上是最简单可靠的桥。
 */
;(window as any).__lbOpenAgent = () => {
  agentPanelOpen.value = true
}
/**
 * 桌面悬浮球问「今天要复习几个词」。
 * 直接用 FSRS 已有的 countDue，不另算一套。
 */
;(window as any).__lbDueCount = async () => {
  try {
    const { countDue } = await import('@/shared/core/fsrs')
    return countDue()
  } catch {
    return 0
  }
}
/**
 * 自定义定时提醒。
 *
 * 提醒本身（addReminder / dueReminders）早就写好了，Agent 也能设，
 * 但**没有任何地方去查有没有到点** —— 说了"已设置"然后永远不响。
 * 这里补上两条路：
 *   桌面版：壳每分钟来问一次，到点的推给悬浮球（角标 + 抖一下）
 *   浏览器版：页面内自己轮询，弹一条提示条（系统通知容易被忽略）
 */
;(window as any).__lbDueReminders = async () => {
  try {
    const { dueReminders } = await import('@/shared/core/agentActions')
    return dueReminders().map(r => ({ id: r.id, label: r.label, minutes: r.minutes }))
  } catch {
    return []
  }
}

const reminderToast = ref<{ id: string; label: string }[]>([])
let reminderTimer: ReturnType<typeof setInterval> | null = null

onMounted(async () => {
  const { loadReminders, dueReminders } = await import('@/shared/core/agentActions')
  loadReminders()
  // 桌面版由壳来轮询（那边球上有角标，比页面提示条显眼）；浏览器版自己来
  if ((window as any).lbBall) return
  reminderTimer = setInterval(() => {
    const due = dueReminders()
    if (due.length) reminderToast.value = due.map(r => ({ id: r.id, label: r.label }))
  }, 30_000)
})
onUnmounted(() => {
  if (reminderTimer) clearInterval(reminderTimer)
})

/**
 * 有没有音频正在播。桌面悬浮球用它决定要不要给出操作台 ——
 * 没有音频在跑的时候长按只会得到一个空面板，不如直接不给。
 */
/**
 * 给桌面悬浮球的"现在在放什么"。
 * 球上的控制台要显示文章名和当前这句，得从页面里取。
 */
/**
 * 自定义高亮色写到根元素上，划线的 .hl-custom 靠它取色。
 * 放在 App 里是因为标记可能出现在任何页面。
 */
function applyCustomHl() {
  const c = localStorage.getItem('lb-custom-hl')
  if (c) document.documentElement.style.setProperty('--lb-custom-hl', c)
}
applyCustomHl()
window.addEventListener('storage', applyCustomHl)

;(window as any).__lbNowPlaying = () => {
  const g = window as any
  const els = Array.from(document.querySelectorAll('audio')) as HTMLAudioElement[]
  const bgEl = (g.__lbBgAudio?.el as HTMLAudioElement | undefined)
  if (bgEl && !els.includes(bgEl)) els.push(bgEl)
  return {
    playing: els.some(el => !el.paused && !el.ended && el.currentTime > 0),
    // 有音频载入着（暂停也算）：悬浮球上就给播放键
    hasAudio: (typeof g.__lbMediaHandler === 'function' || !!bgEl) && els.some(el => !!el.currentSrc || !!el.getAttribute('src')),
    // 设置里关掉了播放操作台：桌面悬浮球也不在鼠标移上去时弹出
    consoleOn: (() => { try { return localStorage.getItem('lb-ball-console-v2') !== 'off' } catch { return true } })(),
    title: g.__lbNowTitle || '',
    line: g.__lbNowLine || '',
    next: g.__lbNextLine || ''
  }
}
;(window as any).__lbAudioPlaying = () => {
  const els = Array.from(document.querySelectorAll('audio')) as HTMLAudioElement[]
  const bgEl = (g.__lbBgAudio?.el as HTMLAudioElement | undefined)
  if (bgEl && !els.includes(bgEl)) els.push(bgEl)
  return els.some(el => !el.paused && !el.ended && el.currentTime > 0)
}
;(window as any).__lbMedia = (action: { type: string; value?: number }) => {
  // 具体的播放控制由阅读助手实现并注册，这里只做转发
  const h = (window as any).__lbMediaHandler
  if (typeof h === 'function') return h(action)
  // 阅读页已经卸载、音频交给了后台：这里直接控制那个音频元素
  const bg = (window as any).__lbBgAudio as { el: HTMLAudioElement } | undefined
  if (!bg) return
  const el = bg.el
  if (action.type === 'toggle') { if (el.paused) el.play().catch(() => {}); else el.pause() }
  else if (action.type === 'prev') el.currentTime = Math.max(0, el.currentTime - 5)
  else if (action.type === 'next') el.currentTime = Math.min(el.duration || 0, el.currentTime + 5)
  else if (action.type === 'rate' && action.value) el.playbackRate = action.value
  else if (action.type === 'seek' && typeof action.value === 'number') el.currentTime = action.value
}
// 阅读页里的音频一开始放，后台那份就停掉、交还（不会两个一起响）
document.addEventListener('play', e => {
  const bg = (window as any).__lbBgAudio as { el: HTMLAudioElement } | undefined
  if (bg && e.target !== bg.el) { bg.el.pause(); delete (window as any).__lbBgAudio }
}, true)

onUnmounted(() => stopSync())

onMounted(updateTitle)
watch(() => route.path, updateTitle)

/**
 * 这里原来有个全局计时器：只要窗口可见，每分钟就 recordActiveMinute() 一次。
 * 那等于「打开软件 = 在学习」，翻设置、发呆都算进学习时长，
 * 而且在背单词页时 StudyPage 自己也在记，同一分钟记两遍。
 * 现在改由各练习页自己起 studyClock（见 shared/core/studyClock.ts）。
 */

onMounted(() => {
})
</script>

<style>
* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

body {
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  background: var(--c-surface);
  color: var(--c-text);
  min-height: 100vh;
  transition: background 0.2s, color 0.2s;
}

.sync-warn {
  position: fixed; left: 50%; bottom: 16px; transform: translateX(-50%);
  z-index: 300; max-width: min(560px, 86vw);
  padding: 9px 14px; border-radius: 9px;
  background: #4a3520; color: #ffe9c9; font-size: 13px; line-height: 1.6;
  box-shadow: 0 6px 20px rgba(0,0,0,.18); cursor: pointer;
}
.app-layout {
  --lb-nav-w: 178px;
  min-height: 100vh;
  display: flex;
  flex-direction: row;
}

/* 导航栏：平时不画框，靠底色和留白分区；当前页是淡底 + 左侧一道主题色 */
.side-nav {
  width: var(--lb-nav-w);
  flex-shrink: 0;
  position: sticky;
  top: 0;
  height: 100vh;
  display: flex;
  flex-direction: column;
  gap: var(--space-xs);
  padding: var(--space-sm) var(--space-xs);
  background: var(--c-surface-2);
  z-index: var(--z-dropdown);
  transition: width var(--dur-slow) var(--ease-std);
}
.app-layout:has(.side-nav.collapsed) { --lb-nav-w: 56px; }
/* 目录那一面：章节名比索引长，栏放宽一些 */
@media (min-width: 821px) {
  .app-layout:has(.side-nav.toc-on) { --lb-nav-w: 252px; }
}
.nav-toc { display: none; flex: 1; min-height: 0; flex-direction: column; }
.side-nav.toc-on .nav-toc { display: flex; }
.side-nav.toc-on .nav-list { display: none; }
.side-nav.collapsed .nav-item { justify-content: center; padding-left: 0; padding-right: 0; }

.nav-head {
  display: flex;
  align-items: center;
  gap: var(--space-xs);
  min-height: var(--hit);
  margin-bottom: var(--space-sm);
  padding-left: var(--space-sm);
}
/*
 * 收放把手：导航栏右边缘正中的一道细条，不占栏里的位置。
 * 平时只是一条 4px 的浅色竖条；鼠标靠上去才鼓成一颗小胶囊、露出箭头。
 * 按钮本身是透明的点击区（比看得见的部分宽），看得见的是 ::before。
 */
.nav-fold {
  position: absolute;
  right: calc(var(--space-sm) * -1);
  top: 50%;
  transform: translateY(-50%);
  z-index: var(--z-nav);
  width: var(--space-lg);
  min-width: var(--space-lg);
  height: 64px;
  padding: 0;
  border-radius: var(--radius-full);
  background: none;
  color: var(--c-accent);
}
.nav-fold:hover:not(:disabled) { background: none; color: var(--c-accent); }
.nav-fold::before {
  content: '';
  position: absolute;
  left: 50%;
  top: 50%;
  width: var(--space-2xs);
  height: 36px;
  border-radius: var(--radius-full);
  background: color-mix(in srgb, var(--c-text-3) 40%, transparent);
  transform: translate(-50%, -50%);
  transition:
    width var(--dur-base) var(--ease-std),
    height var(--dur-base) var(--ease-std),
    background var(--dur-base),
    box-shadow var(--dur-base);
}
.nav-fold i {
  position: relative;
  font-size: var(--icon-sm);
  opacity: 0;
  transition: opacity var(--dur-base), transform var(--dur-slow) var(--ease-std);
}
.nav-fold:hover::before,
.nav-fold:focus-visible::before {
  width: 18px;
  height: 48px;
  background: color-mix(in srgb, var(--c-surface) 88%, transparent);
  backdrop-filter: blur(10px);
  box-shadow: var(--c-shadow-sm), 0 0 0 1px var(--c-line-soft);
}
.nav-fold:hover i,
.nav-fold:focus-visible i { opacity: 1; }
.nav-fold:active:not(:disabled) { transform: translateY(-50%) scale(.94); }
.nav-list { display: flex; flex-direction: column; gap: var(--space-2xs); }

/* left 用变量，不写死 178px —— 侧栏收起后是 56px，写死就整条错位 */
.article-topbar {
  position: fixed;
  top: 0;
  left: var(--lb-nav-w, 178px);
  right: 0;
  height: 44px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 18px 0 8px;
  background: color-mix(in srgb, var(--c-surface) 82%, transparent);
  backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--c-line-soft);
  z-index: 80;
}
.side-nav.collapsed ~ .article-topbar { left: 56px; }
.atb-start { display: flex; align-items: center; flex-shrink: 0; }
.atb-start:not(:has(> *)) { display: none; }
.atb-nav { flex: 1; min-width: 0; display: flex; align-items: center; height: 100%; }
.atb-nav:not(:has(> *)) { display: none; }
.atb-end { display: flex; align-items: center; gap: var(--space-xs); flex-shrink: 0; }
.atb-end:not(:has(> *)) { display: none; }
/* 换章的下拉里已经有这一章的名字，顶栏的标题就不再重复 */
.article-topbar:has(.atb-nav > *) .header-article-title { display: none; }
.header-article-title { flex: 1; min-width: 0; }

@media (max-width: 820px) {
  .app-layout { --lb-nav-w: 56px; }
  .side-nav .nav-item span, .side-nav .logo, .side-nav .nav-search { display: none; }
  .side-nav .nav-item { justify-content: center; padding-left: 0; padding-right: 0; }
  .side-nav .nav-fold, .side-nav .nav-toc { display: none !important; }
  .side-nav .nav-list { display: flex !important; }
  .article-topbar { left: 56px; }
}

.storage-warning {
  background: var(--c-warn-soft);
  color: var(--c-warn);
  font-size: var(--text-sm);
  padding: var(--space-xs) var(--space-md);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  line-height: 1.6;
}
.storage-warning-close {
  border: none;
  background: none;
  color: var(--c-warn);
  cursor: pointer;
  font-size: 16px;
  flex-shrink: 0;
  opacity: 0.6;
  &:hover { opacity: 1; }
}

.logo {
  font-size: var(--text-lg);
  font-weight: 700;
  letter-spacing: -.01em;
  color: var(--c-accent);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.header-article-bar {
  display: flex; align-items: center; gap: 8px; flex: 1; min-width: 0;
}
.header-article-toggle {
  border: none; background: none; cursor: pointer; color: var(--c-text-2); display: flex; align-items: center; padding: 4px; border-radius: 6px; flex-shrink: 0; font-size: 18px; line-height: 1;
  &:hover { color: var(--c-text); background: color-mix(in srgb, var(--c-accent) 8%, transparent); }
}
.header-article-title {
  font-size: 14px; font-weight: 600; color: var(--c-text);
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}

.nav-search {
  border: 1px solid var(--c-line);
  border-radius: 8px;
  padding: 6px 10px;
  font-size: 13px;
  width: 100%;
  outline: none;
  margin-bottom: 8px;
  background: transparent;
  color: var(--c-text);
  &:focus { border-color: var(--c-accent); }
}

.nav-item {
  position: relative;
  display: flex;
  align-items: center;
  gap: var(--space-sm);
  height: 38px;
  padding: 0 var(--space-sm);
  font-size: var(--text-sm);
  white-space: nowrap;
  border-radius: var(--radius-lg);
  text-decoration: none;
  color: var(--c-text-2);
  transition: background var(--dur-base), color var(--dur-base);
}

.nav-item:hover {
  background: var(--c-hover);
  color: var(--c-text);
}

.nav-item.active {
  background: var(--c-accent-soft);
  color: var(--c-accent);
  font-weight: 600;
}
.nav-item.active::before {
  content: '';
  position: absolute;
  left: 0;
  top: 25%;
  bottom: 25%;
  width: var(--space-2xs);
  border-radius: var(--radius-full);
  background: var(--c-accent);
}

.nav-icon {
  flex-shrink: 0;
  font-size: var(--icon);
  line-height: 1;
  width: var(--icon);
  text-align: center;
}
.nav-qr-btn, .nav-theme-btn, .nav-toc-entry {
  border: none;
  background: none;
  cursor: pointer;
  font-family: inherit;
  text-align: left;
}

.qr-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.45);
  z-index: 500;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}
.qr-box {
  background: var(--c-surface);
  border-radius: 14px;
  padding: 22px 26px;
  width: min(300px, 100%);
  text-align: center;
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.25);
}
.qr-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 15px;
  font-weight: 600;
  color: var(--c-text);
  margin-bottom: 6px;
}
.qr-close { border: none; background: none; font-size: 20px; cursor: pointer; color: var(--c-text-2); line-height: 1; }
.qr-close:hover { color: var(--c-text); }
.qr-hint { font-size: 12px; color: var(--c-text-2); margin-bottom: 16px; line-height: 1.6; }
.qr-img-wrap {
  width: 200px;
  height: 200px;
  margin: 0 auto 14px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--c-surface-2);
  border-radius: 8px;
  img { width: 100%; height: 100%; }
}
.qr-loading { font-size: 12.5px; color: var(--c-text-2); }
.qr-url { font-size: 12.5px; color: var(--c-text-2); word-break: break-all; }
.qr-error { font-size: 12.5px; color: var(--c-danger); margin-top: 8px; }

.app-main {
  flex: 1;
  min-width: 0;
  min-height: 100vh;
  --lb-main-pad: 24px;
  padding: var(--lb-main-pad);
  position: relative;
}

@media (max-width: 768px) {
  .header-content {
    flex-direction: column;
    height: auto;
    padding: 12px;
    gap: 12px;
  }

  .main-nav {
    flex-wrap: wrap;
    justify-content: center;
    width: 100%;
  }

  .header-article-bar { width: 100%; }

  .nav-search {
    width: 100%;
    margin-right: 0;
    order: -1;
    &:focus { width: 100%; }
  }

  .nav-item span {
    display: none;
  }

  .nav-item {
    padding: 10px;
  }

  .app-main {
    --lb-main-pad: 12px;
  }

  .qr-box { padding: 18px 16px; }
  .qr-img-wrap { width: 160px; height: 160px; }
}

@media (max-width: 420px) {
  .logo { font-size: 17px; }
}
.ghost-btn.tiny { padding: 3px 9px; font-size: 12px; }

.dark-btn {
  border: none;
  background: var(--c-accent);
  color: var(--c-text-on-accent);
  border-radius: 9px;
  padding: 9px 18px;
  font-size: 14px;
  font-family: inherit;
  cursor: pointer;
  box-shadow: 0 1px 2px color-mix(in srgb, var(--c-accent) 22%, transparent);
  transition: background-color .15s ease, box-shadow .15s ease;
}
.dark-btn:hover:not(:disabled) { background: color-mix(in srgb, var(--c-accent) 84%, #000); }
.dark-btn:disabled { opacity: 0.45; cursor: not-allowed; box-shadow: none; }
.dark-btn.small { padding: 6px 13px; font-size: 13px; }

/* 定时提醒提示条（浏览器版）。桌面版走悬浮球角标，不显示这条 */
.remind-bar {
  position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%);
  display: flex; align-items: center; gap: 12px;
  padding: 10px 16px; border-radius: 999px;
  background: #2b2f36; color: var(--c-text-on-accent); font-size: 14px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, .18);
  z-index: 900;
}
.rb-icon { flex-shrink: 0; }
.rb-text { line-height: 1.5; }
.rb-close {
  border: none; background: rgba(255, 255, 255, .18); color: var(--c-text-on-accent);
  padding: 4px 10px; border-radius: 999px; cursor: pointer; font-size: 13px;
  font-family: inherit;
}
.rb-close:hover { background: rgba(255, 255, 255, .3); }
</style>

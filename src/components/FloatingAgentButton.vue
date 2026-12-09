<template>
  <!--
    播放操作台（参考 EchoVault 的迷你播放器 + 歌词面板、PlayStatus 的「歌词可单独开关」）：
      标题 / 所在的书
      句子滚动：当前句最大、主题色，离得越远越淡（dist-0…3），点哪句跳哪句；可以收起
      进度条：已播 / 剩余，点一下跳过去
      控制行：循环方式 · 上一句 · 播放 · 下一句 · 倍速 · 句子开关
    只在后台有音频在播、鼠标移到球上时弹出；右上角关掉后在「设置 → 外观」里再打开。
  -->
  <transition name="fa-pop">
    <div
      v-if="consoleOpen"
      class="fa-console"
      data-own-scroll
      :class="{ compact: !showLyrics }"
      :style="consoleStyle"
      @pointerenter="keepConsole"
      @pointerleave="leaveSoon"
    >
      <div class="fc-head">
        <div class="fc-titles">
          <!-- 点标题跳到正在放的那篇（在别的页面也会切回阅读助手） -->
          <button class="fc-title" :title="'打开《' + (detail.title || '') + '》'" @click="gotoPlaying">{{ detail.title || '正在播放' }}</button>
          <span v-if="detail.sub" class="fc-sub">{{ detail.sub }}</span>
        </div>
        <!-- × 只是先收起这一次（鼠标移开再移回来又会出来）。原来点 × 是「永久关掉操作台」，
             点过一次以后悬浮球上再也不出操作台，看起来像功能没了。要永久关去「设置 → 外观」 -->
        <button class="fc-x" title="收起" @click="consoleOpen = false">
          <i class="ri-close-line"></i>
        </button>
      </div>

      <div v-if="showLyrics" class="fc-lyrics-wrap">
      <!-- 句子列表左右两侧：上一篇 / 下一篇（以正在放的那篇为准，换过去直接放） -->
      <button class="fc-side left" title="上一篇" @click="media('prevArticle')"><i class="ri-arrow-left-s-line"></i></button>
      <button class="fc-side right" title="下一篇" @click="media('nextArticle')"><i class="ri-arrow-right-s-line"></i></button>
      <div ref="lyricsEl" class="fc-lyrics" @wheel.passive="userScrolledAt = Date.now()">
        <p
          v-for="(l, k) in detail.lines"
          :key="k"
          class="fc-line"
          :class="'dist-' + Math.min(3, Math.abs(k - detail.idx))"
          :data-k="k"
          @click="media('jump', k)"
        >
          {{ l.en }}
          <span v-if="l.zh && k === detail.idx" class="fc-zh">{{ l.zh }}</span>
        </p>
        <p v-if="!detail.lines.length" class="fc-empty">暂无</p>
      </div>
      </div>

      <div class="fc-progress">
        <span class="fc-time">{{ clock(detail.time) }}</span>
        <div class="fc-bar" @click="seekAt">
          <div class="fc-fill" :style="{ width: pct + '%' }"></div>
          <div class="fc-handle" :style="{ left: pct + '%' }"></div>
        </div>
        <span class="fc-time">-{{ clock(Math.max(0, detail.dur - detail.time)) }}</span>
      </div>

      <!--
        控制行分三块：左（循环、倍速）· 中（上一句、播放、下一句）· 右（句子开关）。
        中间那块用 grid 的 1fr auto 1fr 卡在正中——原来六个按钮 space-between 一字排开，
        播放键是第三个、两边按钮又不一样宽，它就落在操作台中线左边 30 多像素，看起来是歪的。
      -->
      <div class="fc-ctrl">
        <div class="fc-ctrl-side left">
          <button class="fc-b" :class="{ on: detail.loop !== 'none' }" :title="'循环：' + loopLabel" @click="cycleLoop">
            <i :class="loopIcon"></i>
          </button>
          <button class="fc-b rate" title="倍速" @click="cycleRate">{{ detail.rate }}×</button>
        </div>
        <div class="fc-ctrl-mid">
          <button class="fc-b" title="上一句" @click="media('prev')"><i class="ri-skip-back-fill"></i></button>
          <button class="fc-b big" :title="np.playing ? '暂停' : '播放'" @click="media('toggle')">
            <PlayIcon :playing="np.playing" :size="26" />
          </button>
          <button class="fc-b" title="下一句" @click="media('next')"><i class="ri-skip-forward-fill"></i></button>
        </div>
        <div class="fc-ctrl-side right">
          <button class="fc-b" :class="{ on: showLyrics }" :title="showLyrics ? '收起句子' : '显示句子'" @click="toggleLyrics">
            <i class="ri-file-list-3-line"></i>
          </button>
        </div>
      </div>
      <!--
        眼前这一页的工具（计时、中英、清空默写）单独一行。
        原来和播放键挤在同一行：中英拨杆一宽，句子开关被挤出去；而且分不清哪个管音频、哪个管眼前这篇。
      -->
      <div class="fc-tools">
        <BallTimer class="fc-lang" />
        <LangToggle v-if="readingLang.active" class="fc-lang" />
        <button v-if="readingLang.active && readingRecall.done" class="fc-b" :title="readingRecall.label" @click="readingRecall.clear?.()"><i class="ri-eraser-line"></i></button>
      </div>
    </div>
  </transition>
  <!-- 没有音频时：鼠标移上来是一条小工具条（计时器；开着文章时再加中英拨杆）。有音频时这些在上面的操作台里 -->
  <transition name="fa-pop">
    <div
      v-if="langOpen && !consoleOpen"
      class="fa-lang"
      :style="langStyle"
      @pointerenter="keepConsole"
      @pointerleave="leaveSoon"
    >
      <BallTimer />
      <LangToggle v-if="readingLang.active" />
      <button v-if="readingLang.active && readingRecall.done" class="fa-tool" :title="readingRecall.label" @click.stop="readingRecall.clear?.()"><i class="ri-eraser-line"></i></button>
    </div>
  </transition>
  <button
    class="floating-agent"
    :style="pos ? { left: pos.x + 'px', top: pos.y + 'px', right: 'auto', bottom: 'auto' } : {}"
    :class="{ dragging }"
    @pointerdown="onPointerDown"
    @pointerenter="enterBall"
    @pointerleave="leaveSoon"
    @contextmenu.prevent
    :title="agentSelectionContext ? `AI 助手（已记下：${agentSelectionContext.text.slice(0, 12)}…）` : 'AI 助手'"
  >
    <span v-if="agentSelectionContext" class="context-dot"></span>
    <span v-if="np.playing" class="fa-playing" title="正在播放"></span>
    <!-- 计时中：球下面挂着剩余 / 已用时间 -->
    <span v-if="ballTimer.running" class="fa-timer" :class="{ paused: ballTimer.paused, low: timerLow }" :title="ballTimer.label">{{ timerShown }}</span>
    <svg viewBox="0 0 24 24" width="22" height="22"><path fill="currentColor" d="M12 2 2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/></svg>
  </button>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, onBeforeUnmount, nextTick } from 'vue'
import { ballConsoleOn } from '@/shared/core/ballConsole'
import { useRouter } from 'vue-router'
const router = useRouter()
import PlayIcon from '@/src/components/ui/PlayIcon.vue'
import { toggleAgentPanel, agentSelectionContext } from '@/shared/core/agentPanelState'
import { readingLang, readingRecall } from '@/shared/core/readingLang'
import { ballTimer, timerText, remainSec } from '@/shared/core/ballTimer'
import BallTimer from './BallTimer.vue'
import LangToggle from '@/src/components/ui/LangToggle.vue'

interface Pos { x: number; y: number }

/* ---------- 播放操作台 ---------- */
interface Detail {
  title: string
  sub?: string
  lines: { en: string; zh: string }[]
  idx: number
  rate: number
  time: number
  dur: number
  loop: string
  loops: { value: string; label: string; icon: string }[]
}
const RATES = [0.75, 0.9, 1, 1.1, 1.25, 1.5]
const np = ref({ playing: false, hasAudio: false })
const detail = ref<Detail>({ title: '', sub: '', lines: [], idx: -1, rate: 1, time: 0, dur: 0, loop: 'none', loops: [] })
/** 句子滚动区可以收起，只留进度和控制（PlayStatus 的迷你模式） */
const showLyrics = ref(localStorage.getItem('lb-ball-lyrics') !== 'off')
function toggleLyrics() {
  showLyrics.value = !showLyrics.value
  localStorage.setItem('lb-ball-lyrics', showLyrics.value ? 'on' : 'off')
  if (showLyrics.value) nextTick(() => scrollToCurrent(true))
}
const pct = computed(() => detail.value.dur ? Math.min(100, detail.value.time / detail.value.dur * 100) : 0)
function clock(t: number) {
  const n = Math.max(0, Math.floor(t || 0))
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`
}
function seekAt(e: MouseEvent) {
  const el = e.currentTarget as HTMLElement
  const r = el.getBoundingClientRect()
  if (detail.value.dur) media('seek', (e.clientX - r.left) / r.width * detail.value.dur)
}
const loopCur = computed(() => detail.value.loops.find(m => m.value === detail.value.loop))
const loopIcon = computed(() => loopCur.value?.icon || 'ri-arrow-right-line')
const loopLabel = computed(() => loopCur.value?.label || '不循环')
function cycleLoop() {
  const ls = detail.value.loops
  if (!ls.length) return
  const k = ls.findIndex(m => m.value === detail.value.loop)
  setLoop(ls[(k + 1) % ls.length].value)
}
function cycleRate() {
  const k = RATES.findIndex(r => Math.abs(r - detail.value.rate) < 0.01)
  media('rate', RATES[(k + 1) % RATES.length])
}
/** 这次会话里音频真的放过：暂停之后鼠标移上来也还能打开操作台接着放 */
const everPlayed = ref(false)
const consoleOpen = ref(false)
const lyricsEl = ref<HTMLElement | null>(null)
const userScrolledAt = ref(0)
let npTimer = 0
let hideTimer = 0

function poll() {
  const g = window as any
  const r = typeof g.__lbNowPlaying === 'function' ? g.__lbNowPlaying() : null
  np.value = { playing: !!r?.playing, hasAudio: !!(r?.hasAudio || r?.playing) }
  if (np.value.playing) everPlayed.value = true
  if (!np.value.hasAudio) { everPlayed.value = false; consoleOpen.value = false }
  // 阅读页卸载、音频交给了后台：没有句子列表，只给标题、进度和播放键
  const bgDetail = () => {
    const el = g.__lbBgAudio?.el as HTMLAudioElement | undefined
    return el ? { title: g.__lbBgAudio.title || '正在播放', sub: '后台播放', lines: [], idx: -1, rate: el.playbackRate,
      time: el.currentTime, dur: isFinite(el.duration) ? el.duration : 0, loop: 'none', loops: [] } : null
  }
  if (consoleOpen.value && (typeof g.__lbNowPlayingDetail === 'function' || g.__lbBgAudio)) {
    const d = typeof g.__lbNowPlayingDetail === 'function' ? g.__lbNowPlayingDetail() : bgDetail()
    const moved = d.idx !== detail.value.idx
    detail.value = d
    if (moved) nextTick(scrollToCurrent)
  }
}
onMounted(() => { poll(); npTimer = window.setInterval(poll, 500) })
onBeforeUnmount(() => { clearInterval(npTimer); clearTimeout(hideTimer) })

// 打开了一篇有音频的文章（没放也算）就能用悬浮球控制：阅读模式下不进跟读也能放、能停
const consoleAvailable = computed(() => ballConsoleOn.value && np.value.hasAudio)
const langOpen = ref(false)
function enterBall() {
  clearTimeout(hideTimer)
  if (dragging.value) return
  if (!consoleAvailable.value) { langOpen.value = true; return }
  consoleOpen.value = true
  poll()
  nextTick(() => scrollToCurrent(true))
}
function keepConsole() { clearTimeout(hideTimer) }
function leaveSoon() {
  clearTimeout(hideTimer)
  hideTimer = window.setTimeout(() => { consoleOpen.value = false; langOpen.value = false }, 350)
}

/** 当前句滚到中间；用户刚手动滚过就先不抢，3 秒后再跟 */
function scrollToCurrent(force = false) {
  const box = lyricsEl.value
  if (!box) return
  if (!force && Date.now() - userScrolledAt.value < 3000) return
  const el = box.querySelector<HTMLElement>(`[data-k="${detail.value.idx}"]`)
  if (!el) return
  box.scrollTo({ top: el.offsetTop - box.clientHeight / 2 + el.offsetHeight / 2, behavior: force ? 'auto' : 'smooth' })
}

function media(type: string, value?: number) {
  ;(window as any).__lbMedia?.({ type, value })
  setTimeout(poll, 120)
}
async function gotoPlaying() {
  if (router.currentRoute.value.path !== '/reading') await router.push('/reading')
  ;(window as any).__lbMedia?.({ type: 'gotoPlaying' })
  consoleOpen.value = false
}
function setLoop(mode: string) {
  ;(window as any).__lbMedia?.({ type: 'loop', mode })
  setTimeout(poll, 120)
}

/** 操作台放在球的上方（球太靠上就放下方），右边跟球对齐，不出屏幕 */
const CW = 340
const CH_FULL = 460
const CH_COMPACT = 190
const consoleStyle = computed(() => {
  const bx = pos.value ? pos.value.x : window.innerWidth - 24 - SIZE
  const by = pos.value ? pos.value.y : window.innerHeight - 24 - SIZE
  const left = Math.max(8, Math.min(window.innerWidth - CW - 8, bx + SIZE - CW))
  const CH = showLyrics.value ? CH_FULL : CH_COMPACT
  const top = by - CH - 10 >= 8 ? by - CH - 10 : Math.min(window.innerHeight - CH - 8, by + SIZE + 10)
  return { left: `${left}px`, top: `${top}px` }
})
const timerShown = computed(() => (ballTimer.now, timerText()))
const timerLow = computed(() => (ballTimer.now, ballTimer.total > 0 && remainSec() <= 60))
/** 工具条：球的正上方居中（球太靠上就放下方）。宽度随内容，估个宽来夹在窗口里 */
const langStyle = computed(() => {
  const bx = pos.value ? pos.value.x : window.innerWidth - 24 - SIZE
  const by = pos.value ? pos.value.y : window.innerHeight - 24 - SIZE
  const W = (readingLang.active ? 250 : 170) + (readingLang.active && readingRecall.done ? 34 : 0)
  const left = Math.max(8, Math.min(window.innerWidth - W - 8, bx + SIZE / 2 - W / 2))
  const top = by - 48 >= 8 ? by - 48 : by + SIZE + 8
  return { left: `${left}px`, top: `${top}px` }
})
const pos = ref<Pos | null>(null)
const dragging = ref(false)

const STORAGE_KEY = 'lb_floating_agent_pos'
const SIZE = 52
const MARGIN = 4

function clamp(x: number, y: number): Pos {
  return {
    x: Math.max(MARGIN, Math.min(window.innerWidth - SIZE - MARGIN, x)),
    y: Math.max(MARGIN, Math.min(window.innerHeight - SIZE - MARGIN, y))
  }
}

onMounted(() => {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    if (saved) pos.value = clamp(JSON.parse(saved).x, JSON.parse(saved).y)
  } catch {
  }
})

let startX = 0
let startY = 0
let originX = 0
let originY = 0
let moved = false

function onPointerDown(e: PointerEvent) {
  const btn = e.currentTarget as HTMLElement
  const rect = btn.getBoundingClientRect()
  startX = e.clientX
  startY = e.clientY
  originX = rect.left
  originY = rect.top
  moved = false
  dragging.value = true
  btn.setPointerCapture(e.pointerId)
  btn.addEventListener('pointermove', onPointerMove)
  btn.addEventListener('pointerup', onPointerUp)
}

function onPointerMove(e: PointerEvent) {
  const dx = e.clientX - startX
  const dy = e.clientY - startY
  if (Math.abs(dx) > 5 || Math.abs(dy) > 5) moved = true
  if (moved) {
    pos.value = clamp(originX + dx, originY + dy)
  }
}

function onPointerUp(e: PointerEvent) {
  const btn = e.currentTarget as HTMLElement
  btn.removeEventListener('pointermove', onPointerMove)
  btn.removeEventListener('pointerup', onPointerUp)
  dragging.value = false
  if (moved && pos.value) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(pos.value))
  } else {
    const rect = btn.getBoundingClientRect()
    toggleAgentPanel({ x: rect.left, y: rect.top, width: rect.width, height: rect.height })
  }
}
</script>

<style scoped>
.floating-agent {
  position: fixed;
  right: 24px;
  bottom: 24px;
  width: 52px;
  height: 52px;
  border-radius: 50%;
  border: none;
  background: var(--c-accent);
  color: var(--c-text-on-accent);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: grab;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.25);
  z-index: 500;
  touch-action: none;
  transition: transform 0.15s, box-shadow 0.15s;
}
.floating-agent:hover {
  transform: scale(1.06);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.3);
}
.floating-agent.dragging {
  cursor: grabbing;
  transition: none;
}
.context-dot {
  position: absolute;
  top: 2px;
  right: 2px;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: #d9a441;
  border: 2px solid var(--c-text);
}
.fa-playing {
  position: absolute; bottom: 3px; right: 3px;
  width: 10px; height: 10px; border-radius: 50%;
  background: #6fcf97; border: 2px solid var(--c-accent);
  animation: fa-pulse 1.6s ease-in-out infinite;
}
@keyframes fa-pulse { 50% { transform: scale(1.25); opacity: .7; } }

.fa-console {
  position: fixed; z-index: 501;
  width: 340px; height: 460px; box-sizing: border-box;
  display: flex; flex-direction: column;
  border-radius: 18px; border: 1px solid var(--c-line);
  background: color-mix(in srgb, var(--c-surface) 86%, transparent);
  backdrop-filter: blur(16px) saturate(1.2); -webkit-backdrop-filter: blur(16px) saturate(1.2);
  box-shadow: 0 14px 40px rgba(0, 0, 0, 0.24);
  overflow: hidden;
}
.fa-console.compact { height: 190px; }
/* 中英拨杆小条：和操作台同一层淡毛玻璃 */
.fa-lang {
  position: fixed; z-index: 501;
  display: flex; align-items: center; justify-content: center; gap: var(--space-xs);
  height: 38px; padding: 0 var(--space-xs); box-sizing: border-box;
  border-radius: var(--radius-full); border: 1px solid var(--c-line);
  background: color-mix(in srgb, var(--c-surface) 86%, transparent);
  backdrop-filter: blur(16px) saturate(1.2); -webkit-backdrop-filter: blur(16px) saturate(1.2);
  box-shadow: var(--c-shadow);
}
.fc-lang { margin-right: var(--space-2xs); }
.fa-tool {
  display: inline-flex; align-items: center; justify-content: center;
  width: 28px; height: 28px; padding: 0; border: none; border-radius: var(--radius-full);
  background: none; color: var(--c-text-2); cursor: pointer; font-size: 16px;
  transition: background var(--dur-base), color var(--dur-base);
}
.fa-tool:hover { background: var(--c-hover); color: var(--c-danger); }
/* 计时中挂在球下沿的时间 */
.fa-timer {
  position: absolute; left: 50%; bottom: -10px; transform: translateX(-50%);
  padding: 0 6px; border-radius: var(--radius-full);
  background: var(--c-surface); color: var(--c-text); box-shadow: var(--c-shadow-sm);
  font-size: var(--text-2xs); font-weight: 600; line-height: 18px; font-variant-numeric: tabular-nums; white-space: nowrap;
  pointer-events: none;
}
.fa-timer.low { color: var(--c-danger); }
.fa-timer.paused { color: var(--c-text-3); }
.fc-head { display: flex; align-items: flex-start; gap: 8px; padding: 14px 10px 6px 18px; }
.fc-titles { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.fc-title { border: none; background: none; padding: 0; text-align: left; cursor: pointer; font-family: inherit; display: block; max-width: 100%; }
.fc-title:hover { color: var(--c-accent); text-decoration: underline; }
.fc-title { font-weight: 700; font-size: 15px; color: var(--c-text); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.fc-sub { font-size: 12px; color: var(--c-text-3); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.fc-x { flex: none; width: 26px; height: 26px; border: none; border-radius: 13px; background: none; color: var(--c-text-3); cursor: pointer; display: flex; align-items: center; justify-content: center; }
.fc-x:hover { background: var(--c-surface-2); color: var(--c-text); }

/* 句子列表外面包一层：两侧放上一篇 / 下一篇 */
.fc-lyrics-wrap { position: relative; flex: 1 1 0; min-height: 0; display: flex; }
.fc-lyrics-wrap .fc-lyrics { flex: 1 1 0; }
.fc-side {
  position: absolute; top: 50%; z-index: 2; transform: translateY(-50%);
  width: 26px; height: 52px; padding: 0; border: 1px solid var(--c-line); border-radius: 13px;
  display: flex; align-items: center; justify-content: center;
  background: var(--c-surface); color: var(--c-text-2); font-size: 22px; cursor: pointer;
  box-shadow: 0 1px 4px rgba(0, 0, 0, .08);
}
.fc-side.left { left: 6px; }
.fc-side.right { right: 6px; }
.fc-side:hover { color: var(--c-accent); border-color: var(--c-accent); }
.fc-side:focus { outline: none; }
/* 句子：按离当前句的远近分四档，越远越小越淡（EchoVault LyricsPanel 的 dist-0…3） */
.fc-lyrics {
  /* min-height: 0 让它在定高的操作台里老老实实缩：原来 padding 写的 45%（按宽度算，上下各 150px），
     句子区把进度条和播放键挤出了操作台，下半截看不到 */
  flex: 1 1 0; min-height: 0; overflow-y: auto; padding: 0 38px; scrollbar-width: none;
  display: flex; flex-direction: column; gap: 12px;
  -webkit-mask-image: linear-gradient(transparent, #000 16%, #000 84%, transparent);
  mask-image: linear-gradient(transparent, #000 16%, #000 84%, transparent);
}
.fc-lyrics::-webkit-scrollbar { display: none; }
/* 上下各垫半屏空白，第一句和最后一句也能滚到中间 */
.fc-lyrics::before, .fc-lyrics::after { content: ''; flex: 0 0 40%; }
.fc-head, .fc-progress, .fc-ctrl, .fc-tools { flex: none; }
.fc-line {
  margin: 0; line-height: 1.45; cursor: pointer; transform-origin: left center;
  transition: font-size .45s cubic-bezier(.22, 1, .36, 1), opacity .45s ease, color .45s ease;
}
.fc-line:hover { opacity: .9 !important; }
.fc-line.dist-3, .fc-line.dist-2 { font-size: 12.5px; color: var(--c-text-2); opacity: .4; }
.fc-line.dist-1 { font-size: 13.5px; color: var(--c-text-2); opacity: .7; }
.fc-line.dist-0 { font-size: 16px; font-weight: 700; color: var(--c-accent); opacity: 1; }
.fc-zh { display: block; margin-top: 3px; font-size: 12.5px; font-weight: 400; color: var(--c-text-2); }
.fc-empty { text-align: center; color: var(--c-text-3); font-size: 13px; }

/* 进度：已播 / 剩余，点哪跳哪 */
.fc-progress { display: flex; align-items: center; gap: 8px; padding: 6px 18px 2px; }
.fc-time { flex: none; font-size: 11px; color: var(--c-text-3); font-variant-numeric: tabular-nums; min-width: 34px; text-align: center; }
.fc-bar { position: relative; flex: 1; height: 14px; cursor: pointer; }
.fc-bar::before { content: ''; position: absolute; left: 0; right: 0; top: 6px; height: 3px; border-radius: 2px; background: var(--c-line); }
.fc-fill { position: absolute; left: 0; top: 6px; height: 3px; border-radius: 2px; background: var(--c-accent); }
.fc-handle { position: absolute; top: 3px; width: 9px; height: 9px; margin-left: -4px; border-radius: 50%; background: var(--c-accent); opacity: 0; transition: opacity .15s; }
.fc-bar:hover .fc-handle { opacity: 1; }

/* 控制行：两边小图标，中间一个大播放键 */
.fc-ctrl { display: grid; grid-template-columns: 1fr auto 1fr; align-items: center; padding: 4px 14px 6px; }
/* 眼前这一页的工具：和播放控件分开一行，中间对齐，上面一条淡分隔线 */
.fc-tools {
  display: flex; align-items: center; justify-content: center; gap: var(--space-sm);
  margin: 0 14px; padding: 6px 0 10px; border-top: 1px solid var(--c-line-soft);
}
.fc-ctrl-mid { display: flex; align-items: center; gap: 14px; }
.fc-ctrl-side { display: flex; align-items: center; gap: 2px; }
.fc-ctrl-side.left { justify-self: start; }
.fc-ctrl-side.right { justify-self: end; }
.fc-b {
  border: none; background: none; color: var(--c-text-2); cursor: pointer;
  width: 34px; height: 34px; padding: 0; border-radius: 50%; font-size: 18px;
  display: flex; align-items: center; justify-content: center;
}
.fc-b:hover { color: var(--c-text); background: var(--c-surface-2); }
.fc-b.on { color: var(--c-accent); }
.fc-b.big { width: 46px; height: 46px; background: var(--c-accent); color: #fff; font-size: 24px; }
.fc-b.big:hover { background: var(--c-accent); filter: brightness(1.08); }
.fc-b i { display: block; line-height: 1; }
/* 三角形的视觉重心偏左，往右挪一点才显得居中；暂停的两竖本身对称不动 */
/* 点过之后浏览器给按钮加的焦点黑框是方的、贴着按钮外沿画，看起来就像圆偏了一块。鼠标点的不画，键盘切到时画个正圆 */
.fc-b:focus { outline: none; }
.fc-b:focus-visible { box-shadow: 0 0 0 2px var(--c-surface), 0 0 0 4px var(--c-accent); }
.fc-b.rate { font-size: 12px; font-weight: 600; font-variant-numeric: tabular-nums; }

.fa-pop-enter-active, .fa-pop-leave-active { transition: opacity .16s, transform .16s; }
.fa-pop-enter-from, .fa-pop-leave-to { opacity: 0; transform: translateY(6px) scale(.98); }
</style>

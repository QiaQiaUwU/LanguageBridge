import { reactive } from 'vue'
import { toast } from './toast'

/**
 * 计时器：悬浮球上的那一个。全应用只有这一份 —— 悬浮球上手动开的、限时写作自动开的都是它，
 * 球上显示剩余（倒计时）或已用（正计时）。
 *
 * 暂停时把已走的毫秒数攒进 acc，继续时从 since 重新算，这样暂停多久都不会算进去。
 */
export const ballTimer = reactive({
  running: false,
  paused: false,
  /** 倒计时总秒数；0 = 正计时 */
  total: 0,
  /** 暂停前已经走了多少毫秒 */
  acc: 0,
  /** 这一段从什么时候开始走 */
  since: 0,
  /** 每 250ms 刷一次，界面靠它更新 */
  now: Date.now(),
  /** 谁开的（限时写作会写上题目），球上 title 里显示 */
  label: ''
})

let tick = 0
const ends = new Set<() => void>()

function loop() {
  clearInterval(tick)
  tick = window.setInterval(() => {
    ballTimer.now = Date.now()
    if (ballTimer.total && !ballTimer.paused && remainSec() <= 0) finish()
  }, 250)
}

export function elapsedMs(): number {
  return ballTimer.acc + (ballTimer.running && !ballTimer.paused ? ballTimer.now - ballTimer.since : 0)
}
export function remainSec(): number {
  return Math.max(0, Math.ceil(ballTimer.total - elapsedMs() / 1000))
}

/** 开始计时：minutes = 0 是正计时 */
export function startTimer(minutes = 0, label = '') {
  const now = Date.now()
  Object.assign(ballTimer, { running: true, paused: false, total: Math.round(minutes * 60), acc: 0, since: now, now, label })
  loop()
}
export function pauseTimer() {
  if (!ballTimer.running || ballTimer.paused) return
  ballTimer.acc += Date.now() - ballTimer.since
  ballTimer.paused = true
}
export function resumeTimer() {
  if (!ballTimer.running || !ballTimer.paused) return
  ballTimer.since = Date.now()
  ballTimer.paused = false
}
export function stopTimer() {
  ballTimer.running = false
  ballTimer.paused = false
  ballTimer.label = ''
  clearInterval(tick)
}
function finish() {
  ballTimer.acc = ballTimer.total * 1000
  stopTimer()
  toast('时间到', 'info')
  ends.forEach(f => { try { f() } catch (e) { console.warn('[计时] 回调出错：', e) } })
}
/** 倒计时走完时通知（限时写作用它自动交卷）。返回取消函数 */
export function onTimerEnd(cb: () => void): () => void {
  ends.add(cb)
  return () => ends.delete(cb)
}

/** 球上显示的 mm:ss（倒计时显示剩余，正计时显示已用） */
export function timerText(): string {
  const s = ballTimer.total ? remainSec() : Math.floor(elapsedMs() / 1000)
  const m = Math.floor(s / 60)
  return `${m}:${String(s % 60).padStart(2, '0')}`
}

/**
 * 悬浮球播放操作台的开关。默认开：后台有音频在播时，鼠标移到球上弹出操作台。
 * 嫌多余可以在「设置 → 外观」里关掉（操作台右上角的 × 只是收起这一次），关掉后球只管 AI 助手。
 */
import { ref, watch } from 'vue'

// v2：旧版点操作台右上角 × 会把它存成「关」（很多人只是想收起），换个键名，旧的「关」不再生效
const KEY = 'lb-ball-console-v2'
function read(): boolean {
  try { return localStorage.getItem(KEY) !== 'off' } catch { return true }
}
export const ballConsoleOn = ref(read())
watch(ballConsoleOn, v => {
  try { localStorage.setItem(KEY, v ? 'on' : 'off') } catch { /* 存不了就只在本次有效 */ }
})

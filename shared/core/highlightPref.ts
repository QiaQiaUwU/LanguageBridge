/**
 * 划线用的荧光笔：默认色、一键划线。设置页和阅读助手共用同一份响应式状态。
 *
 * 原来两边各自 `ref(localStorage.getItem('lb-default-hl'))`：阅读助手是 keep-alive 的，
 * 页面建好以后就不再读 localStorage —— 在设置里换了默认色，回到阅读助手还是旧颜色，看上去「设置不了」。
 * 现在同一个 ref，改了马上两边一起变；别的窗口（桌面版悬浮球、另一个标签页）改了也跟着变（storage 事件）。
 */
import { ref, watch } from 'vue'

const K_COLOR = 'lb-default-hl'
const K_QUICK = 'lb-quick-mark'

const read = (k: string, d: string) => { try { return localStorage.getItem(k) ?? d } catch { return d } }

/** 默认荧光色：sand / sage / mist / rose / lilac / clay / custom */
export const defaultHl = ref(read(K_COLOR, 'sand'))
/** 一键划线：点一个词直接用默认色划线并收进生词（不弹色板）；拖选短语仍然弹色板 */
export const quickMark = ref(read(K_QUICK, '1') === '1')

/**
 * 句子划线：单词用荧光，句子（拖选超过几个词的）在字下面画线。默认的线色、线型在设置里定，划的时候菜单里还能换。
 * 线色和荧光共用同一组颜色名（sand / sage / mist / rose / lilac / clay / custom）。
 */
const K_LINE_COLOR = 'lb-default-line-color'
const K_LINE_STYLE = 'lb-default-line-style'
export const defaultLineColor = ref(read(K_LINE_COLOR, 'mist'))
export const defaultLineStyle = ref<'line' | 'double' | 'wave'>((read(K_LINE_STYLE, 'double') as any) || 'double')
watch(defaultLineColor, v => { try { localStorage.setItem(K_LINE_COLOR, v) } catch { /* 存不下不影响这次使用 */ } })
watch(defaultLineStyle, v => { try { localStorage.setItem(K_LINE_STYLE, v) } catch { /* 同上 */ } })

watch(defaultHl, v => { try { localStorage.setItem(K_COLOR, v) } catch { /* 存不下不影响这次使用 */ } })
watch(quickMark, v => { try { localStorage.setItem(K_QUICK, v ? '1' : '0') } catch { /* 同上 */ } })

if (typeof window !== 'undefined') {
  window.addEventListener('storage', e => {
    if (e.key === K_COLOR && e.newValue && e.newValue !== defaultHl.value) defaultHl.value = e.newValue
    if (e.key === K_QUICK && e.newValue != null) quickMark.value = e.newValue === '1'
    if (e.key === K_LINE_COLOR && e.newValue) defaultLineColor.value = e.newValue
    if (e.key === K_LINE_STYLE && e.newValue) defaultLineStyle.value = e.newValue as any
  })
}

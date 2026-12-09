/**
 * 滚轮只滚鼠标所在的那一块。
 *
 * 右边笔记栏、左边目录、AI 助手、悬浮球操作台都是浮在正文上的面板。原来面板里的内容没超出（不能滚）、
 * 或者已经滚到头时，滚轮会传给整页 —— 鼠标明明在笔记上，正文却跟着走。
 * 带 data-own-scroll 的面板：鼠标在它里面时，滚轮只交给面板里能往这个方向滚的那一层；没有能滚的就吞掉，不传给整页。
 * 全应用装一次（main.ts）。
 */
function canScroll(el: Element, dx: number, dy: number): boolean {
  if (!(el instanceof HTMLElement)) return false
  const st = getComputedStyle(el)
  if (dy) {
    const oy = st.overflowY
    if ((oy === 'auto' || oy === 'scroll' || el.tagName === 'TEXTAREA') && el.scrollHeight > el.clientHeight + 1) {
      if (dy < 0 ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 1) return true
    }
  }
  if (dx) {
    const ox = st.overflowX
    if ((ox === 'auto' || ox === 'scroll') && el.scrollWidth > el.clientWidth + 1) {
      if (dx < 0 ? el.scrollLeft > 0 : el.scrollLeft + el.clientWidth < el.scrollWidth - 1) return true
    }
  }
  return false
}

export function onWheelContain(e: WheelEvent) {
  if (e.ctrlKey) return // Ctrl + 滚轮是缩放
  const t = e.target as Element | null
  const zone = t?.closest?.('[data-own-scroll]')
  if (!zone) return
  const dx = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX
  const dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY
  for (let el: Element | null = t; el; el = el.parentElement) {
    if (canScroll(el, dx, dy)) return
    if (el === zone) break
  }
  e.preventDefault()
}

let installed = false
export function installWheelContain() {
  if (installed || typeof document === 'undefined') return
  installed = true
  document.addEventListener('wheel', onWheelContain, { passive: false })
}

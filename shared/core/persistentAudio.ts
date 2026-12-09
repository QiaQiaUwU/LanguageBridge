/**
 * 阅读助手放音频用的那个 <audio>，全应用只有一个，挂在 document.body 上、永远不被 Vue 卸载。
 *
 * 为什么：HTML 规范规定媒体元素一旦从页面上拿掉就会自动暂停。原来 <audio> 写在阅读页的模板里，
 * 切到主页时阅读页（或者它里面某个 v-if 块）一被移除，音频就跟着停了——
 * 不管上层怎么 keep-alive、怎么「交给后台」都救不回来。
 * 现在元素放在页面最外层，阅读页只是拿它来用；页面来来去去，它一直在放。
 */
let el: HTMLAudioElement | null = null

export function persistentAudio(): HTMLAudioElement {
  if (el && el.isConnected) return el
  if (!el) {
    el = document.createElement('audio')
    el.preload = 'auto'
    el.setAttribute('data-lb-persistent', '')
    el.style.display = 'none'
  }
  document.body.appendChild(el)
  return el
}

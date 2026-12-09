import { reactive } from 'vue'

/**
 * 导航栏里的「目录」那一面。
 *
 * 导航栏和书的目录共用同一栏：平时是索引（主页、词汇中心…），
 * 打开一本书时切到目录（套题 → 模块，或者章节）。目录的内容由阅读页送进来（Teleport 到 #nav-toc-slot），
 * 这里只记「现在有没有目录」和「正在看哪一面」。
 */
export const navToc = reactive({
  /** 当前页面有目录可看 */
  has: false,
  /** 正在看目录（false = 看索引） */
  show: true
})

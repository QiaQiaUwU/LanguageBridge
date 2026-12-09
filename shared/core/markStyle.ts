/**
 * 划线的样子：荧光（默认，划了就收进生词、记进笔记），或者在字下面画直线 / 双线 / 波浪线（画句子结构用，不收词、不进笔记）。
 * 两种可以叠在同一段字上：一句话画了波浪线，里面的单词照样能涂荧光。
 */
import type { ArticleMark } from '../types/Article'

export type MarkStyle = '' | 'line' | 'double' | 'wave'

export const MARK_STYLES: { value: MarkStyle; title: string }[] = [
  { value: '', title: '荧光' },
  { value: 'line', title: '直线' },
  { value: 'double', title: '双线' },
  { value: 'wave', title: '波浪线' }
]

/** 荧光划线（= 收藏）。画结构的线不算：不进生词、不进笔记、不算「划线词」 */
export const isFillMark = (m: Pick<ArticleMark, 'style'> | null | undefined) => !!m && !m.style

/**
 * 打开文章时按「学过的词」自动划上的。新的带 auto；以前的没带，认 id 的样子：
 * 自动划线的 id 是 mk-<时间36进制>-<序号>-<3位随机>，亲手划的是 mk-<时间> 或 mk-<13位毫秒>-<4位随机>。
 */
export const isAutoMark = (m: Pick<ArticleMark, 'id' | 'auto'> | null | undefined) =>
  !!m && (!!m.auto || /^mk-[0-9a-z]+-\d+-[0-9a-z]{3}$/.test(m.id))

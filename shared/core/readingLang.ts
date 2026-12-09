import { reactive } from 'vue'

/**
 * 阅读助手的中英显示。
 *
 * 原来是阅读页自己的两个 ref，悬浮球够不着。挪到这里之后，正文顶上的拨杆和悬浮球上的拨杆
 * 是同一个开关（<LangToggle>），改哪边另一边跟着动。
 * 默写也跟着它走：拨到「中」，词伙变成输入框；拨回来自动批改。
 */
export const readingLang = reactive({
  en: true,
  zh: true,
  /** 阅读助手里开着一篇文章：悬浮球才给这个开关 */
  active: false
})

/**
 * 默写（关掉英文时词伙变成的输入框）：正在看的这一小节写了几条、怎么清空这一节。
 * 阅读页挂上来，悬浮球上的「清空」用，省得滚回正文最上面找统计条。
 */
export const readingRecall = reactive({
  /** 这一篇写过几条（> 0 悬浮球上就有橡皮擦） */
  done: 0,
  /** 点了清哪里：正在看的这一节写过就是这一节，否则是整篇（按钮的 title 用） */
  label: '',
  clear: null as null | (() => void)
})

/** 三档：中英 → 只看中文 → 只看英文 → 中英 */
export function cycleReadingLang() {
  if (readingLang.zh && readingLang.en) readingLang.en = false
  else if (readingLang.zh) { readingLang.zh = false; readingLang.en = true }
  else { readingLang.zh = true; readingLang.en = true }
}

export function readingLangPos(): 'mid' | 'left' | 'right' {
  if (readingLang.zh && readingLang.en) return 'mid'
  return readingLang.zh ? 'left' : 'right'
}

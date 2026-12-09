
export interface ArticleSentence {
  en: string
  zh: string
  audioStart?: number
  audioEnd?: number
  /**
   * 双语音频里这句中文朗读的起点（秒）。
   * 有它就能「只播英文」= [audioStart, audioZhStart]。
   */
  audioZhStart?: number
  /** 自然段的第一句：双语对照按段排 */
  para?: boolean
  /** 不是朗读内容（Part 1、题组标题这类），对轴时跳过 */
  noAlign?: boolean
  /**
   * 章内的小标题（1 = 这一章下面第一层）。从带标题层级的 Word 导进来的：
   * 正文里照样显示成标题，不随中英开关隐藏，不参与默写；同时记在 chapters 里当大纲。
   */
  head?: number
  /** 「核心语块：」「Introduction：」这种小标签，只是提示，不参与默写 */
  label?: boolean
  /** 能默写：词伙、英文一行配中文一行。关掉英文时这一句变成输入框，打开英文自动判对错 */
  recall?: boolean
}

export interface ArticleMark {
  id: string
  text: string
  sentIdx?: number
  localStart?: number
  localEnd?: number
  start: number
  end: number
  color: string
  note?: string
  zhText?: string
  /** 不填是荧光；line / double / wave 是字下面画的线（画结构用，不收词），见 shared/core/markStyle.ts */
  style?: 'line' | 'double' | 'wave'
  /** 打开文章时按「学过的词」自动划上的（不是亲手划的）：不再当作别处自动划线的来源 */
  auto?: boolean
  /** 画线跨了几句：最后一句的句号和这一句里线的终点（只有画线会跨句，荧光不会） */
  endSentIdx?: number
  endLocal?: number
  /** 句型（so … that）的几段：同一组的几条 group 相同，pattern 是句型名。见 shared/core/bookHighlight.ts */
  group?: string
  pattern?: string
  /** 最后一次换颜色的时间：全书同一个词涂了几种颜色时，最后换的那个算数 */
  colorAt?: string
  createdAt: string
}

export interface ArticleChapter {
  title: string
  sentenceIndex: number
  /** 大纲层级（1 起）。没有就是平铺的一层 */
  level?: number
}

export interface Article {
  id: string
  title: string
  rawEnglish: string
  sentences: ArticleSentence[]
  source: string
  sourceUrl?: string
  notes: string
  reciteDraft?: string
  reciteDrafts?: string[]
  needsCleanup?: boolean
  groupId?: string
  bookmarked?: boolean
  completed?: boolean
  marks?: ArticleMark[]
  chapters?: ArticleChapter[]
  chapterNotes?: string[]
  /** 书：按标题拆的书 11-07 起并成整本一份的笔记已按章拆回（一章一份），只拆一次 */
  notesPerChapter?: boolean
  /** 书签：上次读到哪一章的起始句号。下次打开自动展开到这里。 */
  lastChapter?: number
  /**
   * 书里的这一章在目录里的上级标题（不含书名），比如 ['Part1', '必考题']。
   * 有它的书，导航栏的目录按这几层分组显示，可以逐层收起。
   */
  tocPath?: string[]
  /** 默写：句号 → 自己写的英文。看着中文写，打开英文后自动判对错 */
  recallDrafts?: Record<number, string>
  /** 收藏过的词打开时自动划线；在这一篇里手动删掉的记在这里，不再自动划回来 */
  autoMarkSkip?: string[]
  /** 全书同色荧光：这一章里单独去掉的那几处（词或句型@句号:起点），见 shared/core/bookHighlight.ts */
  hlSkip?: string[]
  /**
   * 题目上划的线、荧光（题目文字不是正文句子，单独存）：按那一行题目的原文认，start/end 是行内位置。
   * 2026-11-22 用户：题目里画不上线。
   */
  examMarks?: { id: string; text: string; start: number; end: number; color: string; style?: 'line' | 'double' | 'wave'; createdAt: string }[]
  /** 造句练习的题库：用到这一章词伙的题。勾到同一个小标题直接拿来用，「出题」再往里加 */
  makeBank?: import('@/shared/core/sentenceMaking').MakeItem[]

  /**
   * 这一条是一本书。书本身不存正文，只按顺序引用若干篇文章当章节。
   * 列表里书显示成一个带书脊的框，被收进书里的章节不再单独出现。
   */
  isBook?: boolean
  /** 剑雅合集书：所有系列真题收在这里，目录按 册 → Test → 部分 三级显示 */
  examCollection?: boolean
  /** 四六级真题合集（「英语六级」这本书）：所有年份、所有套的各部分都是它的章（cetPaper.organizeCetLibrary） */
  cetCollection?: '四' | '六'
  /** 章节顺序：文章 id 列表 */
  chapterIds?: string[]
  /** 读到第几章（下标）。对应 TypeWords 的 Dict.lastLearnIndex */
  lastLearnIndex?: number
  /** 被收进哪本书。有值的文章在列表里隐藏。 */
  partOfBook?: string
  /** 列表里的手动排序位置。没有这个字段的按创建时间排在后面。 */
  sortIndex?: number
  /** 置顶：排在列表最前，不受手动排序影响 */
  pinned?: boolean
  /** 收藏 */
  starred?: boolean
  vocabBookId?: string
  /**
   * 试题（雅思阅读这类）：正文照常存在 sentences 里，题目单独存结构，按试卷的样子渲染。
   * 有这个字段的文章不分章节。
   */
  exam?: import('@/shared/core/examPaper').ExamPaper
  /** 自己做的答案：题号 → 答案 */
  examAnswers?: Record<number, string>
  /** 作文题：自己写的作文 */
  examEssay?: string
  audioFileName?: string
  audioUrl?: string
  createdAt: string
  updatedAt: string
}

export interface ArticleGroup {
  id: string
  name: string
  createdAt: string
  updatedAt: string
  bookNotes?: string[]
}

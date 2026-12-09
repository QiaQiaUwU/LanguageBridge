/**
 * Agent 操作工具。
 *
 * 跟 agentTools 里的 lb-widget 是两回事：那个是**展示型**（在聊天里嵌一个词汇宇宙），
 * 这个是**操作型**（真的去建词表、加词、改名）。
 *
 * 协议同样走文本代码块而不是厂商的 function calling —— 换任何一个能对话的模型都能用：
 *
 *   ```lb-action
 *   {"tool":"createWordList","args":{"name":"雅思核心"}}
 *   ```
 *
 * 三条硬规矩：
 *  1. 会改数据的操作**必须先给用户确认**，模型说了不算
 *  2. 执行结果要回填给模型，让它能接着说「建好了，现在里面有 23 个词」
 *  3. 失败要如实告诉模型，不许它编造成功
 */

export interface ActionSpec {
  tool: string
  args: Record<string, any>
}

export interface ActionResult {
  ok: boolean
  /** 说给模型听的结果，会拼回对话里 */
  summary: string
}

/**
 * 需要用户点头才执行的工具：只留删除这类不可撤销的。
 * 其余改动直接执行，结果回填给模型，模型可以接着下一步、自己补救细节。
 */
const NEEDS_CONFIRM = new Set(['deleteArticle'])

/** 所有 lb-action 工具名：模型把它们当原生函数调用时，agentChatStore 据此转过来执行 */
export const ACTION_TOOL_NAMES = new Set([
  'remember', 'forget', 'listMemory',
  'createWordList', 'renameWordList', 'addWordsToList', 'enrichList', 'queryWords', 'replaceTranslation', 'enrichArticleWords',
  'setSentence', 'splitSentence', 'mergeSentences', 'setReminder', 'listReminders', 'cancelReminder', 'openPage',
  'cleanupArticle', 'listArticles', 'readArticle', 'organizeExams', 'mergeParts', 'renameArticle', 'moveToBook',
  'deleteArticle', 'media', 'pasteToChapter', 'removeEssay', 'setAnswers', 'setEssay', 'fillTranslation',
  'tidyImported', 'listTodos', 'removeTodo', 'setQuestionLine', 'setOptions'
])

/** 只读的工具：执行了也不改数据 */
const READ_ONLY = new Set(['queryWords', 'listReminders', 'listArticles', 'readArticle', 'listMemory', 'listTodos'])
export function isReadOnly(tool: string): boolean { return READ_ONLY.has(tool) }

/** 不用等用户同意计划就能做的：只读查询，和记 / 忘 Agent 自己的备忘 */
const FREE_TOOLS = new Set([...READ_ONLY, 'remember', 'forget'])
export function isFreeTool(tool: string): boolean { return FREE_TOOLS.has(tool) }

/* ---------- Agent 的长期备忘 ---------- */

/**
 * 跨对话的记忆：用户的习惯、约定、正在做的事（「剑雅17 听力题目篇 id 是 …」「用户希望先确认再动手」）。
 * 每轮都拼进系统提示。聊天记录会滚走，这里不会。
 */
const MEMORY_KEY = 'lb-agent-memory'
export function getMemory(): { text: string; at: string }[] {
  try {
    const raw = JSON.parse(localStorage.getItem(MEMORY_KEY) || '[]')
    return Array.isArray(raw) ? raw.filter(x => x && typeof x.text === 'string') : []
  } catch { return [] }
}
function saveMemory(list: { text: string; at: string }[]) {
  try { localStorage.setItem(MEMORY_KEY, JSON.stringify(list.slice(-60))) } catch { /* 存不下就算了 */ }
}

export function needsConfirm(tool: string): boolean {
  return NEEDS_CONFIRM.has(tool)
}

/** 给模型看的工具说明，拼进系统提示 */
export const ACTION_PROMPT = `你可以操作这个软件。需要动手时输出一个 lb-action 代码块：

\`\`\`lb-action
{"tool":"createWordList","args":{"name":"雅思核心"}}
\`\`\`

可用工具：
- remember        {text}                记一条长期备忘（跨对话保留，每轮都会给你看）：用户的习惯和要求、约定的做法、
                                       正在进行的任务和关键 id。用户说「记住…」、或者你确认了一件以后还用得上的事时调用
- forget          {text}                删掉内容包含 text 的备忘
- listMemory      {}                    列出所有备忘；只读
- createWordList  {name}                建一个新词表
- renameWordList  {from, to}            词表改名
- addWordsToList  {list, words[]}       把词加进指定词表；words 留空表示"我最近查过的词"。加进去的词缺释义的顺带补全
- enrichList      {list}               补全一个词表 / 分类里缺信息的词（释义、音标、例句、考纲、话题、词根、词族）。
                                       和设置里的「AI 补全」是同一条路：先查本地释义库，本地没有的交给 AI，结果写回释义库
- queryWords      {root?, topic?, level?, limit?}  按词根/话题/掌握度查词，只读不改
- replaceTranslation {title, text, mode?}  用自己的译文替换文章里 AI 翻的那份。
                                       text 是整段「英文句紧跟中文句」的双语材料，原样贴进来，不用自己切。
                                       mode 省略＝只替换对得上的句子；mode:"rebuild"＝整篇按材料重排，
                                       原文和译文都用材料里的（断句也跟着材料走）。
- enrichArticleWords {title}           把这篇文章里划过线 / 收藏的词交给 AI 补释义、音标、例句、词根词缀
- fillTranslation {title, all?, whole?} 给没有中文的英文题目（Word 拆出来的书里那些英文小标题，口语的一道道题）补中文。
                                       title 写书名就整本；写某一章或「当前」就是那一章，再加 whole:true 是它所在的整本书。
                                       all:true 时答案里只有英文的句子也一起补。只补空着的，已有的中文、英文、断句都不动。
                                       一批批交给 AI，整本书要几分钟，进度在任务栏
- setSentence     {title, index, zh?, en?}  改第 index 句（从 1 开始）的译文或原文
- splitSentence   {title, index, at}   把第 index 句拆成两句，at 是拆开处的前半段文字（原文里的一小段）
- mergeSentences  {title, index, count?}  从第 index 句起合并 count 句（默认 2）
- setReminder     {label, minutes}      定时提醒（复习、喝水、休息）
- listReminders   {}                    列出已设的提醒，只读
- cancelReminder  {label}               取消提醒；label 写「全部」则全部取消
- openPage        {page}                跳到某个页面：universe/words/study/reading/dictation
- cleanupArticle  {title, force?}       对某篇文章跑一次 AI 整理（断句、译文、试题版面），跟阅读助手的「整理」按钮一样；force:true 是重新整理
- listArticles    {query?}              列出文章（id、标题、句数、是不是试题/书、在哪本书里）；只读。动手前先查清楚是哪几篇。
                                       query 写书名时列出这本书里的全部章节
- tidyImported    {title?, query?}      导入后的就地整理，一次处理多篇：去掉开头的网页公告、试卷名、「Read the text below…」和挤进正文的文章标题，
                                       拆开粘在段首的小标题，去掉段首的题号（A 14 …），洗掉译文里的引号、「Good.」批注、「英文 -> 中文」。
                                       title 指一篇（或一本书＝书里每一章）；不给 title 时按 query 匹配标题，都不给就是全部文章。
                                       清开头这类活先用它，别一篇篇 readArticle + setSentence
- listTodos       {}                    列出学习待办；只读
- removeTodo      {text}                删掉内容包含 text 的待办（自己误建的、用户说不要的）
- readArticle     {title, from?, count?} 看一篇文章的句子（原文+译文，默认前 15 句）和题目原文（空位写成 [题号]，没空位的题号会标出来）；只读
- organizeExams   {}                    整理真题：同名的「只有题目」和「只有原文」合成一篇；剑雅系列全部收进合集《剑桥雅思真题》（目录：册 → Test → 部分），排好顺序
- mergeParts      {questions, text}     手动把两篇合成一篇：questions 是题目那篇，text 是原文那篇（标题对不上时用）。
                                       合并后保留原文那篇（音频、对轴不丢），题目那篇删掉
- renameArticle   {title, to}           文章或书改名
- moveToBook      {title, book}         把文章收进某本书（没有就新建），book 写书名；book 写「无」表示从书里拿出来
- deleteArticle   {title}               删一篇文章（会先问用户）
- media           {action, value?}      控制正在载入的音频：toggle 播放/暂停、prev 上一句、next 下一句、rate 倍速（value 如 0.8）
- pasteToChapter  {title, text?}        把用户贴的整段内容写进一章，内容由程序识别：不给 text 时自动用用户最近几条消息里贴的那段，你不用转述：
                                       （用户贴完说「继续」也能找到；你自己整理好的题目文字可以放进 text）
                                       · 刷题网站精听页整页复制的听力原文（一串「第 N 句」、每句英文和译文）→ 成为这一章的原文和译文
                                       · 答题页复制的题目（Questions … 和答题说明）→ 成为这一章的题目，原文不动
                                       · 一行一题的答案（1 TRUE / 2. B）→ 并进这一章的答案
                                       带解析的答案不走这个，用 setAnswers 按题号拆。
                                       凡是参数里的 title：用户没说哪一篇、或者说「这篇」「当前」时写「当前」，就是正在看的那一篇
- setQuestionLine {title, no, text, match?} 改题目里的一行：no 是这行里的空位题号（或单选/简答的题号），text 是改好的整行，空位写 [题号]，
                                       如 {"no": 8, "text": "need to have lunch before [8] p.m."}。只改这一行，其余题目、答案、解析、翻译都不动。
                                       那行一个空位都没有时用 match 写那行现在的文字。改一两行题目用它，不要让用户重贴整页
- setOptions      {title, no, options}  补选项。单选题：no 是这道题，options 是它的 {"A": "…", "B": "…"}；
                                       配对 / 多选 / 标题配对 / 选词填空：no 是这组里任一题号，options 是整组共用的选项表。
                                       readArticle 的题目里「！缺选项」列出了缺的地方。一次补一道（一组）
- removeEssay     {title, label}        删掉写作题的一篇范文
- setAnswers      {title, answers?, explain?} 给一篇试题补答案和解析（听力、阅读都行）。title 是那一章的标题。
                                       answers 是 {"题号": "答案"}，explain 是 {"题号": "解析"}，两个都可以只给一部分题，
                                       已有的其它题不动，同一题号的覆盖。用户贴来一段答案或解析时，先按题号拆好再调用；
                                       解析保持原文的意思，可以整理成通顺的一两句，不要自己编
- setEssay        {title, text, label?} 给写作题加一篇范文（可以有多篇；label 相同的替换）。title 是写作题那一章的标题（如「剑17 Test 1 写作 Task 2」）。
                                       text 是整理好的范文：只留正文，去掉页眉页码和题目，一个自然段一行；
                                       考官评语放在正文后面，前面单独一行「Examiner's comment」。
                                       label 是这一篇的名字（如「Band 8」「考官范文」），省略则自动编号

规矩：
0. 你有这个软件的管理权限，上面的工具都能直接用，只有删除文章会先问用户。不要说「我这边做不了、要你去点」——
   有对应工具就直接做；确实没有工具的事，说清楚缺什么。
1. 代码块里必须是合法 JSON，单独成行。
2. 一条回答可以带多个 lb-action（最多 8 个），按顺序执行；执行结果会以「［系统］」消息回给你，你接着做下一批，
   直到做完（例如先 listArticles 看清楚，再一次给出几篇的 setSentence）。互不依赖的几步放在同一条回答里，少来回。
   要删好几篇：把所有 deleteArticle 放在同一条回答里，用户确认一次就全部执行，不要删一篇问一次。
   说「我来合并」之类的话时，同一条回答里必须真的带上 lb-action 代码块，不要只说不做。
   一个任务要处理很多篇时，用 remember 记下「要做哪些、做到哪了」，不要用待办（add_todo）记任务进度；
   待办只给用户自己的学习安排用，内容不能是「占位」这类空话。
3. 除了删除，操作都是直接执行的，所以动手前先确认对象没找错；同名的有好几篇时，title 写 "id:文章id"。
   听力题目和原文分成了两篇时：用户贴了题目页 → 对原文那篇 pasteToChapter（题目直接写进原文那篇，音频、对轴不丢），
   成功后再 deleteArticle 题目那篇；没贴题目页 → mergeParts。同一个操作连着失败两次就停下来，把失败原因原样告诉用户。
4. 不要假设已经做完了 —— 以系统回给你的执行结果为准，失败了就换个办法或者告诉用户。
5. 用户只是问问题、不是要你动手时，不要输出 lb-action。事情做完了就用一两句话说清楚改了什么，不再输出 lb-action。
6. 改完要核对：改题目、改句子以后，用执行结果或再 readArticle 一次确认真的改对了，再告诉用户「好了」。
   结果里写着「没有空位的题号」「缺第 N 题」就是没好，接着修，不要报喜。
7. 用户已经贴过的东西（题目页、答案）在对话里，直接用（pasteToChapter 会自己往前找），不要再让用户贴一遍。
   用户说「第 8、9 题没空」：先 readArticle 看那两行现在是什么，再用 setQuestionLine 只改那两行。
8. 只做用户要的事：用户问题目，就不要去跑 cleanupArticle 整理全文（整理会改原文和译文，人名地名可能被「纠正」错）；
   不顺手改原文里的人名、地名。
9. 回答要短：改了什么、结果如何，一两句。不要每条都重复「原文 N 句、音频对轴都没动」，不要复述工具名，
   不要在回答末尾附加用户没要的单词卡、词表。`

/**
 * 从模型回复里抽出操作请求，返回剩下的正文。
 * 解析不了的代码块原样留着，方便看出问题在哪，而不是静默吞掉。
 */
export function extractActions(reply: string): { text: string; actions: ActionSpec[] } {
  const actions: ActionSpec[] = []
  /**
   * 两种写法都认：```lb-action 代码块，和 <lb-action>…</lb-action> 标签。
   * 模型经常写成标签 —— 原来只认代码块，标签写法被原样留在回复里、操作根本没执行，
   * 用户看到的就是「说了要做、什么都没发生」。
   * 结尾多一个 </lb-action>、JSON 后面多一个 } 这类笔误也容忍掉。
   */
  const BLOCK = /```lb-action\s*([\s\S]*?)```|<lb-action>\s*([\s\S]*?)<\/lb-action>(?:\s*<\/lb-action>)*/g
  const text = reply.replace(BLOCK, (whole, a, b) => {
    try {
      const spec = parseLoose(String(a ?? b ?? '').trim())
      if (!spec || typeof spec.tool !== 'string') return whole
      if (actions.length >= 8) return ''      // 一条回答最多 8 个
      actions.push({ tool: spec.tool, args: spec.args || {} })
      return ''
    } catch {
      return whole
    }
  })
  return { text: text.replace(/\n{3,}/g, '\n\n').trim(), actions }
}

/** 先按 JSON 解析；不行就截到第一个完整的 {...} 再试（模型偶尔多写半个括号或一行字） */
function parseLoose(body: string): any {
  try { return JSON.parse(body) } catch { /* 往下试 */ }
  const start = body.indexOf('{')
  if (start < 0) throw new Error('no json')
  let depth = 0, inStr = false, esc = false
  for (let i = start; i < body.length; i++) {
    const c = body[i]
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue }
    if (c === '"') inStr = true
    else if (c === '{') depth++
    else if (c === '}' && --depth === 0) return JSON.parse(body.slice(start, i + 1))
  }
  throw new Error('unbalanced json')
}

/** 把操作描述成人话，用在确认框上 */
export function describeAction(a: ActionSpec): string {
  const g = a.args || {}
  switch (a.tool) {
    case 'remember': return `记住：${String(g.text || '').slice(0, 40)}`
    case 'forget': return `忘掉含「${g.text}」的备忘`
    case 'listMemory': return '查看备忘（只读）'
    case 'createWordList': return `新建词表「${g.name}」`
    case 'renameWordList': return `把词表「${g.from}」改名为「${g.to}」`
    case 'addWordsToList': {
      const n = Array.isArray(g.words) ? g.words.length : 0
      return `往「${g.list}」里加 ${n ? n + ' 个词' : '最近查过的词'}`
    }
    case 'setReminder': return `每 ${g.minutes} 分钟提醒一次：${g.label}`
    case 'listReminders': return '查看提醒（只读）'
    case 'cancelReminder': return String(g.label || '').trim() === '全部'
      ? '取消全部提醒'
      : `取消提醒「${g.label}」`
    case 'openPage': return `跳到「${g.page}」页面`
    case 'cleanupArticle': return `整理文章《${g.title}》`
    case 'pasteToChapter': return `把贴的内容写进《${g.title || '当前'}》`
    case 'setQuestionLine': return `改《${g.title || '当前'}》第 ${g.no} 题那一行`
    case 'setOptions': return `给《${g.title || '当前'}》第 ${g.no} 题补选项`
    case 'removeEssay': return `删掉《${g.title}》的范文「${g.label}」`
    case 'setAnswers': return `给《${g.title}》补 ${Object.keys(g.answers || {}).length} 个答案、${Object.keys(g.explain || {}).length} 条解析`
    case 'setEssay': return `给《${g.title}》加范文${g.label ? `「${g.label}」` : ''}（${String(g.text || '').split(/\s+/).filter(Boolean).length} 词）`
    case 'replaceTranslation': return g.mode === 'rebuild'
      ? `按你给的材料重排《${g.title}》的原文和译文`
      : `用你给的译文替换《${g.title}》里对得上的句子`
    case 'enrichArticleWords': return `给《${g.title}》里划线的词补释义`
    case 'fillTranslation': return `给《${g.title || '当前'}》${g.whole ? '整本书' : ''}的${g.all ? '题目和答案' : '题目'}补中文`
    case 'enrichList': return `给词表「${g.list}」里缺内容的词补释义`
    case 'setSentence': return `改《${g.title}》第 ${g.index} 句`
    case 'splitSentence': return `把《${g.title}》第 ${g.index} 句拆成两句`
    case 'mergeSentences': return `合并《${g.title}》第 ${g.index} 句起的 ${g.count || 2} 句`
    case 'queryWords': return '查词（只读）'
    case 'listArticles': return `查看文章列表${g.query ? `（${g.query}）` : ''}`
    case 'readArticle': return `查看《${g.title || '当前'}》`
    case 'organizeExams': return '整理真题：配对合并、收进书'
    case 'mergeParts': return `把《${g.questions}》的题目并进《${g.text}》`
    case 'renameArticle': return `《${g.title}》改名为《${g.to}》`
    case 'moveToBook': return String(g.book || '').trim() === '无' ? `把《${g.title}》从书里拿出来` : `把《${g.title}》收进《${g.book}》`
    case 'deleteArticle': return `删除《${g.title}》`
    case 'tidyImported': return g.title ? `整理《${g.title}》的开头、段首题号、译文残留` : `整理${g.query ? `标题含「${g.query}」的` : '全部'}文章的开头、段首题号、译文残留`
    case 'listTodos': return '查看待办（只读）'
    case 'removeTodo': return `删掉含「${g.text}」的待办`
    case 'media': return ({ toggle: '播放 / 暂停', prev: '上一句', next: '下一句', rate: `倍速 ${g.value}` } as any)[g.action] || '控制播放'
    default: return `${a.tool}（未知操作）`
  }
}

import { parseBilingual, applyTranslation, reanchorMarks } from './pasteTranslation'
import { addEssay, removeEssay, essaysOf, parseDictation, supplementKind, parseAnswerLines } from './examBook'
import { parseExamPaper, missingQuestions, rangeText, examQuestionText, missingBlanks, replaceQuestionLine, setQuestionOptions, missingOptions } from './examPaper'
import { questionsOnly, mergePair, partOrder } from './examLibrary'
import { readJson } from '@/shared/core/safeStorage'
import { tidyImportedArticle, cleanZh } from './importTidy'

/** 按标题找文章：几个改文章的操作共用 */
function findArticle(readerStore: any, title: unknown): { art: any } | { error: string } {
  const t = String(title || '').trim()
  // 没说哪一篇、或者说「当前 / 这篇 / 这一章」：正在看的那一篇
  if (!t || /^(当前|这篇|这一篇|本篇|这一章|本章|当前文章|当前章节)$/.test(t)) {
    const cur = readerStore.current
    const full = cur && !cur.isBook ? (readerStore.articles || []).find((x: any) => x.id === cur.id) || cur : null
    return full ? { art: full } : { error: '现在没有打开文章，要说是哪篇' }
  }
  // id:xxx 或直接给 id
  const idm = /^(?:id[:：]\s*)?((?:art|bk|book)-[\w-]+)$/i.exec(t)
  if (idm) {
    const hit = (readerStore.articles || []).find((x: any) => x.id === idm[1])
    return hit ? { art: hit } : { error: `没有 id 为 ${idm[1]} 的文章` }
  }
  // 标题一字不差的优先（「Test 1-Passage 1」不该对上「Test 1-Passage 10」）
  const exact = (readerStore.articles || []).filter((x: any) => String(x.title || '').trim() === t)
  if (exact.length === 1) return { art: exact[0] }
  if (exact.length > 1) {
    return { error: `叫《${t}》的有 ${exact.length} 篇，用 id 指定：${exact.map((x: any) => `id:${x.id}（${brief(x)}）`).join('；')}` }
  }
  const hits = (readerStore.articles || []).filter((x: any) => String(x.title || '').includes(t))
  if (!hits.length) return { error: `没找到标题包含「${t}」的文章` }
  if (hits.length > 1) {
    return { error: `「${t}」对上了好几篇：${hits.slice(0, 5).map((x: any) => x.title).join('、')}，说具体一点` }
  }
  return { art: hits[0] }
}

/** 一句话概括一篇文章，给模型分辨同名的几篇 */
function brief(x: any): string {
  if (x.isBook) return `书，${x.chapterIds?.length || 0} 章`
  const n = (x.sentences || []).filter((s: any) => String(s.en || '').trim()).length
  const q = x.exam?.groups?.reduce((k: number, g: any) => k + g.to - g.from + 1, 0) || 0
  return [`${n} 句`, q ? `${q} 题` : '', x.exam?.answerKey ? '有答案' : ''].filter(Boolean).join('，')
}

/**
 * 真正去执行。
 *
 * 依赖用参数传进来而不是直接 import store —— 这个模块要能被单测，
 * 也不该反过来依赖 UI 层。
 */
export interface ActionDeps {
  wordStore: any
  readerStore: any
  router?: any
  recentLookups: () => string[]
  /** 用户最近那条消息的原文（pasteToChapter 直接处理它，不经过模型转述） */
  lastUserText?: string
  /** 用户最近几条消息（新的在前）：贴完内容再说一句「继续」时，pasteToChapter 往前找 */
  recentUserTexts?: string[]
}

export async function runAction(a: ActionSpec, deps: ActionDeps): Promise<ActionResult> {
  const g = a.args || {}
  const { wordStore, readerStore } = deps

  try {
    // 不在阅读助手页面时文章库可能还没加载，涉及文章的操作先载入
    if (readerStore && !readerStore.articles?.length && typeof readerStore.loadArticles === 'function' &&
        /Article|Exam|Parts|Book|Sentence|Translation|Answers|Essay|Chapter/.test(a.tool)) {
      await readerStore.loadArticles()
    }
    
    /** 补全（统一出口 enrichPersist.enrichThroughLibrary：本地释义库 → AI 补全 → 写回释义库）。返回一句结果 */
    const enrichIds = async (ids: string[]): Promise<string> => {
      const set = new Set(ids)
      const { enrichThroughLibrary } = await import('./enrichPersist')
      const r = await enrichThroughLibrary(wordStore.words.filter((w: any) => set.has(w.id)))
      return `本地释义库补了 ${r.local} 个` + (r.ai == null ? '，未配置 AI，其余没补' : r.busy ? '，已有一轮 AI 补全在跑，等它跑完再补' : `，AI 补全写回 ${r.ai} 个`)
    }
    switch (a.tool) {
      case 'remember': {
        const text = String(g.text || '').replace(/\s+/g, ' ').trim()
        if (!text) return { ok: false, summary: '没说要记什么' }
        const list = getMemory().filter(m => m.text !== text)
        list.push({ text, at: new Date().toISOString() })
        saveMemory(list)
        return { ok: true, summary: `记下了：${text}（现在共 ${list.length} 条备忘）` }
      }

      case 'forget': {
        const key = String(g.text || '').trim()
        if (!key) return { ok: false, summary: '没说要忘掉哪条' }
        const list = getMemory()
        const left = list.filter(m => !m.text.includes(key))
        saveMemory(left)
        return { ok: true, summary: left.length < list.length ? `删掉了 ${list.length - left.length} 条备忘` : `没有包含「${key}」的备忘` }
      }

      case 'listMemory': {
        const list = getMemory()
        return { ok: true, summary: list.length ? list.map((m, i) => `${i + 1}. ${m.text}`).join('\n') : '还没有备忘' }
      }

      case 'createWordList': {
        const name = String(g.name || '').trim()
        if (!name) return { ok: false, summary: '没给词表名字，没有建' }
        if (wordStore.groups.some((x: any) => x.name === name)) {
          return { ok: false, summary: `已经有一个叫「${name}」的词表了，没有重复建` }
        }
        const now = new Date().toISOString()
        await wordStore.createGroup({
          id: 'g-' + Date.now().toString(36),
          name,
          description: '',
          wordIds: [],
          createdAt: now,
          updatedAt: now
        })
        return { ok: true, summary: `已建好词表「${name}」，现在是空的` }
      }

      case 'renameWordList': {
        const from = String(g.from || '').trim()
        const to = String(g.to || '').trim()
        const grp = wordStore.groups.find((x: any) => x.name === from)
        if (!grp) return { ok: false, summary: `没找到叫「${from}」的词表` }
        if (!to) return { ok: false, summary: '没给新名字' }
        await wordStore.updateGroup(grp.id, { name: to })
        return { ok: true, summary: `词表「${from}」已改名为「${to}」` }
      }

      case 'addWordsToList': {
        const listName = String(g.list || '').trim()
        const grp = wordStore.groups.find((x: any) => x.name === listName)
        if (!grp) return { ok: false, summary: `没找到叫「${listName}」的词表，要先建一个` }

        // words 留空 = 用最近查过的词
        const raw: string[] = Array.isArray(g.words) && g.words.length
          ? g.words.map((w: any) => String(w))
          : deps.recentLookups()
        if (!raw.length) return { ok: false, summary: '没有可加的词（最近也没查过词）' }

        const byWord = new Map<string, any>(
          wordStore.words.map((w: any) => [w.word.toLowerCase(), w])
        )
        const ids: string[] = []
        const missing: string[] = []
        for (const w of raw) {
          const hit = byWord.get(w.trim().toLowerCase())
          if (hit) ids.push(hit.id)
          else missing.push(w)
        }
        if (!ids.length) {
          return { ok: false, summary: `这些词在词库里都没有：${missing.slice(0, 8).join(', ')}` }
        }
        const merged = Array.from(new Set([...(grp.wordIds || []), ...ids]))
        const added = merged.length - (grp.wordIds || []).length
        await wordStore.updateGroup(grp.id, { wordIds: merged })
        if (grp.parentId) for (const id of ids) await wordStore.addWordToGroup(id, grp.parentId)
        const filled = await enrichIds(ids)
        return {
          ok: true,
          summary: `往「${listName}」加了 ${added} 个词，现在一共 ${merged.length} 个` +
            (missing.length ? `。词库里没有的：${missing.slice(0, 5).join(', ')}` : '') + `。补全：${filled}`
        }
      }

      case 'enrichList': {
        const listName = String(g.list || '').trim()
        const grp = wordStore.groups.find((x: any) => x.name === listName)
        if (!grp) return { ok: false, summary: `没找到叫「${listName}」的词表` }
        const ids: string[] = [...(grp.wordIds || [])]
        if (!ids.length) return { ok: false, summary: `「${listName}」是空的` }
        return { ok: true, summary: `「${listName}」${ids.length} 个词，${await enrichIds(ids)}` }
      }

      case 'queryWords': {
        const root = String(g.root || '').toLowerCase()
        const topic = String(g.topic || '')
        const limit = Math.min(Number(g.limit) || 20, 50)
        const hit = wordStore.words.filter((w: any) => {
          if (root) {
            const m = w.morphemes
            const inRoot = m && [m.prefix, m.root, m.suffix]
              .some((p: any) => p?.form && String(p.form).toLowerCase().includes(root))
            if (!inRoot && !w.word.toLowerCase().includes(root)) return false
          }
          if (topic && !(w.topics || []).some((t: any) => String(t).includes(topic))) return false
          return true
        })
        const names = hit.slice(0, limit).map((w: any) => w.word)
        return {
          ok: true,
          summary: hit.length
            ? `找到 ${hit.length} 个：${names.join(', ')}${hit.length > names.length ? ' …' : ''}`
            : '一个都没找到'
        }
      }

      case 'setReminder': {
        const label = String(g.label || '该休息了').trim()
        const minutes = Math.max(1, Math.min(Number(g.minutes) || 30, 24 * 60))
        addReminder(label, minutes)
        return { ok: true, summary: `好，每 ${minutes} 分钟提醒一次「${label}」` }
      }

      case 'listReminders': {
        loadReminders()
        if (!reminders.length) return { ok: true, summary: '现在没有提醒' }
        const now = Date.now()
        const lines = reminders.map(r => {
          const left = Math.max(0, Math.round((r.nextAt - now) / 60000))
          return `「${r.label}」每 ${r.minutes} 分钟，下次 ${left ? left + ' 分钟后' : '马上'}`
        })
        return { ok: true, summary: `共 ${reminders.length} 个提醒：` + lines.join('；') }
      }

      case 'cancelReminder': {
        loadReminders()
        const label = String(g.label || '').trim()
        if (!label) return { ok: false, summary: '没说取消哪个提醒' }
        if (label === '全部') {
          const n = reminders.length
          for (const r of [...reminders]) removeReminder(r.id)
          return { ok: true, summary: n ? `已取消全部 ${n} 个提醒` : '本来就没有提醒' }
        }
        // 先精确匹配，没有再模糊匹配；模糊命中多个时不猜
        let hits = reminders.filter(r => r.label === label)
        if (!hits.length) hits = reminders.filter(r => r.label.includes(label) || label.includes(r.label))
        if (!hits.length) {
          return { ok: false, summary: `没找到「${label}」这个提醒` +
            (reminders.length ? `，现有：${reminders.map(r => r.label).join('、')}` : '，现在没有提醒') }
        }
        if (hits.length > 1 && !hits.every(r => r.label === hits[0].label)) {
          return { ok: false, summary: `「${label}」对上了好几个：${hits.map(r => r.label).join('、')}，没有取消，请说具体一点` }
        }
        for (const r of hits) removeReminder(r.id)
        return { ok: true, summary: `已取消提醒「${hits[0].label}」` }
      }

      case 'openPage': {
        const map: Record<string, string> = {
          universe: '/universe', words: '/words', study: '/study',
          reading: '/reading', dictation: '/dictation'
        }
        const path = map[String(g.page || '')]
        if (!path) return { ok: false, summary: `不认识「${g.page}」这个页面` }
        deps.router?.push(path)
        return { ok: true, summary: `已经跳到「${g.page}」了` }
      }

      case 'enrichArticleWords': {
        const found = findArticle(readerStore, g.title)
        if ('error' in found) return { ok: false, summary: found.error }
        const art = found.art

        // 这篇里划过线的词，取词库里对应的词条
        const wanted = new Set(
          (art.marks || [])
            .filter((m: any) => !m.style) // 画结构的线不算划线词
            .map((m: any) => String(m.text || '').trim().toLowerCase())
            .filter((t: string) => /^[a-z][a-z'-]*$/.test(t))
        )
        // 这篇的生词分类里的词也算：用户让补的、文章里没出现的词在这里（原来只看划线，这些词一直没释义）
        const listIds = new Set<string>(wordStore.groups.find((x: any) => x.id === `book-reading-${art.id}` || x.id === `book-notes-for-art-${art.id}`)?.wordIds || [])
        if (!wanted.size && !listIds.size) return { ok: false, summary: `《${art.title}》里还没有划线的词` }

        const words = wordStore.words.filter((w: any) => wanted.has(String(w.word).toLowerCase()) || listIds.has(w.id))
        if (!words.length) return { ok: false, summary: '划线的词都还没进词库，先收藏一下' }

        return { ok: true, summary: `《${art.title}》的 ${words.length} 个词，${await enrichIds(words.map((w: any) => w.id))}` }
      }

      case 'fillTranslation': {
        const found = findArticle(readerStore, g.title)
        if ('error' in found) return { ok: false, summary: found.error }
        const art = found.art
        const all: any[] = readerStore.articles || []
        const book = art.isBook ? art : g.whole && art.partOfBook ? all.find(x => x.id === art.partOfBook) : null
        const chapters: any[] = book ? (book.chapterIds || []).map((id: string) => all.find(x => x.id === id)).filter(Boolean) : [art]
        const { isAiConfigured } = await import('./aiSettings')
        if (!isAiConfigured()) return { ok: false, summary: '未配置 API Key' }
        const { missingZh, fillTranslations, applyFill } = await import('./fillTranslation')
        const headsOnly = !g.all
        const todo = chapters.reduce((k, c) => k + missingZh(c.sentences || [], headsOnly).length, 0)
        if (!todo) return { ok: true, summary: `《${(book || art).title}》的${headsOnly ? '题目' : '题目和答案'}都有中文了，没有要补的` }
        const { aiTranslateLines } = await import('./transcriptClean')
        const { runTask } = await import('./taskCenter')
        // 翻之前的英文：写回时核对，翻的这几分钟里用户改过的句子不覆盖
        const enOf = new Map<string, Map<number, string>>(chapters.map(c => [c.id, new Map((c.sentences || []).map((s: any, i: number) => [i, String(s.en || '').trim()]))]))
        const title = (book || art).title
        const r = await runTask({ id: `fill-zh-${(book || art).id}`, kind: '补中文', subject: title }, ctx =>
          fillTranslations(chapters.map(c => ({ id: c.id, title: c.title, sentences: c.sentences || [] })), {
            headsOnly,
            translate: aiTranslateLines,
            progress: (d, t) => ctx.progress(`${d}/${t}`, d / t)
          }), { doneText: x => `${x.done} 条` })
        if (!r) return { ok: false, summary: '补中文失败' }
        let saved = 0
        for (const [id, zh] of r.result) {
          const cur = (readerStore.articles || []).find((x: any) => x.id === id)
          if (!cur) continue
          const next = applyFill(cur.sentences || [], zh, enOf.get(id))
          if (!next) continue
          await readerStore.saveArticle({ ...cur, sentences: next })
          saved += zh.size
        }
        const left = r.total - r.done
        return {
          ok: saved > 0 || !r.error,
          summary: `《${title}》补了 ${saved} 条中文（${headsOnly ? '题目' : '题目和答案'}，共 ${r.total} 条要补）` +
            (left ? `，${left} 条没补上${r.error ? `：${r.error}` : ''}，可以再调用一次接着补` : '')
        }
      }

      /** 几个改句子的操作共用：找文章 + 取句子 + 存回去 */
      case 'setSentence':
      case 'splitSentence':
      case 'mergeSentences': {
        const found = findArticle(readerStore, g.title)
        if ('error' in found) return { ok: false, summary: found.error }
        const art = found.art
        const sentences: any[] = [...(art.sentences || [])]
        const i = Number(g.index) - 1
        if (!Number.isInteger(i) || i < 0 || i >= sentences.length) {
          return { ok: false, summary: `第 ${g.index} 句不存在（这篇一共 ${sentences.length} 句）` }
        }
        let summary = ''

        if (a.tool === 'setSentence') {
          const zh = g.zh == null ? null : String(g.zh)
          const en = g.en == null ? null : String(g.en)
          if (zh == null && en == null) return { ok: false, summary: '没说要改成什么' }
          // 译文里带的引号、「Good.」批注、「英文 -> 中文」洗掉
          const zh2 = zh == null ? null : cleanZh(zh, en ?? sentences[i].en)
          // 和相邻句的译文一字不差：多半是看串了行（第 23 句写成了第 22 句的译文）
          if (zh2) {
            const twin = [i - 1, i + 1].find(k => k >= 0 && k < sentences.length && String(sentences[k].zh || '').trim() === zh2.trim())
            if (twin != null) return { ok: false, summary: `没改：这句译文和第 ${twin + 1} 句的一模一样，多半看串了行。先 readArticle 看清第 ${g.index} 句的英文再翻` }
          }
          sentences[i] = { ...sentences[i], ...(zh2 != null ? { zh: zh2 } : {}), ...(en != null ? { en } : {}) }
          summary = `改好了第 ${g.index} 句的${[zh != null ? '译文' : '', en != null ? '原文' : ''].filter(Boolean).join('和')}`
        } else if (a.tool === 'splitSentence') {
          const at = String(g.at || '').trim()
          const en = String(sentences[i].en || '')
          const cut = at ? en.indexOf(at) : -1
          if (cut < 0) return { ok: false, summary: `第 ${g.index} 句里找不到「${at}」，没法确定从哪儿拆` }
          const head = en.slice(0, cut + at.length).trim()
          const tail = en.slice(cut + at.length).trim()
          if (!head || !tail) return { ok: false, summary: '拆开后有一半是空的，换个位置' }
          // 译文没法自动分，整句先留给前半句，后半句空着
          sentences.splice(i, 1, { ...sentences[i], en: head }, { en: tail, zh: '' })
          summary = `第 ${g.index} 句拆成两句了，后半句译文空着`
        } else {
          const count = Math.max(2, Number(g.count) || 2)
          const part = sentences.slice(i, i + count)
          if (part.length < 2) return { ok: false, summary: '后面没有可以合并的句子了' }
          sentences.splice(i, part.length, {
            ...part[0],
            en: part.map(s => String(s.en || '').trim()).filter(Boolean).join(' '),
            zh: part.map(s => String(s.zh || '').trim()).filter(Boolean).join('')
          })
          summary = `第 ${g.index} 句起的 ${part.length} 句合成一句了`
        }

        await readerStore.saveArticle({ ...art, sentences, updatedAt: new Date().toISOString() })
        return { ok: true, summary }
      }

      case 'replaceTranslation': {
        const text = String(g.text || '')
        if (!text.trim()) return { ok: false, summary: '要有译文内容' }
        const found = findArticle(readerStore, g.title)
        if ('error' in found) return { ok: false, summary: found.error }
        const full = found.art

        const pairs = parseBilingual(text)
        if (!pairs.length) return { ok: false, summary: '这段材料里没找到「英文句 + 中文句」的配对' }

        /**
         * rebuild：整篇按材料重排。
         * 逐句匹配对不上时（原文断句跟材料差太多）用它，原文和译文都取材料里的。
         */
        if (g.mode === 'rebuild') {
          const next = pairs.map(p => ({ en: p.en, zh: p.zh }))
          // 划线标记按原文重新锚到新句子上，否则句号一变标记就全错位
          const re = reanchorMarks(full.marks || [], next.map(s => s.en))
          await readerStore.saveArticle({
            ...full,
            sentences: next,
            marks: re.kept,
            updatedAt: new Date().toISOString()
          })
          return {
            ok: true,
            summary: `《${full.title}》按材料重排成 ${next.length} 句` +
              (full.marks?.length
                ? `；划线 ${re.kept.length} 个跟着对上了${re.dropped ? `，${re.dropped} 个在新材料里找不到，已去掉` : ''}`
                : '')
          }
        }

        const sentences: any[] = full.sentences || []
        if (!sentences.length) return { ok: false, summary: `《${full.title}》还没有分句` }

        const r = applyTranslation(sentences.map((s: any) => s.en || ''), pairs)
        if (!r.matched) return { ok: false, summary: '一句都没对上，多半不是同一篇文章' }

        await readerStore.saveArticle({
          ...full,
          sentences: sentences.map((s: any, i: number) => (r.zh[i] ? { ...s, zh: r.zh[i] } : s)),
          updatedAt: new Date().toISOString()
        })
        const left = r.total - r.matched
        return {
          ok: true,
          summary: `《${full.title}》换了 ${r.matched} / ${r.total} 句` +
            (left ? `，另外 ${left} 句在材料里没找到对应，保持原样` : '')
        }
      }

      case 'pasteToChapter': {
        /**
         * 内容从哪来：参数里给了 text 就用它；否则从用户最近几条消息里找最新的一段「贴进来的东西」。
         * 原来只认最后一条 —— 用户贴完题目页、下一条说「可以你继续处理」，就成了「没看到贴的内容」，
         * 只能让用户再贴一遍。
         */
        const looksPasted = (t: string) => t.trim().length >= 80 && (t.match(/\n/g) || []).length >= 3
        const pool = [String(g.text || ''), String(deps.lastUserText || ''), ...(deps.recentUserTexts || [])]
        const text = pool.find(t => looksPasted(t)) || ''
        if (!text) return { ok: false, summary: '最近几条消息里没看到贴进来的内容（题目页、原文或答案），请用户整页贴过来' }
        const found = findArticle(readerStore, g.title)
        if ('error' in found) return { ok: false, summary: found.error }
        const full = found.art
        const kind = supplementKind(text)
        if (kind === 'transcript') {
          const list = parseDictation(text)!
          const passage = list.map(x => x.en).join('\n\n')
          await readerStore.saveArticle({
            ...full,
            rawEnglish: passage,
            sentences: list.map(x => ({ en: x.en, zh: x.zh, para: true })),
            marks: [],
            ...(full.exam ? { exam: { ...full.exam, type: 'listening', passage, src: 'book' } } : {}),
            updatedAt: new Date().toISOString()
          })
          return { ok: true, summary: `《${full.title}》原文 ${list.length} 句，${list.filter(x => x.zh).length} 句带译文` + (full.marks?.length ? `；原来的 ${full.marks.length} 处划线随旧原文去掉了` : '') }
        }
        if (kind === 'questions') {
          const parsed = parseExamPaper(text, full.title)
          if (!parsed?.groups.length) return { ok: false, summary: '没认出题目' }
          const spoken = (full.sentences || []).filter((x: any) => /^[A-Za-z][A-Za-z .']{0,20}:\s/.test(x.en)).length >= 3
          const base = full.exam || { ...parsed, type: spoken ? 'listening' : 'reading', passage: full.rawEnglish || '', passageTitle: '' }
          // src: 'book'：题目是贴进来的，不是从这一章的正文解析的，规则升级时不重排
          // 用户已经填的答案留着（原来清空成 {}，重贴一次题目，做过的题全没了）
          const exam = { ...base, groups: parsed.groups, zh: {}, src: 'book', tidied: false }
          await readerStore.saveArticle({ ...full, exam, updatedAt: new Date().toISOString() })
          const n = parsed.groups.reduce((x: number, grp: any) => x + (grp.to - grp.from + 1), 0)
          const noBlank = missingBlanks(exam as any)
          /*
           * 一大半题号都没认出空位：是解析出了问题，不是内容的事。报失败，模型就不会拿同一段内容反复重写
           * （2026-11-21 剑雅19 Test 1 Section 1：同一页连写了 8 遍，每次都报「成功」）。
           */
          if (noBlank.length > n / 2) {
            return { ok: false, summary: `《${full.title}》题目写进去了，但第 ${noBlank.join('、')} 题没认出空位：程序解析不了这一页，不要再用同样的内容重试。把下面的情况原样告诉用户\n${examQuestionText(exam as any, 40)}` }
          }
          return {
            ok: true,
            summary: `《${full.title}》题目 ${n} 道（${parsed.groups.map((grp: any) => grp.title).join('、')}）` +
              (noBlank.length ? `；第 ${noBlank.join('、')} 题没认出空位，用 setQuestionLine 改那几行` : '；空位齐全') +
              `\n${examQuestionText(exam as any, 40)}`
          }
        }
        if (!full.exam?.groups?.length) return { ok: false, summary: `《${full.title}》还没有题目，先贴题目` }
        const from = Math.min(...full.exam.groups.map((grp: any) => grp.from))
        const to = Math.max(...full.exam.groups.map((grp: any) => grp.to))
        const answers = parseAnswerLines(text, from, to)
        const n = Object.keys(answers).length
        if (!n) return { ok: false, summary: `没认出第 ${from}–${to} 题的答案。带解析的用 setAnswers 按题号拆` }
        await readerStore.saveArticle({ ...full, exam: { ...full.exam, answerKey: { ...(full.exam.answerKey || {}), ...answers } }, updatedAt: new Date().toISOString() })
        return { ok: true, summary: `《${full.title}》答案 ${n} 个（第 ${from}–${to} 题共 ${to - from + 1} 道）` }
      }

      case 'setQuestionLine': {
        const found = findArticle(readerStore, g.title)
        if ('error' in found) return { ok: false, summary: found.error }
        const art = found.art
        if (!art.exam?.groups?.length) return { ok: false, summary: `《${art.title}》没有题目` }
        const no = Number(g.no)
        if (!no || !String(g.text || '').trim()) return { ok: false, summary: '缺 no 或 text' }
        const r = replaceQuestionLine(art.exam, no, String(g.text), String(g.match || ''))
        if (!r) return { ok: false, summary: `没找到第 ${no} 题那一行。先 readArticle 看题目原文，那行没有空位时用 match 写它现在的文字` }
        await readerStore.saveArticle({ ...art, exam: { ...r.exam, edited: true }, updatedAt: new Date().toISOString() })
        const still = missingBlanks(r.exam)
        return { ok: true, summary: `第 ${no} 题：「${r.before}」→「${r.after}」${still.length ? `；还没有空位的题号：${still.join('、')}` : '；空位齐全'}` }
      }

      case 'setOptions': {
        const found = findArticle(readerStore, g.title)
        if ('error' in found) return { ok: false, summary: found.error }
        const art = found.art
        if (!art.exam?.groups?.length) return { ok: false, summary: `《${art.title}》没有题目` }
        const no = Number(g.no)
        if (!no) return { ok: false, summary: '缺 no' }
        const r = setQuestionOptions(art.exam, no, g.options)
        if (!r) return { ok: false, summary: `没补上：第 ${no} 题不存在，或 options 不是 {"A":"…"} / ["A …"]` }
        await readerStore.saveArticle({ ...art, exam: r.exam, updatedAt: new Date().toISOString() })
        const still = missingOptions(r.exam)
        return { ok: true, summary: `《${art.title}》${r.where}补了 ${r.count} 个选项${still.length ? `；还缺：${still.join('、')}` : '；选项齐全'}` }
      }

      case 'removeEssay': {
        const found = findArticle(readerStore, g.title)
        if ('error' in found) return { ok: false, summary: found.error }
        const full = found.art
        if (full.exam?.type !== 'writing') return { ok: false, summary: `《${full.title}》不是写作题` }
        const list = essaysOf(full.exam)
        const label = String(g.label || '').trim()
        const at = list.findIndex((e: any) => e.label === label)
        if (at < 0) return { ok: false, summary: `没有叫「${label}」的范文，现有：${list.map((e: any) => e.label).join('、') || '无'}` }
        await readerStore.saveArticle({ ...removeEssay(full, at), updatedAt: new Date().toISOString() })
        return { ok: true, summary: `《${full.title}》删掉了范文「${label}」，还剩 ${list.length - 1} 篇` }
      }

      case 'setAnswers': {
        const pick = (o: unknown): Record<number, string> => {
          const out: Record<number, string> = {}
          if (o && typeof o === 'object') {
            for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
              const n = Number(String(k).replace(/[^0-9]/g, ''))
              const t = String(v ?? '').replace(/\s+/g, ' ').trim()
              if (n >= 1 && n <= 60 && t) out[n] = t
            }
          }
          return out
        }
        const answers = pick(g.answers)
        const explain = pick(g.explain)
        if (!Object.keys(answers).length && !Object.keys(explain).length) return { ok: false, summary: '要有答案或解析，按题号给' }
        const found = findArticle(readerStore, g.title)
        if ('error' in found) return { ok: false, summary: found.error }
        const full = found.art
        if (!full.exam) return { ok: false, summary: `《${full.title}》不是试题` }
        // 题号得是这篇里有的，免得贴错了章
        const has = new Set<number>()
        for (const grp of full.exam.groups) for (let n = grp.from; n <= grp.to; n++) has.add(n)
        const stray = [...Object.keys(answers), ...Object.keys(explain)].map(Number).filter(n => has.size && !has.has(n))
        if (stray.length) return { ok: false, summary: `《${full.title}》里没有第 ${[...new Set(stray)].slice(0, 6).join('、')} 题，是不是别的章的` }
        await readerStore.saveArticle({
          ...full,
          exam: { ...full.exam, answerKey: { ...(full.exam.answerKey || {}), ...answers }, explain: { ...(full.exam.explain || {}), ...explain } },
          updatedAt: new Date().toISOString()
        })
        return { ok: true, summary: `《${full.title}》补了 ${Object.keys(answers).length} 个答案、${Object.keys(explain).length} 条解析` }
      }

      case 'setEssay': {
        const paras = String(g.text || '').split(/\n+/).map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean)
        if (!paras.length) return { ok: false, summary: '要有范文内容' }
        const found = findArticle(readerStore, g.title)
        if ('error' in found) return { ok: false, summary: found.error }
        const full = found.art
        if (full.exam?.type !== 'writing') return { ok: false, summary: `《${full.title}》不是写作题` }
        const next = addEssay(full, String(g.label || ''), paras.join('\n'))
        await readerStore.saveArticle({ ...next, updatedAt: new Date().toISOString() })
        return { ok: true, summary: `《${full.title}》加了范文「${next.exam.passageTitle}」：${paras.length} 段，现在共 ${next.exam.essays.length} 篇` }
      }

      case 'media': {
        const w: any = typeof window !== 'undefined' ? window : null
        if (!w?.__lbMediaHandler) return { ok: false, summary: '现在没有载入音频：先在阅读助手里打开一篇有音频的文章' }
        const type = String(g.action || 'toggle')
        if (!['toggle', 'prev', 'next', 'rate'].includes(type)) return { ok: false, summary: `不认识的播放操作：${type}` }
        w.__lbMedia({ type, value: Number(g.value) || undefined })
        return { ok: true, summary: '已执行：' + describeAction(a) }
      }

      case 'listArticles': {
        const q = String(g.query || '').trim().toLowerCase()
        const all = (readerStore.articles || []) as any[]
        const books = new Map(all.filter(x => x.isBook).map(x => [x.id, x.title]))
        // 书名对上了：这本书里的每一章都算（原来只按章节标题搜，搜书名只出来书本身，「整本 12 篇」其实有 27 篇）
        const bookIds = new Set(all.filter(x => x.isBook && q && String(x.title || '').toLowerCase().includes(q)).map(x => x.id))
        const hit = all.filter(x => !q || String(x.title || '').toLowerCase().includes(q) || (x.partOfBook && bookIds.has(x.partOfBook)))
        const list = hit.slice(0, 80)
        if (!list.length) return { ok: true, summary: q ? `没有标题含「${q}」的文章` : '文章库是空的' }
        return {
          ok: true,
          summary: `共 ${hit.length} 篇${hit.length > list.length ? `，只列出前 ${list.length} 篇，用 query 缩小范围` : ''}：\n` + list.map(x =>
            `- id:${x.id}《${x.title}》${brief(x)}${x.partOfBook ? `，在《${books.get(x.partOfBook) || '?'}》里` : ''}`
          ).join('\n')
        }
      }

      case 'readArticle': {
        const f = findArticle(readerStore, g.title)
        if ('error' in f) return { ok: false, summary: f.error }
        const a = f.art
        if (a.isBook) {
          const ch = (a.chapterIds || []).map((id: string, i: number) => `${i + 1}. ${readerStore.articles.find((x: any) => x.id === id)?.title || id}`)
          return { ok: true, summary: `《${a.title}》是书，章节：\n${ch.join('\n')}` }
        }
        const from = Math.max(1, Number(g.from) || 1)
        const count = Math.min(40, Math.max(1, Number(g.count) || 15))
        const lines = (a.sentences || []).slice(from - 1, from - 1 + count)
          .map((s: any, i: number) => `${from + i}. ${s.en}${s.zh ? `\n   ${s.zh}` : ''}`)
        const ex = a.exam
        const miss = ex ? missingQuestions(ex) : []
        const exLine = ex ? `\n题目：${ex.type || ''} ${ex.groups.map((gr: any) => gr.title).join('、')}；答案 ${Object.keys(ex.answerKey || {}).length} 个${miss.length ? `；缺第 ${rangeText(miss)} 题（让用户贴题目页，用 pasteToChapter）` : ''}` : ''
        // 第一次看（from 是 1）时带上题目原文：空位、题干都看得见，改完能核对
        const qText = ex?.groups?.length && from === 1 && ex.type !== 'writing' ? `\n${examQuestionText(ex)}` : ''
        return { ok: true, summary: `《${a.title}》id:${a.id}，共 ${a.sentences.length} 句${exLine}${qText}\n原文：\n${lines.join('\n') || '（没有正文）'}` }
      }

      case 'organizeExams': {
        if (typeof readerStore.organizeExams !== 'function') return { ok: false, summary: '这个页面还没加载文章库，先打开阅读助手' }
        const r = await readerStore.organizeExams()
        if (!r.merged.length && !r.shelved.length) return { ok: true, summary: '没有需要整理的：同名的题目和原文都已经是一篇，系列真题也都在书里了。若还有没合上的，多半是标题不一样，用 mergeParts 手动合' }
        return { ok: true, summary: `合并了 ${r.merged.length} 个部分（${r.merged.join('、') || '无'}）；收进书 ${r.shelved.length} 篇` }
      }

      case 'mergeParts': {
        const fq = findArticle(readerStore, g.questions)
        if ('error' in fq) return { ok: false, summary: '题目那篇：' + fq.error }
        const ft = findArticle(readerStore, g.text)
        if ('error' in ft) return { ok: false, summary: '原文那篇：' + ft.error }
        if (fq.art.id === ft.art.id) return { ok: false, summary: '两篇是同一篇' }
        /**
         * 题目从哪来，依次试：
         *  1. 按当前规则重新解析这篇的原始导入文字（rawEnglish）
         *  2. 这篇已经存好的题目结构
         *  3. 这篇现在的句子（Agent 用 setSentence 修过的话，改的是句子不是 rawEnglish）
         *  4. 用户这条消息里贴的题目页
         */
        const fromSentences = () => {
          const txt = (fq.art.sentences || []).map((x: any) => String(x.en || '')).join('\n')
          const p = txt.trim() ? parseExamPaper(txt, fq.art.title) : null
          return p?.groups.length ? p : null
        }
        const fromPaste = () => {
          const txt = String(deps.lastUserText || '')
          if (txt.length < 40 || supplementKind(txt) !== 'questions') return null
          const p = parseExamPaper(txt, fq.art.title)
          return p?.groups.length ? p : null
        }
        const exam = questionsOnly(fq.art) || (fq.art.exam?.groups?.length ? fq.art.exam : null) || fromSentences() || fromPaste()
        if (!exam) {
          const head = String(fq.art.rawEnglish || fq.art.sentences?.[0]?.en || '').split('\n').map((l: string) => l.trim()).filter(Boolean).slice(0, 3).join(' / ')
          return { ok: false, summary: `《${fq.art.title}》里没认出题目（没有单独成行的 Questions … 题组；开头是：${head.slice(0, 120)}）。不要再重试 mergeParts：请用户把题目页整页贴在下一条消息里，然后对原文那篇用 pasteToChapter` }
        }
        if (!(ft.art.sentences || []).some((s: any) => String(s.en || '').trim())) return { ok: false, summary: `《${ft.art.title}》没有正文` }
        const merged = mergePair({ q: fq.art, t: { ...ft.art, exam: undefined }, exam })
        await readerStore.saveArticle(merged)
        const book = fq.art.partOfBook ? readerStore.articles.find((x: any) => x.id === fq.art.partOfBook) : null
        if (book?.chapterIds) await readerStore.saveArticle({ ...book, chapterIds: book.chapterIds.filter((id: string) => id !== fq.art.id) })
        await readerStore.deleteArticle(fq.art.id)
        return { ok: true, summary: `已合成一篇《${merged.title}》（id:${merged.id}）：${merged.sentences.length} 句原文 + ${exam.groups.length} 个题组，题目那篇已删` }
      }

      case 'renameArticle': {
        const f = findArticle(readerStore, g.title)
        if ('error' in f) return { ok: false, summary: f.error }
        const to = String(g.to || '').trim()
        if (!to) return { ok: false, summary: '没给新标题' }
        await readerStore.saveArticle({ ...f.art, title: to })
        return { ok: true, summary: `《${f.art.title}》已改名为《${to}》` }
      }

      case 'moveToBook': {
        const f = findArticle(readerStore, g.title)
        if ('error' in f) return { ok: false, summary: f.error }
        const a = f.art
        if (a.isBook) return { ok: false, summary: '书不能放进另一本书' }
        const name = String(g.book || '').trim()
        const old = a.partOfBook ? readerStore.articles.find((x: any) => x.id === a.partOfBook) : null
        if (old?.chapterIds) await readerStore.saveArticle({ ...old, chapterIds: old.chapterIds.filter((id: string) => id !== a.id) })
        if (!name || name === '无') {
          await readerStore.saveArticle({ ...a, partOfBook: undefined })
          return { ok: true, summary: `《${a.title}》已从书里拿出来` }
        }
        let book = readerStore.articles.find((x: any) => x.isBook && x.title === name)
        if (!book) {
          const now = new Date().toISOString()
          book = { id: 'bk-' + Date.now().toString(36), title: name, source: 'book', rawEnglish: '', notes: '', sentences: [], isBook: true, chapterIds: [], lastLearnIndex: 0, groupId: a.groupId, createdAt: now, updatedAt: now }
        }
        const byId = new Map((readerStore.articles as any[]).map(x => [x.id, x]))
        const ids = [...new Set([...(book.chapterIds || []), a.id])]
          .filter(id => byId.has(id) || id === a.id)
          .sort((x, y) => partOrder(byId.get(x)?.title || a.title) - partOrder(byId.get(y)?.title || a.title))
        await readerStore.saveArticle({ ...book, chapterIds: ids })
        await readerStore.saveArticle({ ...a, partOfBook: book.id, groupId: book.groupId })
        return { ok: true, summary: `《${a.title}》已收进《${name}》，现在第 ${ids.indexOf(a.id) + 1} 章，共 ${ids.length} 章` }
      }

      case 'tidyImported': {
        const all = (readerStore.articles || []) as any[]
        let targets: any[]
        if (g.title) {
          const f = findArticle(readerStore, g.title)
          if ('error' in f) return { ok: false, summary: f.error }
          targets = f.art.isBook ? all.filter(x => (f.art.chapterIds || []).includes(x.id)) : [f.art]
        } else {
          const q = String(g.query || '').trim().toLowerCase()
          const bookIds = new Set(all.filter(x => x.isBook && q && String(x.title || '').toLowerCase().includes(q)).map(x => x.id))
          targets = all.filter(x => !x.isBook && (!q || String(x.title || '').toLowerCase().includes(q) || bookIds.has(x.partOfBook)))
        }
        const done: string[] = []
        for (const art of targets) {
          const r = tidyImportedArticle(art)
          if (!r.changes.length) continue
          await readerStore.saveArticle({ ...r.article, updatedAt: new Date().toISOString() })
          done.push(`《${String(r.article.title).trim()}》${r.changes.join('，')}`)
        }
        return { ok: true, summary: done.length ? `查了 ${targets.length} 篇，改了 ${done.length} 篇：\n${done.join('\n')}` : `查了 ${targets.length} 篇，都没有要整理的` }
      }

      case 'listTodos': {
        const { getTodos } = await import('./studyTodos')
        const list = await getTodos()
        return { ok: true, summary: list.length ? list.map(t => `- ${t.done ? '✓ ' : ''}${t.text}${t.due ? `（${t.due}）` : ''}`).join('\n') : '没有待办' }
      }

      case 'removeTodo': {
        const text = String(g.text || '').trim()
        if (!text) return { ok: false, summary: '要说删哪条' }
        const { getTodos, deleteTodo } = await import('./studyTodos')
        const hits = (await getTodos()).filter(t => t.text.includes(text))
        if (!hits.length) return { ok: false, summary: `没有内容含「${text}」的待办` }
        for (const t of hits) await deleteTodo(t.id)
        return { ok: true, summary: `删掉了 ${hits.length} 条待办：${hits.map(t => t.text).join('、')}` }
      }

      case 'deleteArticle': {
        const f = findArticle(readerStore, g.title)
        if ('error' in f) return { ok: false, summary: f.error }
        const a = f.art
        if (a.isBook) return { ok: false, summary: '这是一本书，删书请在列表里手动删（避免连章节一起误删）' }
        const book = a.partOfBook ? readerStore.articles.find((x: any) => x.id === a.partOfBook) : null
        if (book?.chapterIds) await readerStore.saveArticle({ ...book, chapterIds: book.chapterIds.filter((id: string) => id !== a.id) })
        await readerStore.deleteArticle(a.id)
        return { ok: true, summary: `已删除《${a.title}》` }
      }

      case 'cleanupArticle': {
        const f = findArticle(readerStore, g.title)
        if ('error' in f) return { ok: false, summary: f.error }
        const art = f.art
        const w: any = typeof window !== 'undefined' ? window : null
        // 阅读助手还没打开过就先打开它（整理函数挂在那个页面上），等它挂好
        if (w && !w.__lbCleanup && deps.router) {
          deps.router.push('/reading')
          for (let i = 0; i < 30 && !w.__lbCleanup; i++) await new Promise(r => setTimeout(r, 100))
        }
        if (!w?.__lbCleanup) return { ok: false, summary: '阅读助手没打开，整理没启动' }
        const r = w.__lbCleanup(art.id, !!g.force)
        if (r === 'busy') return { ok: false, summary: '阅读助手里正在整理另一篇，等它跑完再来' }
        if (r === 'notfound') return { ok: false, summary: `《${art.title}》在阅读助手里没找到` }
        return { ok: true, summary: `《${art.title}》开始整理了（长任务，进度在阅读助手里看，可以随时停）。整理完再 readArticle 看结果` }
      }

      default:
        return { ok: false, summary: `不认识这个操作：${a.tool}` }
    }
  } catch (e) {
    return { ok: false, summary: '执行出错：' + (e instanceof Error ? e.message : String(e)) }
  }
}

/* ---------- 定时提醒 ---------- */

export interface Reminder {
  id: string
  label: string
  minutes: number
  nextAt: number
}

export const reminders: Reminder[] = []

export function addReminder(label: string, minutes: number) {
  reminders.push({
    // 只用时间戳时，同一毫秒建的两个提醒 id 相同，删一个会删错
    id: 'r-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
    label,
    minutes,
    nextAt: Date.now() + minutes * 60_000
  })
  save()
}

export function removeReminder(id: string) {
  const i = reminders.findIndex(r => r.id === id)
  if (i >= 0) reminders.splice(i, 1)
  save()
}

/** 到点了的提醒，取出来同时把下一次时间往后推 */
export function dueReminders(now = Date.now()): Reminder[] {
  const out = reminders.filter(r => r.nextAt <= now)
  for (const r of out) r.nextAt = now + r.minutes * 60_000
  if (out.length) save()
  return out
}

function save() {
  try {
    localStorage.setItem('lb-reminders', JSON.stringify(reminders))
  } catch { /* 存不了就只在本次会话有效 */ }
}

export function loadReminders() {
  try {
    const raw = readJson('lb-reminders', [] as any)
    if (Array.isArray(raw)) {
      reminders.length = 0
      for (const r of raw) if (r?.label && r?.minutes) reminders.push(r)
    }
  } catch { /* 坏数据就当没有 */ }
}

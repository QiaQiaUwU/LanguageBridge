/**
 * 雅思题型：认题型 + 按题型把结构理顺。
 *
 * 导入的来路很多（做题网站整页复制、PDF 按版面提取、AI 整理、Agent 贴的），每一路出来的结构都可能歪：
 * 题干粘了题号被当成说明、四道单选的选项挤成一张表、「选两个」被拆成一道单选、配对题的选项表混在说明里、
 * 段落配对没有选项表只能手打字母……原来是哪里歪了补哪里，补了这头歪那头。
 *
 * 现在统一一步：雅思的答题说明是固定句式，先按说明认出是哪种题（classify），再按这种题「应该长什么样」
 * 把结构摆正（normalizeGroup）。解析器、AI 整理、Agent 贴题、题目面板显示前都过这一步，
 * 所以不管从哪一路进来、旧数据还是新数据，最后渲染的都是同一种结构。
 *
 * 题型（阅读 + 听力）和它们该有的结构：
 *   tfng / ynng     判断：每题一个 item（题干），judge 三个选项
 *   mcq             单选：每题一个 item，item.options 是这道题自己的 A–D
 *   mcq-multi       多选（Choose TWO letters）：几个题号共用一张 choices，items 为空，题干放说明里
 *   headings        段落标题配对：choices 是 i–x 标题表，items 是「Paragraph A」
 *   match-info      段落信息配对（Which paragraph contains…）：items 是信息句，letters 是段落字母（没有选项表）
 *   match           特征配对 / 分类（人名、年代、类别）：items + choices（A–G 列表）
 *   endings         句子结尾配对：items 是句子前半，choices 是 A–G 结尾
 *   summary-box     带选词框的摘要填空：notes（空位）+ choices（词框）
 *   fill            笔记 / 表格 / 流程图 / 表单 / 摘要 / 句子填空：notes 带空位，或 items 题干里带空位
 *   label           图 / 地图 / 平面图标注：有选项表（A–I 位置）就是 items + choices，没有就是填空
 *   short           简答：每题一个 item，一个输入框
 */
import type { ExamGroup, ExamItem, QuestionKind } from './examPaper.ts'

export type ExamSub = 'tfng' | 'ynng' | 'mcq' | 'mcq-multi' | 'headings' | 'match-info' | 'match' | 'endings' | 'summary-box' | 'fill' | 'label' | 'short' | 'other'

const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii']
/** 选项行：A–L 或罗马数字开头 */
const OPT = /^([A-L]|x{0,1}(?:ix|iv|v?i{0,3}))(?:[\s.、)）:]+)(\S.*)$/
/** 题号行（题号和题干可能粘在一起：「27What point…」） */
const ITEM = /^(\d{1,2})(?:[\s.、)）]+(.*)|(?=[A-Z“"‘(])(.+))$/
const itemText = (m: RegExpExecArray) => (m[2] ?? m[3] ?? '').trim()

/** 按答题说明认题型。说明是雅思的固定句式，比看结构可靠 */
export function classify(g: ExamGroup): ExamSub {
  const ins = [g.title, ...(g.instructions || [])].join(' \n ')
  const all = ins + ' ' + (g.items || []).map(i => i.text).join(' ') + ' ' + (g.judge || []).map(j => j.key).join(' ')
  if (/NOT GIVEN/.test(all) && /\bYES\b/.test(all) && !/\bTRUE\b/.test(all)) return 'ynng'
  if (/NOT GIVEN/.test(all)) return 'tfng'
  /*
   * 「Choose SIX answers from the box and write the correct letter, A–H, next to Questions 15–20」：
   * 听力的配对题（一列人名 / 地点，每个配一个字母），不是多选。原来被「Choose … answers」认成多选，整组没有作答位置。
   * 「Choose the correct letter, A–I, for Questions 15–20」（地图题的格子表）也是一题一个字母。
   */
  if (/from the box|next to (the )?Questions?\s*\d/i.test(ins) && !/Choose\s+(TWO|THREE)\s+letters/i.test(ins) && !/Complete the/i.test(ins)) return /Label the/i.test(ins) ? 'label' : 'match'
  if (/Choose the correct letter,?\s*[A-L]\s*[–—-]\s*[A-L],?\s*(for|next to)\b/i.test(ins)) return 'match'
  // 「Move the correct answers to the gap next to questions 15-20」「Choose the correct answer and move it into the gap」+ each of the following：拖拽配对
  if (/each of the following/i.test(ins) && /\bmove\b.*\b(gap|box)/i.test(ins)) return 'match'
  if (/Choose\s+(TWO|THREE|FOUR|FIVE)\s+(correct\s+)?(letters|answers)/i.test(ins)) return 'mcq-multi'
  if (/list of headings|correct heading for each/i.test(ins)) return 'headings'
  if (/Which (paragraph|section) contains|contains the following information|Which paragraph mentions|Identify the paragraph/i.test(ins)) return 'match-info'
  if (/correct ending|Complete each sentence with the correct/i.test(ins)) return 'endings'
  if (/Label the (diagram|map|plan|picture|chart)/i.test(ins)) return g.choices?.length || /letters?\s*,?\s*[A-L]\s*[–—-]\s*[A-L]/i.test(ins) ? 'label' : 'fill'
  if (/(list of words|from the box|words? in the box|list below|options?\s*[A-L]\s*[–—-]\s*[A-L])/i.test(ins) && /Complete/i.test(ins)) return 'summary-box'
  if (/Choose the correct letter|Circle the (appropriate|correct) letter/i.test(ins)) return 'mcq'
  if (/\b(Match|Classify|Look at the following)\b|which (person|researcher|scientist|writer|expert|period|company|place)/i.test(ins)) return 'match'
  if (/Answer the questions?|Answer each question/i.test(ins) && !/Complete/i.test(ins)) return 'short'
  if (/Complete the|ONE WORD|NO MORE THAN|WORDS? (AND\/OR|ONLY)/i.test(ins) || g.notes?.length) return 'fill'
  // 说明没认出来：看结构
  if (g.items?.some(i => i.options?.length)) return 'mcq'
  if (g.items?.length && g.choices?.length) return 'match'
  return g.kind === 'choice' ? 'mcq' : 'other'
}

const KIND_OF: Record<ExamSub, QuestionKind> = {
  tfng: 'tfng', ynng: 'ynng', mcq: 'choice', 'mcq-multi': 'choice', headings: 'other', 'match-info': 'other', match: 'other',
  endings: 'other', 'summary-box': 'fill', fill: 'fill', label: 'other', short: 'other', other: 'other'
}

/** 说明里写的字母范围：「paragraphs A–H」「letters A–G」 → ['A',…,'H']；「number, i–x」→ 罗马数字 */
export function letterRange(text: string): string[] {
  const r = /\b(i)\s*[–—\-~]\s*(i{1,3}|iv|vi{0,3}|ix|xi{0,2})\b/.exec(text)
  if (r && ROMAN.includes(r[2])) return ROMAN.slice(0, ROMAN.indexOf(r[2]) + 1)
  const m = /\b([A-L])\s*[–—\-~]\s*([A-L])\b/.exec(text)
  // 「the correct letter, A, B or C」「A, B, C or D」
  const or = m ? null : /,\s*((?:[A-L],\s*)+[A-L],?\s+or\s+[A-L])\b/.exec(text)
  if (or) return or[1].match(/\b[A-L]\b/g)!
  if (!m) return []
  const out: string[] = []
  for (let c = m[1].charCodeAt(0); c <= m[2].charCodeAt(0); c++) out.push(String.fromCharCode(c))
  return out.length >= 2 ? out : []
}

/** 说明里写了几段 / 几节：「has seven sections, A–G」→ ['A',…,'G'] */
function sectionLetters(text: string): string[] {
  const m = /\b(?:paragraphs?|sections?)\s*,?\s*([A-L])\s*[–—\-~]\s*([A-L])\b/i.exec(text)
  if (!m) return []
  const out: string[] = []
  for (let c = m[1].charCodeAt(0); c <= m[2].charCodeAt(0); c++) out.push(String.fromCharCode(c))
  return out
}

/** 配对题的一行「the eldest child 21」「Fundraising 16」：题干在前、题号（输入框）在后 */
const TRAIL_NO = /^(.*\S)\s+(\d{1,2})$|^(.*[A-Za-z.?!’”)])(\d{1,2})$/

/** 一行全是单个字母（地图题格子表的表头「Column 1 A B C D …」） */
const LETTER_ROW = /^(?:Column\s*\d*\s+)?(?:[A-L]\s+){3,}[A-L]$/

/**
 * 把一个题组摆成它的题型该有的样子。不改已经对的；返回新对象（原对象不动）。
 */
export function normalizeGroup(g0: ExamGroup): ExamGroup {
  const sub = classify(g0)
  const g: ExamGroup = { ...g0, instructions: [...(g0.instructions || [])], items: (g0.items || []).map(i => ({ ...i, ...(i.options ? { options: [...i.options] } : {}) })), sub }
  if (g0.choices) g.choices = [...g0.choices]
  /**
   * 简答、句子填空被当成了笔记：每一行都是「题号 + 一句题干」（4 What material…? / 1 Glass was first made in ……）。
   * 笔记的空位在行中间，这种是题号打头 —— 拆回一题一行，题干里的「……」就地填。
   */
  if (g.notes?.length && !g.items.length && g.notes.every(l => l.length >= 2 && 'blank' in l[0] && 'text' in l[1]) &&
      (sub === 'short' || g.notes.every(l => /[.…_]{2,}|\?\s*$/.test(l.map(x => ('text' in x ? x.text : ' ____ ')).join(''))))) {
    g.items = g.notes.map(l => ({ no: (l[0] as { blank: number }).blank, text: l.slice(1).map(x => ('text' in x ? x.text : ' ____ ')).join('').trim() }))
    delete g.notes; delete g.notesTitle
  }
  if (sub === 'fill' || sub === 'summary-box') {
    g.kind = 'fill'
    if (g.notes?.length || !g.items.length) {
      liftStems(g)
      // 选词填空的词框没复制下来：照说明里的字母范围给下拉，至少能作答
      if (sub === 'summary-box' && !g.choices?.length) {
        const L = letterRange(g.instructions.join(' '))
        if (L.length) { g.letters = L; g.boxMissing = true }
      }
      return g
    }
  }

  // 1. 说明里混着的题干（粘了题号的、或者本来就在说明里的）拿出来当题目
  liftStems(g)

  // 2. 说明里混着的选项表（标题表、人名表、结尾表、选词框）拿出来当 choices
  if (sub !== 'mcq' && sub !== 'tfng' && sub !== 'ynng') {
    const rest: string[] = []
    const lifted: { key: string; text: string }[] = []
    for (const l of g.instructions) {
      const m = OPT.exec(l.trim())
      // 行尾是本组题号的是题干（「A species brought back … 25」），不是选项
      const tail = /\s(\d{1,2})$/.exec(l.trim())
      const okKey = m && (sub === 'headings' ? ROMAN.includes(m[1]) : /^[A-L]$/.test(m[1])) && !(tail && +tail[1] >= g.from && +tail[1] <= g.to)
      if (m && okKey && !/^(Choose|Write|Complete|Match|Look|Classify|Label|Answer|Which|NB|Do the|In boxes|You may|Reading Passage|List of|The (text|passage|reading))/i.test(l.trim())) lifted.push({ key: m[1], text: m[2].trim() })
      else if (lifted.length && /^[a-z(]/.test(l.trim())) lifted[lifted.length - 1].text += ' ' + l.trim()
      else rest.push(l)
    }
    if (lifted.length >= 2 && (!g.choices?.length || lifted.length > g.choices.length)) { g.choices = lifted; g.instructions = rest }
  }

  // 2b. 配对题的题目写成「题干 + 题号」（the eldest child 21），在说明里：拿出来当题目；格子表的表头丢掉
  if ((sub === 'match' || sub === 'label' || sub === 'endings') && !g.items.length) {
    const rest: string[] = []
    const add: ExamItem[] = []
    for (const l of g.instructions) {
      const m = TRAIL_NO.exec(l.trim())
      const no = m ? +(m[2] ?? m[4]) : 0
      const stem = m ? (m[1] ?? m[3]) : ''
      if (m && no >= g.from && no <= g.to && !add.some(x => x.no === no) && words(stem) <= 40 && !/^(Choose|Write|Questions?|Look|Match|Move)\b/i.test(stem)) add.push({ no, text: stem })
      else rest.push(l)
    }
    if (add.length >= Math.min(2, g.to - g.from + 1)) { g.items = add.sort((a, b) => a.no - b.no); g.instructions = rest }
  }
  if (sub === 'match' || sub === 'label') g.instructions = g.instructions.filter(l => !LETTER_ROW.test(l.trim()))

  // 3. 按题型定形
  if (sub === 'mcq') {
    g.kind = 'choice'
    // 选项全挤在一张表里：按 A 重新开始切块，一题一块
    if (g.items.length && g.items.every(i => !i.options?.length) && g.choices?.length) {
      const blocks: { key: string; text: string }[][] = []
      for (const c of g.choices) { if (!blocks.length || (c.key === 'A' && blocks[blocks.length - 1].length)) blocks.push([]); blocks[blocks.length - 1].push(c) }
      if (blocks.length === g.items.length) { g.items.forEach((it, i) => { it.options = blocks[i] }); delete g.choices }
    }
  } else if (sub === 'mcq-multi') {
    g.kind = 'choice'
    // 被拆成「一道题 + 自己的选项」的：选项提成共用的表，题干放回说明，按题号范围一起答
    const withOpts = g.items.find(i => i.options?.length)
    if (withOpts) {
      g.choices = withOpts.options
      if (withOpts.text) g.instructions.push(withOpts.text)
      g.items = []
    } else if (g.choices?.length) {
      for (const it of g.items) if (it.text) g.instructions.push(it.text)
      g.items = []
    } else {
      // 选项没复制下来：按「Choose TWO letters, A–E」给出只有字母的选项，照样能勾
      const L = letterRange(g.instructions.join(' ')).filter(k => /^[A-L]$/.test(k))
      if (L.length >= 3) {
        for (const it of g.items) if (it.text) g.instructions.push(it.text)
        g.items = []
        g.choices = L.map(key => ({ key, text: '' }))
        g.boxMissing = true
      }
    }
  } else if (sub === 'tfng' || sub === 'ynng') {
    g.kind = sub
    if (!g.judge?.length) g.judge = sub === 'tfng'
      ? [{ key: 'TRUE', desc: 'if the statement agrees with the information' }, { key: 'FALSE', desc: 'if the statement contradicts the information' }, { key: 'NOT GIVEN', desc: 'if there is no information on this' }]
      : [{ key: 'YES', desc: 'if the statement agrees with the claims of the writer' }, { key: 'NO', desc: 'if the statement contradicts the claims of the writer' }, { key: 'NOT GIVEN', desc: 'if it is impossible to say what the writer thinks about this' }]
    // 判断题每题下面网页重复印的 TRUE / FALSE 选项不要
    for (const it of g.items) delete it.options
  } else {
    g.kind = KIND_OF[sub]
    // 配对类每题不该有自己的选项：有的话并成共用的表
    if (g.items.some(i => i.options?.length) && !g.choices?.length) g.choices = g.items.find(i => i.options?.length)!.options
    for (const it of g.items) delete it.options
    // 没有选项表、说明写了字母范围（Which paragraph contains… A–H）：下拉选字母
    if (!g.choices?.length) {
      const ins = g.instructions.join(' ')
      // 标题配对写的是「Write the correct number, i–x」，段落字母是另一个范围：先找罗马数字
      let L = sub === 'headings' ? letterRange(ins.replace(/\b[A-L]\s*[–—\-~]\s*[A-L]\b/g, '')) : letterRange(ins)
      // 标题配对连「i–x」都没写（「move it into the gap」）：标题一般比段落多两三个，给到 n+3
      if (sub === 'headings' && !L.length) L = ROMAN.slice(0, Math.min(ROMAN.length, Math.max(8, g.to - g.from + 4)))
      // 配对题连字母范围都没写（「move it into the gap」，选项表又没复制下来）：给到 A–H，至少能作答
      if (!L.length && g.items.length && (sub === 'match' || sub === 'endings')) L = 'ABCDEFGH'.slice(0, Math.max(6, Math.min(8, g.to - g.from + 3))).split('')
      if (L.length) g.letters = L
      // 选项表（标题表、人名表、结尾表、词框）没复制下来：标出来，界面上提示
      if (sub === 'headings' || sub === 'match' || sub === 'endings' || sub === 'label') g.boxMissing = true
    }
    // 标题配对没有「Paragraph B」这种题目行：按「has seven sections, A–G」一段一题补上（有例题时是后面那几段）
    if (sub === 'headings' && !g.items.length) {
      const S = sectionLetters(g.instructions.join(' '))
      const n = g.to - g.from + 1
      if (S.length >= n) g.items = S.slice(S.length - n).map((k, i) => ({ no: g.from + i, text: `Section ${k}` }))
    }
  }
  return g
}

/** 说明里本组题号开头的行 → 题目（题号粘着题干也认） */
function liftStems(g: ExamGroup) {
  const have = new Set(g.items.map(i => i.no))
  const rest: string[] = []
  const add: ExamItem[] = []
  for (const l of g.instructions) {
    const m = ITEM.exec(l.trim())
    const no = m ? Number(m[1]) : 0
    if (m && no >= g.from && no <= g.to && itemText(m) && !have.has(no) && !(g.notes?.length)) { add.push({ no, text: itemText(m) }); have.add(no) }
    else rest.push(l)
  }
  if (add.length) { g.items = [...g.items, ...add].sort((a, b) => a.no - b.no); g.instructions = rest }
}

const words = (l: string) => l.split(/\s+/).filter(Boolean).length

export function normalizeGroups(groups: ExamGroup[]): ExamGroup[] {
  return (groups || []).map(normalizeGroup)
}

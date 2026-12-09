/**
 * 已经导入的文章就地整理：只动出问题的那几处，不整篇重排（整篇重排会丢掉 AI 整理过的题目、解析和手改过的译文）。
 *
 * 2026-11-16 起：
 *  - 开头：做题网站的停服公告、试卷名（剑雅19Test 4-Passage 1）、答题说明（Read the text below and answer questions 1-13）、
 *    文章标题挤进了第 1 句 —— 去掉，标题挪回试题标题栏。原来要 Agent 一篇篇读、一篇篇改，四十多篇做了几十步还漏了。
 *  - 小标题粘在段落前面：「Researchers are working to reduce these threats A Last year…」拆成两句。
 *  - 段首的题号：「A 14 Conservationists…」去掉 14（译文里被译成「14位环保主义者」的一起去掉），记成标题配对题的题目。
 *  - 译文里 AI 留下的东西：整句套着引号、句尾「Good.」「Better …」这类批注、「英文 -> 中文」。
 *
 * 导入时（ReadingAssistant.buildArticle）、打开文章时、Agent 的 tidyImported 都走这里。
 */
import { PAPER_NAME, PAPER_INTRO } from './sitePaste.ts'
import { introRange, attachParagraphNos } from './examPaper.ts'

const CJK = /[\u4e00-\u9fff]/
const NOTICE = /(?:^|(?<=[\s。]))[\u4e00-\u9fff][^。\n]*?(?:停止登录|停止服务|koolearn\.com|模考记录|学习数据|提前导出)[^。\n]*。?/gi

/** AI 审稿时写在译文后面的英文批注 */
const REVIEW_TAIL = /\s+(?:Good|OK|Okay|Fine|Correct|Better|Note|Revised|Check|Alternatively|Perfect)\b[\s\S]*$/

/**
 * 洗一条译文。en 是对应的英文（用来认「英文 -> 中文」这种把原文也抄进来的）。
 * 不认识的写法原样返回，不会把正常译文洗坏。
 */
export function cleanZh(zh: string, en = ''): string {
  let t = String(zh ?? '').replace(/\u00a0/g, ' ').trim()
  if (!t) return ''
  // 「英文原句 -> 中文」「英文 → 中文」
  const arrow = /^([\s\S]*?)\s*(?:->|→|=>|⟶)\s*(?=[\u4e00-\u9fff“"‘「（(])/.exec(t)
  if (arrow && !CJK.test(arrow[1]) && /[A-Za-z]{3}/.test(arrow[1])) t = t.slice(arrow[0].length).trim()
  // 「译文：」「中文：」
  t = t.replace(/^(?:译文|中文|翻译|Translation)\s*[:：]\s*/i, '')
  // 整句用英文双引号包着、后面跟批注：「"……。" Good.」「"……。" Better "inactive" "已停用". Good.」
  if (t.startsWith('"')) {
    const close = (() => {
      for (let i = 1; i < t.length; i++) {
        if (t[i] !== '"') continue
        const rest = t.slice(i + 1)
        if (!rest.trim() || REVIEW_TAIL.test(' ' + rest.trimStart())) return i
      }
      return -1
    })()
    if (close > 0 && CJK.test(t.slice(1, close))) t = t.slice(1, close).trim()
  }
  // 句尾单独的批注（引号外）
  const tail = REVIEW_TAIL.exec(t)
  if (tail && CJK.test(t.slice(0, tail.index)) && !CJK.test(tail[0].replace(/"[^"]*"/g, ''))) t = t.slice(0, tail.index).trim()
  // 只剩英文、而且就是原句：没翻
  if (en && !CJK.test(t) && t.replace(/\W+/g, '').toLowerCase() === en.replace(/\W+/g, '').toLowerCase()) return ''
  return t
}

/** 像不像小标题：短、没收句、不是段落字母 */
export function looksLikeHeading(s: string): boolean {
  const t = s.trim()
  if (!t || CJK.test(t) || /^[A-H]\.?$/.test(t) || /^[a-z]/.test(t)) return false
  const n = t.split(/\s+/).length
  return n <= 14 && t.length <= 110 && !/[.!?…:;,"'’”)\]]$/.test(t) && /[A-Za-z]{3}/.test(t)
}

export interface TidyResult<T> {
  article: T
  changes: string[]
}

type Sent = { en: string; zh: string; [k: string]: any }

/** 第 1 句前面的公告、试卷名、答题说明、文章标题去掉 */
function stripOpening(s: Sent, passageTitle: string, passageSub: string): { s: Sent | null; title?: string; changed: boolean } {
  let en = String(s.en || '')
  let zh = String(s.zh || '')
  const before = en
  en = en.replace(NOTICE, ' ').replace(/\s{2,}/g, ' ').trim()
  zh = zh.replace(NOTICE, ' ').replace(/\s{2,}/g, ' ').trim()
  let foundTitle = ''
  const name = new RegExp('^' + PAPER_NAME.source + '\\S*\\s*', 'i').exec(en)
  if (name) en = en.slice(name[0].length).trim()
  const intro = new RegExp('^' + PAPER_INTRO.source + '\\s*', 'i').exec(en)
  if (intro) en = en.slice(intro[0].length).trim()
  // 试卷名 / 说明后面紧跟着的文章标题、副标题（已知的才去掉）
  for (const t of [passageTitle, passageSub]) {
    const x = t.trim()
    if (x && en.toLowerCase().startsWith(x.toLowerCase() + ' ')) { en = en.slice(x.length).trim(); if (!foundTitle) foundTitle = x }
  }
  // 中文里也照着去掉试卷名
  zh = zh.replace(new RegExp('^' + PAPER_NAME.source + '\\S*\\s*', 'i'), '').trim()
  if (en === before && zh === String(s.zh || '')) return { s, changed: false }
  if (!en) return { s: null, changed: true }
  // 英文变了，中文还带着公告的那半截（只剩正文那句的中文就留着）
  return { s: { ...s, en, zh }, title: foundTitle || undefined, changed: true }
}

/**
 * 就地整理一篇。返回新的文章对象（没改就原样返回）和改了什么。
 * 只处理：开头几句、段首题号、粘在一起的小标题、译文残留、标题首尾空格。
 */
export function tidyImportedArticle<T extends { title?: string; sentences?: Sent[]; exam?: any }>(art: T): TidyResult<T> {
  const changes: string[] = []
  let sentences: Sent[] = [...(art.sentences || [])]
  let exam = art.exam ? { ...art.exam } : undefined
  let title = art.title

  if (typeof title === 'string' && title !== title.trim()) { title = title.trim(); changes.push('标题去掉首尾空格') }

  // 1. 开头：最多看前 3 句（公告可能单独成句，也可能和标题挤在一句）
  let opened = false
  for (let k = 0; k < 3 && k < sentences.length; k++) {
    const r = stripOpening(sentences[k], exam?.passageTitle || '', exam?.passageSub || '')
    if (!r.changed) continue
    opened = true
    if (r.s) sentences[k] = r.s
    else { sentences.splice(k, 1); k-- }
  }
  if (opened) changes.push('开头去掉了公告、试卷名、答题说明')

  // 2. 小标题粘在段落字母前面：「Researchers are working … threats A Last year, …」「… themselves. A For thousands …」
  const next: Sent[] = []
  let split = 0
  // 只认「下一个该出现的段落字母」：上一段是 B，这里只认 C —— 正文里的「plan A」「vitamin B」不会被切
  let expect = 'A'
  for (const [si, s] of sentences.entries()) {
    const en = String(s.en || '')
    const lead = /^([A-H])\.?\s+(?=[A-Z‘“"'(])/.exec(en)
    // 第一段的 A 只在开头几句里认（导语 / 小标题 + A 段）；后面的段落字母要接着前面的走
    if (expect === 'A' && si >= 4) { next.push(s); continue }
    if (lead) { expect = String.fromCharCode(lead[1].charCodeAt(0) + 1); next.push(s); continue }
    const m = new RegExp(`^(.{3,140}?)\\s+(${expect})\\s+(?=[A-Z‘“"'(])`).exec(en)
    const head = m ? m[1].trim() : ''
    const okHead = m && (looksLikeHeading(head) || (/[.!?’”]$/.test(head) && head.split(/\s+/).length >= 4))
    if (!okHead) { next.push(s); continue }
    expect = String.fromCharCode(expect.charCodeAt(0) + 1)
    const body = en.slice(m!.index + m![0].length).trim()
    if (body.split(/\s+/).length < 4) { next.push(s); continue }
    // 中文里有同一个段落字母，就在那儿切开；没有的话整句中文给正文那半
    const zh = String(s.zh || '')
    const zm = new RegExp(`^([\\s\\S]+?)\\s*${m![2]}\\s+(?=[\\u4e00-\\u9fff“「])`).exec(zh)
    next.push({ ...s, en: head, zh: zm ? zm[1].trim() : '', ...(looksLikeHeading(head) ? { para: true } : {}) })
    next.push({ en: `${m![2]} ${body}`, zh: zm ? `${m![2]} ${zh.slice(zm[0].length).trim()}` : zh, para: true })
    split++
  }
  if (split) { sentences = next; changes.push(`拆开 ${split} 处粘在段首的小标题`) }

  // 3. 段首题号：「A 14 Conservationists」→「A Conservationists」，译文「A 14位环保主义者」一起去掉
  const range: [number, number] | null = exam ? introRange(exam.intro || '') || groupsRange(exam.groups) : null
  if (range) {
    const found: { letter: string; no: number }[] = []
    sentences = sentences.map(s => {
      const m = /^([A-H])\.?\s+(\d{1,2})\s+(?=[A-Z‘“"'(])/.exec(String(s.en || ''))
      if (!m || +m[2] < range[0] || +m[2] > range[1]) return s
      found.push({ letter: m[1], no: +m[2] })
      const no = m[2]
      const zh = String(s.zh || '').replace(new RegExp(`^(${m[1]}\\.?\\s*)?${no}\\s*(?:位|名|个|只|项|条)?\\s*`), (_x, a) => (a ? `${m[1]} ` : ''))
      return { ...s, en: `${m[1]} ${String(s.en).slice(m[0].length)}`, zh }
    })
    if (found.length) {
      changes.push(`段首去掉 ${found.length} 个题号`)
      if (exam && exam.src !== 'book') {
        const before = JSON.stringify(exam.groups || [])
        exam.groups = attachParagraphNos(exam.groups || [], found)
        if (JSON.stringify(exam.groups) !== before) changes.push('标题配对题补上了「Paragraph A…」')
      }
    }
  }

  // 4. 译文残留
  let washed = 0
  sentences = sentences.map(s => {
    const z = cleanZh(String(s.zh || ''), String(s.en || ''))
    if (z === String(s.zh || '')) return s
    washed++
    return { ...s, zh: z }
  })
  if (washed) changes.push(`洗掉 ${washed} 句译文里的引号、批注`)

  if (!changes.length) return { article: art, changes }
  return { article: { ...art, title, sentences, ...(exam ? { exam } : {}) }, changes }
}

function groupsRange(groups: any[] | undefined): [number, number] | null {
  if (!groups?.length) return null
  return [Math.min(...groups.map(g => g.from)), Math.max(...groups.map(g => g.to))]
}

/** 这一篇开头像不像还带着网页的东西（打开文章时据此决定要不要就地整理） */
export function needsTidy(art: { title?: string; sentences?: Sent[] }): boolean {
  const first = (art.sentences || []).slice(0, 3).map(s => String(s.en || '')).join(' ')
  if (typeof art.title === 'string' && art.title !== art.title.trim()) return true
  NOTICE.lastIndex = 0
  return NOTICE.test(first) || new RegExp('^' + PAPER_NAME.source, 'i').test(first.trim()) ||
    (art.sentences || []).some(s => /^"[\s\S]*"\s+(Good|Better|OK)\b|\s(->|→)\s/.test(String(s.zh || ''))) ||
    (!!(art as any).exam && (art.sentences || []).some(s => /^[A-H]\.?\s+\d{1,2}\s+[A-Z‘“"']/.test(String(s.en || ''))))
}

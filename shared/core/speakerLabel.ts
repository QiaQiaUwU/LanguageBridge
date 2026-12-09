/**
 * 听力原文里的说话人标签：「JAN: Oh, hello.」「Receptionist: Good morning.」「R: …」「peter: …」。
 *
 * 标签留在原文里给人看，但它不是录音里说出来的话：
 *  - 听写时不该算进答案（原来「Jan」被当成句子的第一个词，不写就扣分）；
 *  - 对轴时不该参与（音频里没有这个词，硬塞进去会让句首对不上）。
 */

/** 冒号前面这些词不是人名，是正文（「Note: …」「Example: …」「Name: Jane」） */
const NOT_SPEAKER = new Set([
  'note', 'notes', 'example', 'answer', 'question', 'questions', 'remember', 'tip', 'warning', 'hint',
  'name', 'address', 'date', 'time', 'cost', 'price', 'total', 'location', 'email', 'phone', 'tel',
  'day', 'days', 'from', 'to', 'subject', 're', 'ps', 'p.s.', 'nb', 'n.b.', 'source', 'title', 'part', 'section'
])

/** 行首最多三个词（人名、职称）或 1~3 个大写字母（R、W、M1），后面跟冒号和空白 */
const LABEL = /^\s*([A-Za-z][A-Za-z.'’]{0,14}(?:[ -][A-Za-z][A-Za-z.'’]{0,14}){0,2}|[A-Z]{1,3}\d?)\s*[:：]\s+(?=\S)/

/** 句首的说话人标签（含冒号和空白）；没有返回空串 */
export function speakerLabelOf(en: string): string {
  const m = LABEL.exec(en || '')
  if (!m) return ''
  const name = m[1].trim()
  if (NOT_SPEAKER.has(name.toLowerCase())) return ''
  // 小写开头的只认单个词（新版剑雅的小型大写字母提出来是小写：peter:），免得把「so here's the thing: …」当成说话人
  if (/^[a-z]/.test(name) && /\s/.test(name)) return ''
  return m[0]
}

/** 去掉句首的说话人标签，只留录音里真正说出来的话 */
export function stripSpeaker(en: string): string {
  const l = speakerLabelOf(en)
  return l ? en.slice(l.length) : en || ''
}

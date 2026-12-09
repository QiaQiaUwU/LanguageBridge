/**
 * 范文限时默写：找范文、取题目、拼范文段落、解析打分。运行：npm run test:writing
 * 真实素材用新版《雅思作文》（/home/claude/w1.docx，没有就跳过）。
 */
import { existsSync, readFileSync } from 'node:fs'
import { readDocx } from '../shared/core/docxRead.ts'
import { buildOutlineBook } from '../shared/core/outlineBook.ts'
import { essaySections, essayOf, questionOf, parseScore, buildScorePrompt, countWords } from '../shared/core/writingExam.ts'

let fail = 0
function ok(cond: unknown, msg: string) {
  if (!cond) { fail++; console.log('✗', msg) } else console.log('✓', msg)
}

/* ① 打分解析 */
const sc = parseScore({ overall: 6.3, criteria: [{ name: 'Task Response', band: 6.5, comment: 'x' }, { name: '', band: 5 }], summary: 's', corrections: [{ original: 'a', better: 'b', why: 'c' }, { original: 'x' }], missing: ['m', ''] })
ok(sc?.overall === 6.5 && sc.criteria.length === 1 && sc.corrections.length === 1 && sc.missing.length === 1, '分数按 0.5 取整，不完整的条目丢掉')
ok(parseScore({ criteria: [{ name: 'A', band: 6 }, { name: 'B', band: 7 }] })?.overall === 6.5, '没给总分就按四项平均')
ok(parseScore({ summary: 'x' }) === null && parseScore(null) === null, '没有分数就是 null')
ok(countWords("It's a well-known fact.") === 4, '数词：缩写、连字符算一个词')

/* ② 真实素材 */
const f = '/home/claude/w1.docx'
if (existsSync(f)) {
  const b = readFileSync(f)
  const d = await readDocx(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))
  const book = buildOutlineBook(d.lines.map((t, i) => ({ text: t, level: d.heads[i] || 0 })), '雅思作文')!
  const arts: any[] = book.chapters.map((c, i) => ({ id: 'c' + i, title: c.title, tocPath: c.path, sentences: c.sentences, chapters: c.outline }))
  const m1 = arts.find(a => a.title.startsWith('母题1：教育目的'))
  const secs = essaySections(m1)
  ok(secs.length === 1 && m1.sentences[secs[0]].en.startsWith('套模板范文'), '母题里只标「套模板范文」那一节')
  const essay = essayOf(m1, secs[0])
  ok(essay.length >= 3 && essay[0].label === 'Introduction' && essay[0].en.startsWith('People have different views') && essay[0].zh.startsWith('人们'), `范文按段落拼好（${essay.map(p => p.label).join(' / ')}）`)
  const q = questionOf(m1, secs[0])
  ok(q.title === '母题1：教育目的与作用' && q.prompt === '教育目的是培养社会有用成员，还是实现个人抱负？' && q.task === 2 && q.hint === 'Discuss both views', `题目：${q.title} / ${q.prompt} / Task ${q.task} / ${q.hint}`)
  const words = essaySections(arts.find(a => a.title === '1，核心词伙'))
  ok(words.length === 0, '纯词伙的章没有范文')
  const small = arts.find(a => a.title === '小作文')
  const ss = essaySections(small)
  ok(ss.length > 0 && questionOf(small, ss[0]).task === 1, `小作文的范文按 Task 1（${ss.length} 篇）`)
  const p = buildScorePrompt(q, 'My essay.', essay, 40, 1800)
  ok(p.includes('Task Response') && p.includes('40 分钟') && p.includes('People have different views'), '打分提示词带评分项、限时和范文')
} else console.log('（没有新版雅思作文，跳过真实素材）')

console.log(fail ? `\n${fail} 项失败` : '\n全部通过')
process.exit(fail ? 1 : 0)

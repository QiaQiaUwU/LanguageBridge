/** 单词笔记收拢：运行 npm run test:notes */
import { collectWordNotes } from '../shared/core/wordNotes.ts'
let fail = 0
const ok = (c: unknown, m: string) => { if (!c) { fail++; console.log('✗', m) } else console.log('✓', m) }
const w: any = { id: 'w1', word: 'arrive', updatedAt: '2026-10-01T00:00:00Z', userNote: '注意 arrive at / in',
  notesLog: [{ id: 'n1', text: 'AI 讲解', source: 'AI 讲解', at: '2026-10-12T10:00:00Z' }] }
const arts = [
  { id: 'a1', title: '旅行课文', marks: [{ id: 'm1', text: 'arrived', note: '过去式', createdAt: '2026-10-05T00:00:00Z' }, { id: 'm2', text: 'arrival', note: '名词' }, { id: 'm3', text: 'arrive', note: '' }] },
  { id: 'b1', title: '书', isBook: true, marks: [{ id: 'x', text: 'arrive', note: '书本身不算' }] }
]
const r = collectWordNotes(w, arts)
ok(r.length === 3, `三处各一条：${r.map(n => n.source).join('、')}`)
ok(r[0].source === 'AI 讲解' && r[0].deletable, '新的在前，自己记的能删')
ok(r.some(n => n.source === '阅读划线' && n.articleTitle === '旅行课文' && n.text === '过去式'), '变形 arrived 的划线笔记算进来，带文章名')
ok(!r.some(n => n.text === '名词'), 'arrival 不是 arrive 的变形，不算')
ok(!r.some(n => n.source === '阅读划线' && !n.text), '没写笔记的划线不算')
console.log(fail ? `\n${fail} 项失败` : '\n全部通过')
process.exit(fail ? 1 : 0)

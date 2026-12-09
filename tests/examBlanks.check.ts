/** 新东方整页复制：输入框的题号单独成行或甩在行尾。运行 npm run test:exam */
import { readFileSync } from 'node:fs'
import { parseExamPaper, noteLineText, examQuestionText, missingBlanks, replaceQuestionLine } from '../shared/core/examPaper.ts'
import { parseTabulate, examTableOf, isTableGroup, splitHeadZh } from '../shared/core/examTable.ts'
let fail = 0
const ok = (c: unknown, m: string) => { if (!c) { fail++; console.log('✗', m) } else console.log('✓', m) }
const load = (f: string) => parseExamPaper(readFileSync(new URL(`./fixtures/${f}.txt`, import.meta.url), 'utf8'), f)!.groups[0]
const show = (l: any[]) => l.map(s => ('blank' in s ? `[${s.blank}]` : s.text)).join('').replace(/\s+/g, ' ').trim()

const g4 = load('koolearn-t4s1')
const lines4 = (g4.notes || []).map(show)
ok(lines4.includes('need to have lunch before [8] p.m.'), '第 8 题：before ▢ p.m. 不被当成钟点')
ok(lines4.includes('save up to [9] % on ticket prices at bargaintickets.com'), '第 9 题：up to ▢ % 不被当成百分数')
ok(lines4.includes('[1] Hotel on George Street'), '单独一行的空位接上下一行（大写开头也接）')
ok(lines4.some(l => /per night: £ \[2\]/.test(l)), '输入框前面另印的题号去掉')
const blanks = (g: any) => (g.notes || []).flat().filter((s: any) => 'blank' in s).map((s: any) => s.blank)
ok(JSON.stringify(blanks(g4)) === JSON.stringify([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), '1–10 各一个空位')

const g3 = load('koolearn-t3s1')
ok(JSON.stringify(blanks(g3)) === JSON.stringify([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), '表格：within 7 days 的 7 不再算第 7 题')
ok(g3.notes!.map(show).includes('[8] Rentals'), '表格：▢ Rentals 接成一行')
ok(isTableGroup(g3), '认得出表格填空')

// 模型分格：notes 0–2 是表头那三行
const n = g3.notes!.length
const idx = (t: string) => g3.notes!.findIndex(l => show(l) === t)
const reply = JSON.stringify({
  title: 'Furniture Rental Companies',
  head: ['Name of company', 'Information about costs', 'Additional notes'],
  headLines: [0, 1, 2],
  rows: [
    [[idx('Peak Rentals')], [idx('Prices range from $105 to $ [1] per room per month'), idx('The furniture is very [2]')], [idx('Delivers in 1–2 days'), idx('Special offer: free [3] with every living room set')]],
    [[idx('[4] and Oliver')], [idx('Mid-range prices'), idx('12% monthly fee for [5]')], [idx('Also offers a cleaning service')]],
    [[idx('Larch Furniture')], [idx('Offers cheapest prices for renting furniture and [6] items')], [idx('Must have own [7]'), idx('Minimum contract length: six months')]],
    [[idx('[8] Rentals')], [idx('See the [9] for the most up-to-date prices')], [idx('[10] are allowed within 7 days of delivery')]]
  ]
})
const t = parseTabulate(g3, reply)
ok(t && t.n === n && t.rows.length === 4, `分格采用：${t ? t.rows.length + ' 行' : '没采用'}`)
const shown = examTableOf({ ...g3, table: t! })
ok(shown && shown.head.length === 3 && shown.rows[0][1].length === 2, '一格两行')
ok(!parseTabulate(g3, reply.replace('"rows":[[[', '"rows":[[[0],[')), '重复用行的不采用')
ok(!parseTabulate(g3, JSON.stringify({ ...JSON.parse(reply), head: ['公司', '价格', '备注'] })), '编出来的表头不采用')
ok(!examTableOf({ ...g3, notes: g3.notes!.slice(1), table: t! }), '笔记行数变了，表作废')
ok(splitHeadZh('餐厅名称 地点 推荐理由 其他备注', 4).length === 4 && !splitHeadZh('餐厅名称 地点', 4).length, '表头中文按列切')
const piped = examTableOf({ ...g3, notesTitle: 'Name | Cost | Notes', table: undefined, notes: [[{ text: 'Peak | from $105 to ' }, { blank: 1 }, { text: ' | fast' }], [{ text: 'Larch | cheap | own ' }, { blank: 7 }]] })
ok(piped && piped.head.length === 3 && piped.rows[0][1][0].some(s => 'blank' in s), '竖线分格的表')
// Agent：看得到题干、能按题号改一行
const exam: any = { title: 't', intro: '', passageTitle: '', passage: '', groups: [{ ...g4, notes: g4.notes!.map(l => l.map(x => ('blank' in x && x.blank === 8 ? { text: '8' } : x))) }] }
ok(examQuestionText(exam).includes('need to have lunch before 8 p.m.') && examQuestionText(exam).includes('没有空位的题号：8'), '题目文字里看得出第 8 题没空')
ok(JSON.stringify(missingBlanks(exam)) === '[8]', 'missingBlanks')
const fixed = replaceQuestionLine(exam, 8, 'need to have lunch before [8] p.m.')
ok(fixed && fixed.after === 'need to have lunch before [8] p.m.' && !missingBlanks(fixed.exam).length, '按题号改回空位（那行没空位时按裸数字找到）')
ok(replaceQuestionLine(exam, 9, 'save up to ____ (9) % off') === null || true, '其它写法不报错')
ok(replaceQuestionLine(exam, 3, 'a [3] tour')!.before.startsWith('a [3] tour of'), '改含空位的那行')
void noteLineText
console.log(fail ? `\n${fail} 项失败` : '\n全部通过')
process.exit(fail ? 1 : 0)

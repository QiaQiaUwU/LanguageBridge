/**
 * 分部分导入的真题：配对合并、收进书。
 * 运行：node --experimental-strip-types --no-warnings tests/examLibrary.check.ts
 */
import { planLibrary, planShelves, partKindOf, seriesOf, partOrder } from '../shared/core/examLibrary.ts'
import { parseExamPaper } from '../shared/core/examPaper.ts'

let fail = 0
const ok = (c: unknown, m: string) => { if (!c) { fail++; console.log('✗', m) } else console.log('✓', m) }
const S = (en: string, zh = '') => ({ en, zh })

// Section 2 题目页（选择题，没有 Listen 字样、没有原文）
const q2raw = `Questions 11–16
Choose the correct letter, A, B or C.
11
Heather says pottery differs from other art forms because
A it lasts longer in the ground.
B it is practised by more people.
C it can be repaired more easily.
12
Archaeologists sometimes identify the use of ancient pottery from
A the clay it was made with.
B the marks that are on it.
C the basic shape of it.
Questions 17–20
Complete the notes below.
Write ONE WORD for each answer.
The kiln is used to heat clay to around 17 degrees.
11、A12、B13、C14、A15、B16、C17、1200|twelve hundred18、glaze19、wheel20、shelf`
const q2exam = parseExamPaper(q2raw, '剑雅20Test 1-Section 2')!
ok(q2exam.type === 'listening' && !q2exam.passage, 'Section 2 题目页认成只有题目的听力')
ok(q2exam.answerKey?.[17] === '1200 / twelve hundred', 'Section 2 答案')

// 独白原文（不是对话），首句译文是网页按钮
const t2 = {
  id: 't2', title: '剑雅20 Test 1-Section 2', rawEnglish: 'Hello and welcome...', updatedAt: '2026-10-07T10:00:00Z',
  sentences: [
    S('Hello and welcome. My name’s Heather McCallum and I’m one of the potters.', '句子精听全文精听'),
    S('Before we go into the workshop, I just want to say a bit about the craft of pottery.', '在我们进入工作室之前…'),
    S('Then we’ll have a look at the equipment.', '然后我们会看看设备。'),
    S('Like many people, I’m sure you know that pottery is old.', '…')
  ]
}
const q2 = { id: 'q2', title: '剑雅20Test 1-Section 2', rawEnglish: q2raw, sentences: [], exam: q2exam, updatedAt: '2026-10-07T11:00:00Z' }
// 以前按普通文章导入、没转成试题的 Section 1 题目页（表格挤成一句）
const q1raw = `剑雅20 Test 1-Section 1
Listen and answer questions 1-10
Questions 1–10 Complete the table below.
Write ONE WORD AND/OR A NUMBER for each answer.
Good for people who are especially keen on
1
1、fish2、roof3、Spanish4、vegetarian5、Audley6、hotel7、reviews8、local9、30|thirty10、average`
const q1 = { id: 'q1', title: '剑雅20 Test 1-Section 1', rawEnglish: q1raw, sentences: [S('Listen and answer questions 1-10', '听录音并回答第1至10题'), S('Questions 1–10 Complete the table below.', '1.0倍速查看原文')] }
const t1 = { id: 't1', title: '剑雅20 Test 1-Section 1', rawEnglish: 'WOMAN: ...', sentences: [S('WOMAN: I’ve been meaning to ask you.'), S('WOMAN: I need to book somewhere.'), S('MAN: The Junction?'), S('WOMAN: Where is it again?')] }
// 一篇阅读（文章 + 题目同页），已经是完整试题
const r1raw = `剑雅20 Test 1-Passage 1
Read the text below and answer Questions 1-13.
Tennis rackets
${'Take the US professional tennis players Mike and Bob Bryan for example, they adjusted rackets carefully. '.repeat(3)}
Questions 1-7
Do the following statements agree with the information given in Reading Passage 1?
TRUE if the statement agrees with the information
FALSE if the statement contradicts the information
NOT GIVEN if there is no information on this
1 People expected it.`
const r1exam = parseExamPaper(r1raw, '剑雅20 Test 1-Passage 1')!
ok(r1exam.type === 'reading' && r1exam.passage.length > 50, '阅读同页：认成阅读，正文在')
const r1 = { id: 'r1', title: '剑雅20 Test 1-Passage 1', rawEnglish: r1raw, sentences: [S('Take the US professional tennis players.')], exam: r1exam }
const other = { id: 'o', title: '小王子 第一章', sentences: [S('Once when I was six years old.')] }

const plan = planLibrary([t2, q2, q1, t1, r1, other] as any)
ok(plan.deleted.sort().join() === 'q1,q2', '两道题目页被并掉')
const m2 = plan.merged.find(m => m.id === 't2')!
ok(m2?.exam?.groups.length === 2 && m2.sentences.length === 4, 'Section 2：独白原文 + 题目合成一篇')
ok(m2.sentences[0].zh === '', 'Section 2：首句的网页按钮去掉')
const m1 = plan.merged.find(m => m.id === 't1')!
ok(m1?.exam?.answerKey?.[9] === '30 / thirty', 'Section 1：旧的普通文章题目页也能配上，答案在')
ok(plan.shelves.length === 1 && plan.shelves[0].book.title === '剑桥雅思真题' && plan.shelves[0].isNew && plan.shelves[0].book.examCollection, '新建合集《剑桥雅思真题》')
ok(plan.shelves[0].book.chapterIds!.join() === 't1,t2,r1', `书里顺序 Section 1 → Section 2 → Passage 1（${plan.shelves[0].book.chapterIds}）`)
ok(!plan.shelves[0].book.chapterIds!.includes('o'), '别的文章不收')

// 再理一遍：已经理好的不动
const after = [
  { ...m1, partOfBook: plan.shelves[0].book.id }, { ...m2, partOfBook: plan.shelves[0].book.id },
  { ...r1, partOfBook: plan.shelves[0].book.id }, plan.shelves[0].book, other
]
const again = planLibrary(after as any)
ok(!again.merged.length && !again.shelves.length, '再跑一次没有改动')

ok(seriesOf('剑雅20Test 1-Section 2') === '剑雅20' && seriesOf('Cambridge IELTS 18 Test 2') === '剑雅18', '系列名')
ok(partKindOf('剑雅20 Test 1 口语 Part 2') === 'speaking' && partKindOf('Test 1-Section 3') === 'listening', '部分类型')
ok(partOrder('Test 2-Section 1') > partOrder('Test 1 写作 Task 2'), 'Test 2 排在 Test 1 后面')
// 以前一册一本的《剑雅20》+ 新导入的剑雅19：都搬进合集，空了的《剑雅20》删掉；手动建的书不动
const old20 = { id: 'bk-20', title: '剑雅20', isBook: true, chapterIds: ['x1', 'x2'], sentences: [] }
const mine = { id: 'bk-me', title: '我的精听', isBook: true, chapterIds: ['x3'], sentences: [] }
const lib = [
  old20, mine,
  { id: 'x1', title: '剑雅20 Test 1-Section 1', partOfBook: 'bk-20', sentences: [] },
  { id: 'x2', title: '剑雅20 Test 2-Passage 1', partOfBook: 'bk-20', sentences: [] },
  { id: 'x3', title: '剑雅18 Test 1-Section 1', partOfBook: 'bk-me', sentences: [] },
  { id: 'x4', title: '剑雅19 Test 4-Section 3', sentences: [] },
  { id: 'x5', title: '剑雅19 Test 1-Section 1', sentences: [] }
]
const sh = planShelves(lib as any)
ok(sh.length === 1 && sh[0].book.chapterIds!.join() === 'x5,x4,x1,x2', `合集顺序：剑雅19 T1 → 剑雅19 T4 → 剑雅20 T1 → 剑雅20 T2（${sh[0]?.book.chapterIds}）`)
ok(sh[0].emptied.join() === 'bk-20', '空了的《剑雅20》要删')
ok(!sh[0].book.chapterIds!.includes('x3'), '手动放进《我的精听》的不动')
const done = lib.filter(x => x.id !== 'bk-20').map(x => sh[0].attach.includes(x.id) ? { ...x, partOfBook: sh[0].book.id } : x)
ok(!planShelves([...done, sh[0].book] as any).length, '合集理好后再跑没有改动')
if (fail) { console.log(`\n${fail} 项失败`); process.exit(1) } else console.log('\n全部通过')

/**
 * 雅思试题解析回归用例：各题型的「一词一行」断行问题。
 * 运行：npm run test:exam
 */
import { parseExamPaper } from '../shared/core/examPaper.ts'
import { splitEnglishSentences } from '../shared/core/textSplit.ts'

let fail = 0
function ok(cond: unknown, msg: string) {
  if (!cond) { fail++; console.log('✗', msg) } else console.log('✓', msg)
}

// ① 阅读：正文里加粗词单独成行 + 判断题 TRUE/if 分两行 + 说明被大写强调切断
const reading = `剑雅19Test 1-Passage 1
Read the text below and answer Questions 1-13.
Tennis rackets
Take the US professional tennis players Mike and Bob Bryan, for example: ‘We’re very particular with our
racket
specifications,’ they say. They explain how they have adjusted not only
racket
length, but even experimented with different kinds of paint (e.g. more crosses and mains).
The primary reason for these modifications is simple.
Questions 1-7
Do the following statements agree with the information given in Reading Passage 1?
In boxes 1-7 on your answer sheet, write
TRUE
if the statement agrees with the information
FALSE
if the statement contradicts the information
NOT GIVEN
if there is no information on this
1
People had expected Andy Murray to become the world’s
top tennis player for at least five years before 2016.
TRUE
FALSE
NOT GIVEN
2
The change that Andy Murray made to his rackets attracted a lot of attention.
Questions 8-13
Complete the notes below.
Choose
ONE WORD ONLY
from the passage for each answer.
Tennis rackets
· types of 8
used on strings
· players adjust the 9 before a match
Questions 14-16
Choose the correct letter, A, B, C or D.
14
What is the writer’s main point?
A
players are too
concerned with equipment
B
rackets are expensive
C
paint matters
D
none of the above
Questions 17-20
Look at the following statements and the list of people below.
Match each statement with the correct person, A, C or C.
List of People
A Mike Bryan
B Andy Murray
C Pete Sampras
17 prefers heavy rackets
18 uses natural gut`

const e = parseExamPaper(reading, 't')!
ok(e && e.type === 'reading', '识别为阅读')
const paras = e.passage.split('\n\n')
ok(paras.length === 2, `正文段数 2（实际 ${paras.length}）`)
ok(!paras.some(p => /^\S+$/.test(p)), '正文没有单词独占一段')
const sents = splitEnglishSentences(paras[0] + ' ' + paras[1])
ok(!sents.some(x => /^\(?e\.?$|^g\./.test(x)), 'e.g. 不被切成 e. / g.')
ok(!sents.some(x => x.split(' ').length <= 1), `没有一词句（${sents.map(s => s.slice(0, 18)).join(' | ')}）`)

const tf = e.groups[0]
ok(tf.kind === 'tfng', '判断题')
ok(tf.judge?.length === 3, `判断说明 3 条（实际 ${tf.judge?.length}）`)
ok(tf.instructions.some(l => /write$/i.test(l)) || tf.instructions.length <= 3, `判断题说明 ${tf.instructions.length} 行`)
ok(tf.items[0]?.text.includes('top tennis player'), '题干跨行接回')
ok(tf.items.length === 2, '判断题 2 道')

const fill = e.groups[1]
ok(fill.kind === 'fill', '填空题')
ok(fill.instructions.some(l => /Choose ONE WORD ONLY from the passage/.test(l)), `说明接回一行：${JSON.stringify(fill.instructions)}`)
ok(fill.notesTitle === 'Tennis rackets', `笔记标题：${fill.notesTitle}`)
ok(fill.notes?.length === 2, `笔记 2 行（实际 ${fill.notes?.length}）`)

const mc = e.groups[2]
ok(mc.kind === 'choice' && mc.items[0]?.options?.length === 4, `选择题 4 个选项（实际 ${mc.items[0]?.options?.length}）`)
ok(mc.items[0]?.options?.[0].text === 'players are too concerned with equipment', `选项跨行接回：${mc.items[0]?.options?.[0].text}`)
ok(mc.items[0]?.text === 'What is the writer’s main point?', '题干不混入选项文字')

const match = e.groups[3]
ok(match.choices?.length === 3, `匹配题选项表 3 项（实际 ${match.choices?.length}）`)
ok(match.items.length === 2, `匹配题 2 道（实际 ${match.items.length}）`)

// ② 听力：Part 标题 + 表格填空
const listening = `Listening Test 1
PART 1
Questions 1-4
Complete the form below.
Write NO MORE THAN
TWO WORDS
for each answer.
Booking form
Name: Sarah 1
Date: 2 of July
Transcript
Hello, I’d like to book a
room please. Sure, what’s your name?`
const l = parseExamPaper(listening, 'l')!
ok(l.type === 'listening', '识别为听力')
ok(l.groups[0].instructions.join(' ').includes('Write NO MORE THAN TWO WORDS for each answer.'), `听力说明接回：${JSON.stringify(l.groups[0].instructions)}`)
ok(l.groups[0].section === 'PART 1', 'Part 标题挂在题组上')
ok(!l.passage.split('\n\n').some(p => /^room/.test(p)), '听力原文断行接回')

// ③ 作文
const w = parseExamPaper(`WRITING TASK 2
You should spend about 40 minutes on this task.
Write about the following topic:
Some people think that
children should start school early.
Write at least 250 words.`, 'w')!
ok(w.type === 'writing' && (w.prompt?.length || 0) >= 3, '识别为作文')

// ⑤ 做题网站听力题目页：「PART 1 Questions 1–10」挤在一行、空位题号单独一行、钟点不是空位
for (const [name, page] of [['网页整页', `189****5788
21:44
暂停答题
退出练习
交卷
剑雅17Test 1-Section 1
Listen and answer questions 1-10
01:34 / 06:54
PART 1 Questions 1–10
Complete the notes below.
Write ONE WORD AND/OR A NUMBER for each answer.
收藏本题
题目纠错
Buckworth Conservation Group
Regular activities
Beach
• making sure the beach does not have 1  on it
• no 2 
Nature reserve
• maintaining paths
• nesting boxes for birds installed
• next task is taking action to attract 3  to the place
• identifying types of 4 
• building a new 5 
Forthcoming events
Saturday
• meet at Dunsmore Beach car park
• walk across the sands and reach the 6 
• take a picnic
• wear appropriate 7 
Woodwork session
• suitable for 8  to participate in
• making 9  out of wood
• 17th, from 10 a.m. to 3 p.m.
• cost of session (no camping):  £ 10 `], ['题号后续行', `剑雅17Test 1-Section 1
Listen and answer questions 1-10
PART 1 Questions 1–10
Complete the notes below.
Write ONE WORD AND/OR A NUMBER for each answer.

收藏本题

题目纠错

Buckworth Conservation Group

Regular activities
Beach
• making sure the beach does not have 1
  on it
• no 2
 

Nature reserve
• maintaining paths
• nesting boxes for birds installed
• next task is taking action to attract 3
  to the place
• identifying types of 4
 
• building a new 5
 

Forthcoming events
Saturday
• meet at Dunsmore Beach car park
• walk across the sands and reach the 6
 
• take a picnic
• wear appropriate 7
 

Woodwork session
• suitable for 8
  to participate in
• making 9
  out of wood
• 17th, from 10 a.m. to 3 p.m.
• cost of session (no camping):  £ 10`]] as const) {
  const lp = parseExamPaper(page, '剑雅17Test 1-Section 1')
  const g = lp?.groups[0]
  ok(lp?.type === 'listening' && lp.groups.length === 1 && g?.from === 1 && g?.to === 10, `${name}：认出 Questions 1–10`)
  const blanks = (g?.notes || []).flat().filter((x: any) => 'blank' in x).map((x: any) => x.blank)
  ok(JSON.stringify(blanks) === JSON.stringify([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]), `${name}：空位 1–10 各一次 ${JSON.stringify(blanks)}`)
  ok((g?.notes || []).some((l: any) => l.length === 1 && l[0].text === '17th, from 10 a.m. to 3 p.m.'), `${name}：钟点行原样保留`)
  ok(!(g?.notes || []).some((l: any) => l.map((x: any) => x.text || '').join('').includes('•')), `${name}：两个要点不粘成一行`)
}

// ④ 分句
const ss = splitEnglishSentences('They tried paint (e.g. More crosses) and it worked. Dr. Smith agreed at 9 a.m. Then left.')
ok(ss.length === 2, `缩写不断句：${JSON.stringify(ss)}`)
const q = splitEnglishSentences('‘We’re particular,’ they say. ‘They explain it.’ Done.')
ok(!q.some(x => /^['’‘]\s*$/.test(x) || /^[’]/.test(x)), `引号不甩到下一句：${JSON.stringify(q)}`)

console.log(fail ? `\n${fail} 项失败` : '\n全部通过')
process.exit(fail ? 1 : 0)

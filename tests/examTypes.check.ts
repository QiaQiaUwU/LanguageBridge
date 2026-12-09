/**
 * 雅思各题型：解析 + 按题型摆结构（examTypes.normalizeGroup）之后的样子。
 * 每种题都用真题的写法，包括几种常见的歪法（题号粘题干、选项挤成一张表、选两个被拆成单选、选项表混在说明里）。
 *   node --experimental-strip-types --no-warnings tests/examTypes.check.ts
 */
import { parseExamPaper } from '../shared/core/examPaper.ts'
import { normalizeGroup, classify } from '../shared/core/examTypes.ts'

let bad = 0
const ok = (name: string, cond: boolean, got?: unknown) => { if (cond) console.log('✓', name); else { bad++; console.log('✗', name, JSON.stringify(got)) } }
const head = 'READING PASSAGE 1\nYou should spend about 20 minutes on Questions 1–13, which are based on Reading Passage 1 below.\nThe history of glass\nFrom our earliest origins, man has been making use of glass. Historians have discovered that a type of natural glass was used by early humans.\n'
const parse = (q: string) => parseExamPaper(head + q, 'Passage 1')!.groups

// 判断 TFNG
{
  const g = parse(`Questions 1–3
Do the following statements agree with the information given in Reading Passage 1?
In boxes 1–3 on your answer sheet, write
TRUE if the statement agrees with the information
FALSE if the statement contradicts the information
NOT GIVEN if there is no information on this
1 The Romans invented glass.
2 Glass was first made in Egypt.
3 Early glass was expensive.`)[0]
  ok('TFNG：3 题、判断三项', g.sub === 'tfng' && g.items.length === 3 && g.judge?.length === 3, g)
}
// YNNG
{
  const g = parse(`Questions 1–2
Do the following statements agree with the claims of the writer?
YES if the statement agrees with the claims of the writer
NO if the statement contradicts the claims of the writer
NOT GIVEN if it is impossible to say what the writer thinks about this
1 Glass is underrated.
2 Glass will be replaced.`)[0]
  ok('YNNG', g.sub === 'ynng' && g.items.length === 2, g)
}
// 单选，题号粘题干
{
  const g = parse(`Questions 27–28
Choose the correct letter, A, B, C or D.
27What point does the writer make about misinformation?
A It is recent.
B It is easy to identify.
C It changes.
D There are many reasons.
28What does the writer say about technology?
A It may help.
B It could alter things.
C It changed organisations.
D It made checking easier.`)[0]
  ok('单选：题号粘题干也拆成两题各 4 项', g.sub === 'mcq' && g.items.length === 2 && g.items.every(i => i.options?.length === 4), g.items)
}
// 单选旧数据：题干在说明、选项一张表
{
  const g = normalizeGroup({ title: 'Questions 27–30', from: 27, to: 30, kind: 'choice', instructions: ['Choose the correct letter, A, B, C or D.', '27What a?', '28What b?', '29What c?', '30What d?'], items: [], choices: 'ABCDABCDABCDABCD'.split('').map((k, i) => ({ key: k, text: 'o' + i })) })
  ok('单选旧数据：拆回 4 题', g.items.length === 4 && g.items.every(i => i.options?.length === 4) && !g.choices, g)
}
// 多选：选两个
{
  const g = parse(`Questions 14–15
Choose TWO letters, A–E.
Write the correct letters in boxes 14 and 15 on your answer sheet.
Which TWO advantages of glass are mentioned?
A It is cheap.
B It is strong.
C It is clear.
D It is light.
E It is recyclable.`)[0]
  ok('多选：共用选项表、不逐题', g.sub === 'mcq-multi' && g.items.length === 0 && g.choices?.length === 5, g)
}
// 多选被 AI 拆成一道单选
{
  const g = normalizeGroup({ title: 'Questions 14–15', from: 14, to: 15, kind: 'choice', instructions: ['Choose TWO letters, A–E.'], items: [{ no: 14, text: 'Which TWO advantages?', options: 'ABCDE'.split('').map(k => ({ key: k, text: k })) }] })
  ok('多选被拆成单选：并回共用表', g.items.length === 0 && g.choices?.length === 5 && g.instructions.includes('Which TWO advantages?'), g)
}
// 段落标题配对
{
  const g = parse(`Questions 1–3
Reading Passage 1 has five paragraphs, A–E.
Choose the correct heading for each paragraph from the list of headings below.
List of Headings
i The origins of glass
ii Glass in architecture
iii A modern breakthrough
iv Problems with recycling
1 Paragraph A
2 Paragraph B
3 Paragraph C`)[0]
  ok('段落标题：i–iv 选项表 + 3 题', g.sub === 'headings' && g.choices?.length === 4 && g.choices[0].key === 'i' && g.items.length === 3, g)
}
// 段落信息配对：没有选项表
{
  const g = parse(`Questions 4–6
Reading Passage 1 has six paragraphs, A–F.
Which paragraph contains the following information?
Write the correct letter, A–F, in boxes 4–6 on your answer sheet.
4 a reference to an accidental discovery
5 an example of glass in nature
6 a description of a modern process`)[0]
  ok('段落信息：A–F 下拉、3 题', g.sub === 'match-info' && g.letters?.join('') === 'ABCDEF' && g.items.length === 3, g)
}
// 特征配对
{
  const g = parse(`Questions 7–9
Look at the following statements and the list of researchers below.
Match each statement with the correct researcher, A–C.
7 Glass can be made stronger.
8 Ancient glass was coloured.
9 Glass flows over time.
List of Researchers
A John Smith
B Mary Jones
C Li Wei`)[0]
  ok('特征配对：3 题 + A–C 表', g.sub === 'match' && g.items.length === 3 && g.choices?.length === 3, g)
}
// 句子结尾
{
  const g = parse(`Questions 10–11
Complete each sentence with the correct ending, A–D, below.
10 The first glass objects
11 Modern float glass
A were made by accident.
B is produced in sheets.
C was invented in Venice.
D are very fragile.`)[0]
  ok('句子结尾：2 题 + A–D 结尾', g.sub === 'endings' && g.items.length === 2 && g.choices?.length === 4 && !g.items.some(i => i.options), g)
}
// 带词框的摘要
{
  const g = parse(`Questions 12–13
Complete the summary using the list of words, A–F, below.
Glass was first made in 12 and later spread to 13 .
A Egypt
B Syria
C Rome
D Venice
E England
F China`)[0]
  ok('摘要选词：空位 + A–F 词框', g.sub === 'summary-box' && g.kind === 'fill' && !!g.notes?.length && g.choices?.length === 6, g)
}
// 笔记填空
{
  const g = parse(`Questions 1–3
Complete the notes below.
Choose ONE WORD ONLY from the passage for each answer.
Glass making
• uses sand and 1
• heated in a 2
• cooled slowly to avoid 3`)[0]
  ok('笔记填空：3 个空位', g.sub === 'fill' && (g.notes || []).flat().filter(s => 'blank' in s).length === 3, g)
}
// 简答
{
  const g = parse(`Questions 4–5
Answer the questions below.
Choose NO MORE THAN TWO WORDS from the passage for each answer.
4 What material is mixed with sand?
5 Where was float glass invented?`)[0]
  ok('简答：2 题输入框', g.sub === 'short' && g.items.length === 2 && !g.choices && !g.letters, g)
}
// 题型认法本身
ok('classify：Label the map + 字母 → label', classify({ title: 'Questions 11–14', from: 11, to: 14, kind: 'other', instructions: ['Label the map below.', 'Write the correct letter, A–H, next to Questions 11–14.'], items: [] }) === 'label')

console.log(bad ? `\n${bad} 条没通过` : '\n全部通过')
if (bad) process.exit(1)

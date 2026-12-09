/** 四六级整套拆章。运行 npm run test:cet */
import { splitCetPaper, looksLikeCet, cetKey, parseCetTranscript, attachCetTranscript, looksLikeCetTranscript, organizeCetLibrary, cetGroup } from '../shared/core/cetPaper.ts'
let fail = 0
const ok = (c: unknown, m: string) => { if (!c) { fail++; console.log('✗', m) } else console.log('✓', m) }
const raw = `           2026 年6 月大学英语六级考试真题（第1 套）

   Part I                                    Writing                                  (30 minutes)
   Directions: For this part, you are allowed 30 minutes to write an essay. You should write at least 150 words.

   Part II                               Listening Comprehension                        (30 minutes)
   Section A
   Directions: In this section, you will hear two long conversations.
   Questions 1 to 2 are based on the conversation you have just heard.
   1. A. How to run one’s business successfully.
      B. How to make progress in one’s career.
      C. Why few people can fully display their capabilities.
     D. Why young people seldom get the expected promotion.
   2. A. Put in quality time.                                 C. Make greater efforts.
      B. Connect with managers.                           D. Demonstrate final results.

1                                                                                                                 https://zhenti.burningvocabulary.cn
\f
   Part III                          Reading Comprehension                         (40 minutes)
   Section A
   Directions: In this section, there is a passage with ten blanks.

     Two proposals are before the state legislature, and every $100 in rent
   increase is   26    to a 9% rise in homelessness. There is a hardship  27    .

                     A. anywhere              C. devastating
                      B. asserts              D. enacted
   Section C
   Directions: There are 2 passages in this section.
   Questions 46 to 47 are based on the following passage.
     Social media is everywhere. Parents worry about it.
   46. What does the author believe regarding social media?
      A. To stop children using it is unrealistic.
      B. It helps adults.
      C. It poses problems.
      D. A world without it is hard to imagine.
   47. What is the author’s view?
      A. Its implications are obvious.        C. Its importance should not be undervalued.
      B. Its key message calls for attention.         D. Its uncertainty should not go unnoticed.

   Part IV                                   Translation                                 (30 minutes)
   Directions: For this part, you are allowed 30 minutes to translate a passage from Chinese into English.

   科技进步使中国的医疗事业得到快速发展。近年来，远程医疗使优质医
 疗资源惠及更多患者。
`
ok(looksLikeCet(raw), '认得出四六级')
const r = splitCetPaper(raw)!
ok(r.title === '2026年6月大学英语六级考试真题（第1套）', '卷名去掉 PDF 夹的空格')
ok(JSON.stringify(r.parts.map(p => p.name)) === '["写作","听力 Section A","选词填空","仔细阅读 Passage One","翻译"]', '一部分一章')
const L = r.parts[1].exam.groups[0]
ok(L.sub === 'mcq' && L.items.length === 2 && L.items[1].options!.map(o => o.key).join('') === 'ABCD', '听力两列并排的选项拆开排好')
ok(L.items[1].options![2].text === 'Make greater efforts.', '右列的选项文字不带左列')
const C = r.parts[2].exam
ok(C.passage.includes('is [26] to a 9% rise') && C.passage.includes('hardship [27].'), '选词填空的空换成 [n]，$100、9% 不动')
ok(C.groups[0].choices!.map(c => c.key).join('') === 'ABCD' && C.groups[0].items.length === 2, '词库按字母排好，每个空一题')
const P = r.parts[3].exam.groups[0]
ok(P.items[0].text.startsWith('What does the author') && P.items[1].options!.length === 4, '仔细阅读题干和选项')
ok(r.parts[4].exam.prompt!.some(x => x.startsWith('科技进步') && x.endsWith('更多患者。')), '翻译原文接成一段')
ok(!JSON.stringify(r).includes('burningvocabulary'), '页脚网址去掉')
ok(cetKey('2026 年6 月大学英语六级考试真题（第1 套）') === cetKey('2026年6月英语六级真题(第1套) 听力原文') && cetKey('2026年6月英语六级真题(第1套)') === '2026-6-六-1', '试卷和听力原文认成同一套')
ok(cetKey('2026年6月英语六级真题(第2套)') !== cetKey('2026年6月英语六级真题(第1套)'), '不同套不混')
const script = `2026年6月英语六级真题(第1套) 听力原文

CONVERSATION 1

M: Welcome to Business Matters.

W: One mistake people make is to limit communication.

Q1. What are the speakers mainly talking about?
Q2. What does the woman say is one mistake people make?

PASSAGE 1

Makeup can change perceptions.

Q9. What can makeup do?

RECORDING 1

The federal government has issued advice.

Q16. What does the speaker say?
`
ok(looksLikeCetTranscript(script), '认得出听力原文')
const t = parseCetTranscript(script)!
ok(Object.keys(t.sections).join('') === 'ABC' && t.questions[9] === 'What can makeup do?', '对话、短文、讲座分到 Section A / B / C，念出来的题目按题号收好')
const A = attachCetTranscript(r.parts[1].exam, 'A', t)!
ok(A.passage.startsWith('Section A\n\nDirections: In this section') && A.passage.includes('Conversation One') && A.passage.includes('Question 2. What does the woman'), '原文进正文，补上念出来的考试说明、段落标题、「Question 2.」')
ok(A.passage.indexOf('Questions 1 to 2 are based on') < A.passage.indexOf('Question 1. What') && A.passage.indexOf('Questions 1 to 2 are based on') > A.passage.indexOf('One mistake'), '「Questions 1 to 2 are based on…」念在第 1 题之前')
ok(A.groups[0].items[0].text === 'What are the speakers mainly talking about?' && A.groups[0].items[0].options!.length === 4, '没题干的题填上念出来的题目，选项不动')
// 一套一本的旧书 + 单独一篇的听力原文 → 收进「英语六级」一本书
const oldBook = { id: 'b1', title: r.title, isBook: true, chapterIds: r.parts.map((_, i) => 'c' + i), chapterNotes: ['', '<p>n</p>'], sentences: [] as any[] }
const oldCh = r.parts.map((p, i) => ({ id: 'c' + i, title: `${r.title} ${p.name}`, sentences: [] as any[], exam: { ...p.exam, title: `${r.title} ${p.name}` }, examAnswers: i === 1 ? { 1: 'A' } : {}, partOfBook: 'b1' }))
const lone = { id: 's1', title: '听力原文_2026年6月英语六级真题(第1套)', rawEnglish: script, sentences: [] as any[] }
const plan = organizeCetLibrary([oldBook, ...oldCh, lone] as any[])
const coll = plan.save.find((a: any) => a.isBook) as any
ok(coll?.title === '英语六级' && coll.cetCollection === '六' && coll.chapterIds.length === 5, '收进「英语六级」，章 id 不变')
ok(plan.remove.includes('b1') && plan.remove.includes('s1'), '一套一本的旧书、并进去的听力原文删掉')
const saved = new Map(plan.save.map((a: any) => [a.id, a]))
ok((saved.get('c1') as any).title === '2026年6月六级 第1套 听力 Section A' && cetGroup((saved.get('c1') as any).title)!.label === 'A', '章名改成「2026年6月六级 第1套 听力 Section A」')
ok((saved.get('c1') as any).exam.groups[0].items[0].text === 'What are the speakers mainly talking about?' && (saved.get('c1') as any).sentences.length > 0, '听力原文并进 Section A')
ok((saved.get('c0') as any).exam.title === 'Part I Writing' && (saved.get('c0') as any).exam.cet === '六', '写作的题目标题摆正')
ok(coll.chapterNotes[1] === '<p>n</p>', '分章笔记跟着章走')
const after = [coll, ...[...saved.values()].filter((a: any) => !a.isBook)]
const again = organizeCetLibrary(after as any[])
ok(!again.save.length && !again.remove.length, '再跑一次什么都不动')
// 旧数据：原文是「CONVERSATION 1 … Q1. …」、句子带时间和译文、挂着音频 → 补全原文、译文对回去、要重新对轴
const oldScript = 'CONVERSATION 1\n\nM: Welcome to Business Matters.\n\nQ1. What are the speakers mainly talking about?'
const oldA = { id: 'oa', title: '2026年6月六级 第1套 听力 Section A', audioUrl: '/api/media/file/a.mp3', partOfBook: 'cb',
  sentences: [{ en: 'CONVERSATION 1', zh: '', noAlign: true }, { en: 'M: Welcome to Business Matters.', zh: '欢迎', audioStart: 1 }, { en: 'Q1. What are the speakers mainly talking about?', zh: '在谈什么', audioStart: 9 }],
  exam: { ...r.parts[1].exam, passage: oldScript } }
const cb = { id: 'cb', title: '英语六级', isBook: true, cetCollection: '六', chapterIds: ['oa'], sentences: [] }
const mig = organizeCetLibrary([cb, oldA] as any[])
const na = mig.save.find((x: any) => x.id === 'oa') as any
ok(na && na.exam.scriptV === 2 && na.exam.passage.startsWith('Section A\n\nDirections:') && mig.realign.includes('oa'), '旧听力原文补上考试说明，挂着音频的排进重新对轴')
ok(na.sentences.find((x: any) => x.en.startsWith('Question 1.'))?.zh === '在谈什么' && na.sentences.every((x: any) => x.audioStart == null && !x.noAlign), '译文对回去、旧时间作废、每句都参与对轴')
ok(!organizeCetLibrary([cb, na] as any[]).save.length, '补过一次不再补')
if (fail) { console.log(`\n${fail} 项失败`); process.exit(1) }
console.log('\n全部通过')

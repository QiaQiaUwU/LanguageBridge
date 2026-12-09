/** AI 解析：提示词、回复解析、并进试题、出处定位。运行 npm run test:explain */
import { explainSentences, explainTargets, explainChunks, explainPrompt, parseExplain, applyExplain, evidenceMap, questionMark, hasStandardKey } from '../shared/core/examExplain.ts'
import type { ExamPaper } from '../shared/core/examPaper.ts'
let fail = 0
const ok = (c: unknown, m: string) => { if (!c) { fail++; console.log('✗', m) } else console.log('✓', m) }

const sentences = [
  { en: 'Summer Camp Work', head: true },
  { en: 'Your ad said there were different sorts of positions, general and specialists.' },
  { en: "For the general counselors, they're asking for people who have experience of working with children, but it has to be as a leader of some sort." },
  { en: 'Would tennis be okay for that?' },
  { en: 'The job lasts eight weeks, and you can travel afterwards.' },
  { en: 'Which camps do you place people in?' }
]
const exam: ExamPaper = {
  type: 'listening', title: 'Summer Camp Work', intro: '', passageTitle: '', passage: '',
  groups: [
    { title: 'Questions 1–3', from: 1, to: 3, kind: 'fill', instructions: ['Write ONE WORD AND/OR A NUMBER for each answer.'], items: [],
      notes: [[{ text: 'experience as a ' }, { blank: 1 }], [{ text: 'Sports, e.g. ' }, { blank: 2 }], [{ text: 'lasts ' }, { blank: 3 }, { text: ' weeks' }]] },
    { title: 'Questions 4–5', from: 4, to: 5, kind: 'choice', instructions: ['Choose TWO letters, A–E.'], items: [],
      choices: [{ key: 'A', text: 'one' }, { key: 'B', text: 'two' }, { key: 'C', text: 'three' }, { key: 'D', text: 'four' }, { key: 'E', text: 'five' }] }
  ],
  answerKey: { 1: 'leader' }
}

const sents = explainSentences(sentences)
ok(sents.length === 5 && sents[0].idx === 1, '小标题不送给模型，编号保留正文下标')
ok(JSON.stringify(explainTargets(exam, true)) === '[1,2,3,4,5]', '没解析、没出处的都要做')
ok(JSON.stringify(explainChunks(exam, [1, 2, 3, 4, 5], 4).map(c => c.nos)) === '[[1,2,3],[4,5]]', '按题组凑批，题组不拆开')
const prompt = explainPrompt(exam, explainChunks(exam, [1, 2, 3])[0], sents)
ok(/1: leader/.test(prompt) && /需要你作答的题号】2, 3/.test(prompt), '标准答案照给，只让它答没答案的')
ok(prompt.includes('[2] For the general counselors'), '原文按下标编号')

const reply = '好的\n```json\n[{"no":1,"answer":"teacher","evidence":[2],"explain":"leader of some sort = leader"},{"no":3,"answer":"eight","evidence":["4"],"explain":"lasts eight weeks"},{"no":9,"answer":"x","evidence":[1],"explain":"多出来的"},{"no":3,"answer":"dup"}]\n```'
const items = parseExplain(reply)
ok(items.length === 3 && items[1].evidence[0] === 4, '剥掉代码块、字符串编号转成数字、重复题号丢掉')
ok(parseExplain('{"items":[{"no":2,"answer":"coaching","evidence":3}]}')[0]?.evidence[0] === 3, '包成对象、单个编号也认')

const r = applyExplain(exam, items, sentences, new Set([1, 2, 3]))
ok(r.exam.answerKey![1] === 'leader', '标准答案不被 AI 改掉')
ok(r.exam.answerKey![3] === 'eight' && r.exam.aiKey!.includes(3) && !r.exam.aiKey!.includes(1), 'AI 写的答案记进 aiKey')
ok(!r.exam.answerKey![9], '不在这一批的题号不收')
ok(r.exam.evidence![1][0].startsWith('For the general'), '出处存句子原文')
ok(hasStandardKey(r.exam, 1) && !hasStandardKey(r.exam, 3), '分得清书后答案和 AI 答案')

const m = evidenceMap(r.exam, sentences)
ok(JSON.stringify(m.byQ.get(1)) === '[2]' && JSON.stringify(m.bySent.get(4)) === '[3]', '出处对回正文下标')
// 正文重新分句：第 2 句被拆成两半，出处仍然找得到
const resplit = [
  sentences[0], sentences[1],
  { en: "For the general counselors, they're asking for people who have experience of working with children," },
  { en: 'but it has to be as a leader of some sort.' },
  sentences[3], sentences[4]
]
ok(JSON.stringify(evidenceMap(r.exam, resplit).byQ.get(3)) === '[5]', '重新分句后精确匹配')
ok(evidenceMap(r.exam, resplit).byQ.get(1)?.[0] === 2, '句子被拆开时找词最像的那半句')

ok(questionMark(r.exam, { 1: 'Leader', 3: '8' }, 1) === 'right', '大小写不算错')
ok(questionMark(r.exam, { 3: '8' }, 3) === 'wrong', '答错')
ok(questionMark(r.exam, {}, 3) === '', '没作答不标')
const multi = { ...r.exam, answerKey: { ...r.exam.answerKey, 4: 'B', 5: 'D' } }
ok(questionMark(multi, { 4: 'B,C' }, 4) === 'right' && questionMark(multi, { 4: 'B,C' }, 5) === 'wrong', '多选按每个题号的字母算')

if (fail) { console.log(`\n${fail} 项失败`); process.exit(1) }
console.log('\n全部通过')

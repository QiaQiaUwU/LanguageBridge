/** 同一页题目贴了几次、题目页被当成正文：配对、去重。运行 npm run test:exam */
import { readFileSync } from 'node:fs'
import { planLibrary } from '../shared/core/examLibrary.ts'
import { parseExamPaper, missingBlanks } from '../shared/core/examPaper.ts'
import { supplementKind } from '../shared/core/examBook.ts'
import { looksLikeDialogue } from '../shared/core/sitePaste.ts'
let fail = 0
const ok = (c: unknown, m: string) => { if (!c) { fail++; console.log('✗', m) } else console.log('✓', m) }
const raw = readFileSync(new URL('./fixtures/koolearn-c19t1s1.txt', import.meta.url), 'utf8')
const e = parseExamPaper(raw, '剑雅19Test 1-Section 1')!
ok(!e.passage.trim() && e.groups[0].notes!.length >= 17 && !missingBlanks(e).length, '笔记填空「Area: …」不再被当成对话，1–10 空位齐')
ok(!looksLikeDialogue(raw) && supplementKind(raw) === 'questions', '整页认成题目，不是原文')
ok(looksLikeDialogue('Sally: Good morning.\nJohn: Hi there.\nSally: What can I do?\nJohn: I need a visit.'), '真对话照样认')
// 旧数据：题目页被存成「16 句 + 10 题」，贴了两次；另有一篇只有原文
const broken = { v: 6, title: 'x', intro: '', passageTitle: '', passage: 'Area:1 hectares', groups: [{ ...e.groups[0], notes: e.groups[0].notes!.slice(0, 2) }] }
const q = (id: string, at: string) => ({ id, title: '剑雅19Test 1-Section 1', rawEnglish: raw, sentences: Array.from({ length: 16 }, (_, i) => ({ en: `line ${i}`, zh: '' })), exam: broken, updatedAt: at })
const t = { id: 't', title: '剑雅19 Test 1-Section 1', rawEnglish: 'Sally: Good morning.\nJohn: Hello.', sentences: [{ en: 'Sally: Good morning.', zh: '' }, { en: 'John: Hello.', zh: '' }, { en: 'Sally: OK.', zh: '' }], updatedAt: '2026-11-20' }
const p1 = planLibrary([q('q1', '2026-11-21T01'), q('q2', '2026-11-21T02'), t] as any)
ok(p1.merged.some(m => m.id === 't') && p1.deleted.includes('q2') && p1.deleted.includes('q1'), `题目并进原文，重复的那篇删掉（删 ${p1.deleted.join('、')}）`)
// 已经合过（题目坏的）+ 又贴了一篇
const full = { ...t, id: 'full', exam: { ...broken, src: 'book' }, examAnswers: { 8: 'x' } }
const p2 = planLibrary([full, q('q3', '2026-11-21T03')] as any)
const fixed = p2.merged.find(m => m.id === 'full')
ok(p2.deleted.includes('q3') && fixed && !missingBlanks(fixed.exam!).length && fixed.examAnswers?.[8] === 'x', '已经合好的那篇题目坏了：换上新贴的题目，作答留着，多的那篇删掉')
console.log(fail ? `\n${fail} 项失败` : '\n全部通过')
process.exit(fail ? 1 : 0)

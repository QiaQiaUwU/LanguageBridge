/** 运行：node --experimental-strip-types --no-warnings tests/bookPackage.check.ts */
import { buildPackage, unpackPackage } from '../shared/core/bookPackage.ts'
let fail = 0
const ok = (c: unknown, m: string) => { if (!c) { fail++; console.log('✗', m) } else console.log('✓', m) }
const book = { id: 'bk-1', title: '剑雅20', isBook: true, chapterIds: ['a1', 'a2'], chapterNotes: ['<p>笔记</p>', ''] }
const a1 = { id: 'a1', title: '剑雅20 Test 1-Section 1', audioUrl: '/api/media/file/audio-x.mp3', sentences: [{ en: 'Hi.', zh: '嗨。', start: 1.2, end: 2.3 }], marks: [{ text: 'Hi' }], exam: { groups: [], answerKey: { 1: 'fish' }, explain: { 1: '原文第三句' } }, examAnswers: { 1: 'fish' } }
const a2 = { id: 'a2', title: '剑雅20 Test 1-Section 2', sentences: [] }
const audio = new Blob([new Uint8Array([1, 2, 3, 4, 5])], { type: 'audio/mpeg' })
const r = await buildPackage({ book, articles: [a1, a2], audioOf: async a => a.audioUrl ? audio : null })
ok(r.audioCount === 1 && !r.missingAudio.length, '音频打进包')
const back = unpackPackage(r.zip)
ok(back.book.chapterNotes[0] === '<p>笔记</p>', '书的笔记')
ok(back.articles.length === 2 && back.articles[0].record.sentences[0].start === 1.2, '对轴时间')
ok(back.articles[0].record.exam.explain[1] === '原文第三句' && back.articles[0].record.examAnswers[1] === 'fish', '答案、解析、作答')
ok(back.articles[0].audio?.size === 5 && back.articles[0].audioName === '01.mp3', '音频原样取回')
ok(!back.articles[0].record.audioUrl, '本机地址不带走')
if (fail) { console.log(`\n${fail} 项失败`); process.exit(1) } else console.log('\n全部通过')

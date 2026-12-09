/**
 * 同一份文档改过再导入：并进原来那本，学过的不动、只加新的。运行：npm run test:merge
 */
import { buildOutlineBook } from '../shared/core/outlineBook.ts'
import { mergeSentences, planChapters, hintsFrom, findMergeTarget, outlineOf, chapterKey } from '../shared/core/outlineMerge.ts'
import { remapArticle } from '../shared/core/sentenceRemap.ts'
import type { Article } from '../shared/types/Article.ts'

let fail = 0
function ok(cond: unknown, msg: string) {
  if (!cond) { fail++; console.log('✗', msg) } else console.log('✓', msg)
}

const L = (level: number, text: string) => ({ level, text })
const v1 = [
  L(1, '雅思口语'),
  L(2, 'Part1'), L(3, '必考题'),
  L(4, '1，你住的地方'),
  L(5, '1. Do you like the area that you live in?'),
  L(0, 'Definitely yes. I like the area I live in because it\'s quiet and convenient.'),
  L(0, '核心语块：quiet and convenient（安静且方便）、street market（街市）'),
  L(5, '2. Where do you like to go in that area?'),
  L(0, 'I like to go to the park.'),
  L(4, '2，住宿/住宅'),
  L(5, '1. Do you live in a house or a flat?'),
  L(0, 'I live in a flat.')
]
// 改过的版本：第 1 题加了一句答案、第 2 题答案下加了中文、新加第 3 题、新加一章
const v2 = [
  L(1, '雅思口语'),
  L(2, 'Part1'), L(3, '必考题'),
  L(4, '1，你住的地方'),
  L(5, '1. Do you like the area that you live in?'),
  L(0, 'Definitely yes. I like the area I live in because it\'s quiet and convenient.'),
  L(0, 'There is a street market near my home.'),
  L(0, '核心语块：quiet and convenient（安静且方便）、street market（街市）'),
  L(5, '2. Where do you like to go in that area?'),
  L(0, 'I like to go to the park.'),
  L(0, '我喜欢去公园。'),
  L(5, '3. Is it a good place for children?'),
  L(0, 'Yes, there are many playgrounds.'),
  L(4, '2，住宿/住宅'),
  L(5, '1. Do you live in a house or a flat?'),
  L(0, 'I live in a flat.'),
  L(4, '3，家乡'),
  L(5, '1. Where is your hometown?'),
  L(0, 'My hometown is a small city.')
]

// 长度上限 250：旧版「1，你住的地方」整章；新版加了内容超过上限，按长度会拆成一题一章
const LIMIT = 250
const b1 = buildOutlineBook(v1, 'x', LIMIT)!
const old = b1.chapters.map((c, i) => ({ id: `art-${i}`, title: c.title, tocPath: c.path }))
const loose = buildOutlineBook(v2, 'x', LIMIT)!
const b2 = buildOutlineBook(v2, 'x', LIMIT, hintsFrom(old))!
ok(b1.chapters.length === 2, `旧版 ${b1.chapters.length} 章`)
ok(loose.chapters.length === 5, `新版按长度拆成 ${loose.chapters.length} 章（会和旧章对不上）`)
ok(b2.chapters.map(c => c.title).join('|') === '1，你住的地方|2，住宿/住宅|3，家乡', `照旧书拆：${b2.chapters.map(c => c.title).join('|')}`)

/* ① 一章里的句子 */
const c1 = b1.chapters[0].sentences
const m = mergeSentences(c1, b2.chapters[0].sentences)!
ok(m && m.added === 3, `第一章新加 3 行（一句答案 + 第 3 题标题 + 答案），实际 ${m?.added}`)
ok(m.filled === 1, '第 2 题的答案补上中文')
ok(m.sentences.length === c1.length + 3, '旧行一条不少')
const idx = (t: string) => m.sentences.findIndex(s => s.en.startsWith(t))
ok(idx('There is a street') === idx('I like the area') + 1, '新句子插在它在文档里的位置（第 1 题答案后面）')
ok(idx('3. Is it') > idx('I like to go') && m.sentences[idx('3. Is it')].head, '新题插在第 2 题后面，还是小标题')
ok(m.sentences[idx('I like to go')].zh === '我喜欢去公园。', '补中文')
c1.forEach((s, i) => { if (m.sentences[m.map[i][0].to].en !== s.en) ok(false, `旧第 ${i} 行没挪对`) })
ok(mergeSentences(c1, c1) === null, '没变化返回 null')

/* ② 划线、默写跟着挪 */
const qi = c1.findIndex(s => s.en.startsWith('2. Where'))
const ai = c1.findIndex(s => s.en === 'I like to go to the park.')
const art: Article = {
  id: 'a1', title: 't', rawEnglish: '', sentences: c1, source: 'file', notes: '', createdAt: '', updatedAt: '',
  marks: [{ id: 'm', text: 'park', sentIdx: ai, localStart: 18, localEnd: 22, start: 0, end: 0, color: 'yellow', createdAt: '' }],
  recallDrafts: { [ai]: 'I like go park' }
}
const moved = remapArticle(art, m.sentences, m.map)
const mk = moved.marks![0]
ok(moved.sentences[mk.sentIdx!].en.slice(mk.localStart, mk.localEnd) === 'park', '划线还在 park 上')
ok(Object.keys(moved.recallDrafts!).map(Number)[0] === idx('I like to go'), '默写草稿跟着挪')
const ol = outlineOf(m.sentences)
ok(ol.length === 3 && ol[2].sentenceIndex === idx('3. Is it'), '大纲加上第 3 题')
ok(qi >= 0, '旧大纲里有第 2 题')

/* ③ 章对章、章序 */
const plan = planChapters(old, b2.chapters)
ok(plan.match[0] === 'art-0' && plan.match[1] === 'art-1' && plan.match[2] === null, '前两章对上旧章，第三章是新的')
ok(JSON.stringify(plan.order) === JSON.stringify(['art-0', 'art-1', 2]), '新章排在最后')
const plan2 = planChapters(old, [{ title: '0，开头', path: b2.chapters[0].path }, ...b2.chapters])
ok(plan2.order[0] === 0 && plan2.order[1] === 'art-0', '文档开头新加的章排在最前')
const plan3 = planChapters([...old.slice(0, 1), { id: 'art-x', title: '自己加的', tocPath: [] }, ...old.slice(1)], b2.chapters)
ok(plan3.order.includes('art-x') && plan3.order.indexOf('art-x') === 1, '新文档里没有的旧章留在原处')

/* ⑤ 找原来那本 */
const now = ''
const mkArt = (id: string, c: (typeof b1.chapters)[number], book: string): Article =>
  ({ id, title: c.title, tocPath: c.path, sentences: c.sentences, rawEnglish: '', source: 'file', notes: '', partOfBook: book, createdAt: now, updatedAt: now })
const lib: Article[] = [
  ...b1.chapters.map((c, i) => mkArt(`art-${i}`, c, 'bk')),
  { id: 'bk', title: '雅思口语', isBook: true, chapterIds: ['art-0', 'art-1'], sentences: [], rawEnglish: '', source: 'file', notes: '', createdAt: now, updatedAt: now }
]
ok(findMergeTarget(lib, b2)?.target.id === 'bk', '书名一样：找到原来那本')
ok(findMergeTarget(lib.map(a => a.id === 'bk' ? { ...a, title: '我的口语' } : a), b2)?.target.id === 'bk', '改过书名：按章对上')
ok(findMergeTarget(lib, { title: '雅思写作', chapters: [{ ...b2.chapters[2] }] }) === null, '别的文档不认')
ok(chapterKey(['Part1', '必考题'], ' 1，你住的地方 ') === 'Part1 › 必考题 › 1，你住的地方', '章的键')

/* ⑥ 这次给一段英文配上了中文：导入时整段配成一句（断句和旧的不同），不插重复的，只补中文 */
{
  const o = [
    { en: '1. Q?', zh: '', head: 1 },
    { en: 'I like it.', zh: '', para: true },
    { en: 'It is quiet.', zh: '' },
    { en: 'The end.', zh: '' }
  ]
  const n = [
    { en: '1. Q?', zh: '', head: 1 },
    { en: 'I like it. It is quiet.', zh: '我喜欢它，它很安静。', recall: true, para: true },
    { en: 'The end.', zh: '结束。', recall: true }
  ]
  const r = mergeSentences(o, n)!
  ok(r.added === 0 && r.filled === 2, `没插重复的，补了 2 处中文（实际插 ${r.added}、补 ${r.filled}）`)
  ok(r.sentences.length === 5 && !r.sentences[3].en && r.sentences[3].zh.startsWith('我喜欢'), '两句英文后面放一行中文，打开时按句配回')
  ok(r.sentences[4].zh === '结束。' && r.sentences[4].recall, '一对一的直接补上')
  const again = mergeSentences(o, [n[0], { en: 'I like it. It is quiet.', zh: '' }, { en: 'The end.', zh: '' }])
  ok(again === null, '只是断句不同、没有新内容：不动')
}

if (fail) { console.log(`\n${fail} 项失败`); process.exit(1) }
console.log('\n全部通过')

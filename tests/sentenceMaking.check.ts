/**
 * 造句练习：按小标题收词伙、解析出题结果、批改结果对号。运行：npm run test:make
 * 真实素材用《雅思作文》（和导入同一条路径现拆一份；没有文件时跳过这一段）。
 */
import { existsSync, readFileSync } from 'node:fs'
import { readDocx } from '../shared/core/docxRead.ts'
import { buildOutlineBook } from '../shared/core/outlineBook.ts'
import { phraseSections, pickPhrases, sectionRange, parseMakeSet, judgeMake, parseReviews, buildMakePrompt, generateMakeSet, reviewMakeAnswers, buildReviewPrompt, locateUses, bankFor, mergeBank, pickRound, planRound, finalScore, nextLevel, levelInfo } from '../shared/core/sentenceMaking.ts'

let fail = 0
function ok(cond: unknown, msg: string) {
  if (!cond) { fail++; console.log('✗', msg) } else console.log('✓', msg)
}

/* ① 解析出题：每道是一句话，带要用的词伙 */
const phrases = [{ en: 'contribute to economic growth', zh: '促进经济增长', at: 'a:5' }, { en: 'obey laws', zh: '遵守法律', at: 'a:9' }]
const items = parseMakeSet({ items: [
  { zh: '这些专业人才可以促进经济增长。', en: 'These professionals can contribute to economic growth.', uses: ['contribute to economic growth'] },
  { zh: '公民应该遵守法律。', en: 'Citizens should obey laws.' },
  { zh: '坏的', en: '中文' },
  { zh: '', en: 'No Chinese.' }
] }, phrases)
ok(items.length === 2, '中文、英文不全的丢掉')
ok(items[0].uses[0] === 'contribute to economic growth', '带上 AI 给的词伙')
ok(items[1].uses[0] === 'obey laws', 'AI 没给 uses 时按词伙表在句子里找')
ok(parseMakeSet(null).length === 0 && parseMakeSet({ items: 'x' }).length === 0, '坏数据不报错')
ok(parseMakeSet([{ zh: '一。', en: 'One.' }]).length === 1, '直接是数组也认')
ok(items[0].at[0] === 'a:5' && items[1].at[0] === 'a:9', '每道题记下用到的词伙在哪')
ok(parseMakeSet({ items: [{ zh: '天气很好。', en: 'The weather is nice.', uses: ['nice weather'] }] }, phrases).length === 0, '没用上勾的词伙的句子不要')
ok(locateUses([], 'Every citizen obeyed laws.', [{ en: 'obey laws', zh: '' }]).length === 1, '时态变了也认得出用的是哪条词伙')

/* ② 判分：和参考句按词对齐 */
const j = judgeMake('They can gain knowledge.', 'they can gain knowlege')
ok(j.accuracy < 100 && j.ops.some(o => o.kind === 'typo'), '英文按词对齐（和听写同一套）')

/* ③ 批改 */
const rv = parseReviews([{ no: 2, ok: false, explain: '漏了 the', better: 'the whole society' }, { no: 1, ok: true, explain: '意思对' }], 3)
ok(rv[0]?.ok === true && rv[1]?.better === 'the whole society' && rv[2] === null, '批改按题号对号，没给的是 null')
ok(buildReviewPrompt([{ prompt: '中', answer: 'a', typed: 'b', uses: ['obey laws'] }]).includes('词伙：obey laws'), '批改时告诉 AI 这句该用哪个词伙')

/* ④ 假的 AI 走一遍 */
const json = (t: string) => { try { return JSON.parse(t.slice(t.search(/[\[{]/))) } catch { return null } }
const made = await generateMakeSet(phrases, [], 1, async p => {
  ok(p.includes('obey laws / 遵守法律') && p.includes('出 1 道题'), '出题提示词带词伙和题数')
  return '好的：{"items":[{"zh":"公民应该遵守法律。","en":"Citizens should obey laws.","uses":["obey laws"]}]}'
}, json)
ok(made.length === 1, '出题：AI 回复前面带废话也能解析')
let calls = 0
const list = Array.from({ length: 15 }, (_, i) => ({ prompt: '提示' + i, answer: 'a', typed: 'b', uses: [] }))
const rev = await reviewMakeAnswers(list, async p => {
  calls++
  const n = (p.match(/^\d+\. 中文/gm) || []).length
  return JSON.stringify(Array.from({ length: n }, (_, k) => ({ no: k + 1, ok: false, explain: 'e' + k })))
}, json)
ok(calls === 2 && rev.length === 15 && rev[14]?.explain === 'e2', '批改 12 题一批，结果按顺序接回去')

/* ⑤ 题库 */
const A: any = { id: 'a', sentences: Array.from({ length: 20 }, () => ({ en: 'x', zh: 'x' })), chapters: [{ title: 's1', sentenceIndex: 0, level: 1 }, { title: 's2', sentenceIndex: 8, level: 1 }] }
A.makeBank = [
  { zh: '一', en: 'One.', uses: [], at: ['a:5'] },
  { zh: '二', en: 'Two.', uses: [], at: ['a:9'], done: 1, ok: true },
  { zh: '三', en: 'Three.', uses: [], at: ['a:10'], done: 1, ok: false }
]
ok(bankFor([A], ['a:0']).map(x => x.en).join() === 'One.', '题库按勾的小标题取题（s1 只有第 5 句的词伙）')
ok(bankFor([A], ['a:-1']).length === 3, '勾整章就是这一章的全部题')
ok(mergeBank(A.makeBank, [{ zh: '一', en: 'one.', uses: [], at: [] }, { zh: '四', en: 'Four.', uses: [], at: [] }]).length === 4, '并进题库：同一句不重复')
ok(pickRound(A.makeBank, 3).map(x => x.en).join() === 'Three.,One.,Two.', '一轮里上次错的先来，再是没做过的')
ok(pickRound(A.makeBank, 2).length === 2, '一轮的题数按设置截')

/* ⑤b 组一轮：错题 + 新题，新题先练没覆盖到的词伙 */
const ph = Array.from({ length: 10 }, (_, i) => ({ en: 'p' + i, zh: '', at: 'a:' + i }))
const wrongs = Array.from({ length: 7 }, (_, i) => ({ zh: '', en: 'w' + i, uses: [], at: ['a:' + (i % 3)], done: 1, ok: false }))
const okOld = { zh: '', en: 'ok', uses: [], at: ['a:3'], done: 2, ok: true }
const plan = planRound([...wrongs, okOld], ph, 8)
ok(plan.reuse.length === 4 && plan.reuse.every(x => x.ok === false) && plan.need === 4, '8 题：错题最多 4 道（新题至少四成），剩下 4 道出新题')
ok(!plan.target.slice(0, 6).some(p => ['a:0', 'a:1', 'a:2', 'a:3'].includes(p.at!)), '新题先练题库里还没出过题的词伙')
const plan2 = planRound([{ zh: '', en: 'x', uses: [], at: ['a:1'] }], ph, 8)
ok(plan2.reuse.length === 1 && plan2.need === 7, '出过还没做的题先用上，少调一次 AI')
ok(planRound([], ph, 6).need === 6, '题库是空的就全部新出')

/* ⑤c 分数以批改为准 */
ok(finalScore({ accuracy: 84, review: { ok: true, explain: 'should 和 must 语气不同，都可以' } }) === 100, '批改说可以的算满分（不按逐词比的 84）')
ok(finalScore({ accuracy: 64, review: { ok: false, explain: 'x', score: 85 } }) === 85, '没写对的按批改给的分')
ok(finalScore({ accuracy: 70 }) === 70, '没批改的按逐词比的分')
ok(parseReviews([{ no: 1, ok: false, score: 130, explain: 'x' }], 1)[0]?.score === 100, '批改分数夹在 0~100')
ok(buildReviewPrompt([{ prompt: '中', answer: 'a', typed: 'b', uses: [] }]).includes('只有拼写错误每处扣 5'), '批改提示词里写了扣分规则')

/* ⑤d 难度 */
ok(nextLevel(1, 89) === 2 && nextLevel(2, 70) === 2 && nextLevel(3, 60) === 2, '85 以上升一级，65 以下降一级，中间不变')
ok(nextLevel(3, 80, 0.55) === 2, '平均分不算太低，但一半以上没写对：降一级')
ok(nextLevel(1, 89, 4 / 20) === 2, '用户 11-09 那轮：89 分，低于 80 的 4 道（拼错的不算）→ 升到 2 级')
ok(nextLevel(2, 78, 11 / 20) === 1, '一半以上是实质性的错 → 退回上一级')
ok(nextLevel(2, 90, 0.2) === 3 && nextLevel(2, 90, 0.4) === 2, '升级要平均分高、错题也少（不超过三成）')
ok(nextLevel(5, 99) === 5 && nextLevel(1, 10) === 1, '到顶、到底不再动')
ok(buildMakePrompt(phrases, [], 4, 4).includes('名词性从句') && buildMakePrompt(phrases, [], 4).includes('第 1 级'), '出题提示词写明这一级要练的结构')
ok(levelInfo(9).n === 5 && levelInfo(0).n === 1, '级别夹在 1~5')
ok(parseReviews([{ no: 1, ok: true, explain: 'x', grammar: 'what 引导宾语从句…' }], 1)[0]?.grammar?.startsWith('what'), '批改带语法点')
ok(buildReviewPrompt([{ prompt: '中', answer: 'a', typed: 'b', uses: [] }]).includes('what 引导的宾语从句'), '批改提示词要求讲没用上的句式')

/* ⑥ 真实素材：按小标题勾词伙 */
const f = '/home/claude/雅思作文.docx'
if (existsSync(f)) {
  const b = readFileSync(f)
  const d = await readDocx(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))
  const book = buildOutlineBook(d.lines.map((t, i) => ({ text: t, level: d.heads[i] || 0 })), '雅思作文')!
  const arts: any[] = book.chapters.map((c, i) => ({ id: 'c' + i, title: c.title, sentences: c.sentences, chapters: c.outline, marks: [] }))
  const secs = phraseSections(arts)
  const titles = secs.map(x => x.title)
  ok(titles.includes('一，教育') && titles.includes('1. 教育作用/目的') && titles.includes('2. 免费大学'), '列出有词伙的章和小标题')
  ok(!titles.some(t => t.startsWith('母题')), '没有词伙的小标题（母题范文）不列')
  const purpose = secs.find(x => x.title === '1. 教育作用/目的')!
  const edu = arts.find(a => a.title === '一，教育')
  const [from, to] = sectionRange(edu, purpose.sentenceIndex)
  ok(edu.sentences[to]?.head && to > from, '一个小标题管到下一个同级小标题')
  const one = pickPhrases(arts, [purpose.key])
  ok(one.length === purpose.count && one[0].en === 'gain real-life knowledge', `勾一个小标题只出它下面的词伙（${one.length} 条）`)
  const free = secs.find(x => x.title === '2. 免费大学')!
  const two = pickPhrases(arts, [purpose.key, free.key])
  ok(two.length === purpose.count + free.count, '勾两个就是两段的词伙')
  const parent = secs.find(x => x.title === '1，核心词伙')!
  ok(pickPhrases(arts, [parent.key, purpose.key]).length === pickPhrases(arts, [parent.key]).length, '上下级都勾了不重复')
} else console.log('（没有雅思作文.docx，跳过真实素材）')


/* 题数自己填：多了分批出，不重复，后面的批失败先用已出的 */
{
  const { MAKE_BATCH } = await import('../shared/core/sentenceMaking.ts')
  const many = Array.from({ length: 80 }, (_, i) => ({ en: `phrase number ${i}`, zh: `词伙${i}`, at: `a:${i}` }))
  const asks: number[] = []
  let call = 0
  const fakeAsk = async (p: string) => {
    const n = Number(/出 (\d+) 道题/.exec(p)![1])
    asks.push(n)
    const c = call++
    return JSON.stringify({ items: Array.from({ length: n }, (_, k) => ({ zh: `句子${c}-${k}`, en: `I use phrase number ${c * 20 + k} here.`, uses: [`phrase number ${c * 20 + k}`] })) })
  }
  const got = await generateMakeSet(many, [], 40, fakeAsk, JSON.parse)
  ok(got.length === 40 && asks.length === 3 && Math.max(...asks) <= MAKE_BATCH, `40 题分 ${asks.length} 批出（${asks.join('/')}）`)
  ok(new Set(got.map(x => x.en)).size === 40, '不重复')
  let n2 = 0
  const half = await generateMakeSet(many, [], 30, async p => { if (n2++) throw new Error('超时'); return fakeAsk(p) }, JSON.parse)
  ok(half.length === 15, '第二批失败：先用第一批的 15 题')
  let threw = false
  try { await generateMakeSet(many, [], 5, async () => { throw new Error('超时') }, JSON.parse) } catch { threw = true }
  ok(threw, '第一批就失败照常报错')
}

console.log(fail ? `\n${fail} 项失败` : '\n全部通过')
process.exit(fail ? 1 : 0)

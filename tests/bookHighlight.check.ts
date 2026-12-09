/** 全书同色荧光：运行 npm run test:hl */
import { hlKey, isSpreadable, buildBookHlIndex, spreadHitsForSentence, findPatternHits, patternPartsFor, isConnector } from '../shared/core/bookHighlight.ts'
let fail = 0
const ok = (c: unknown, m: string) => { if (!c) { fail++; console.log('✗', m) } else console.log('✓', m) }
const isAuto = (m: any) => !!m.auto

const s1 = 'Water Margin is one of the four great classical novels in Chinese literature.'
const s2 = 'The Ming Dynasty, which ruled China for 276 years, is regarded as one of the relatively stable periods in Chinese history.'
const s3 = 'The Beijing-Hangzhou Grand Canal is one of the longest man-made waterways in the world.'
const ch1 = { id: 'c1', marks: [
  { id: 'a', text: 'one of', sentIdx: 0, localStart: 16, localEnd: 22, color: 'sand', createdAt: '2026-12-01' },
  { id: 'b', text: 'relatively', sentIdx: 1, localStart: 0, localEnd: 0, color: 'mist', createdAt: '2026-12-01' },
  { id: 'c', text: 'The Ming Dynasty, which ruled China', sentIdx: 1, color: 'rose', style: 'wave', createdAt: '2026-12-01' },
  { id: 'd', text: 'to', sentIdx: 1, color: 'sand', createdAt: '2026-12-01' }
] }
const other = { id: 'c2', marks: [] }
const idx = buildBookHlIndex([ch1, other] as any, isAuto)
ok(idx.words.has('one of') && idx.words.has('relatively'), '短语 one of、单词 relatively 都是来源')
ok(!idx.words.has('to'), '单独涂的基础词 to 不当来源')
ok(![...idx.words.keys()].some(k => k.startsWith('the ming')), '句子画线不跟着标')

const h3 = spreadHitsForSentence(s3, 4, idx, [])
ok(h3.length === 1 && s3.slice(h3[0].start, h3[0].end) === 'one of' && h3[0].color === 'sand', '别的句子里的 one of 用同一个颜色标出')
const h2 = spreadHitsForSentence(s2, 1, idx, [[73, 83]])
ok(h2.some(h => s2.slice(h.start, h.end) === 'one of') && !h2.some(h => s2.slice(h.start, h.end) === 'relatively'), '已经涂过的那处不重复，别的照标')
ok(spreadHitsForSentence('Someone often goes there.', 0, idx, []).length === 0, 'someone 里的 one 不算')
ok(spreadHitsForSentence(s3, 4, idx, [], new Set(['one of@4:36'])).length === 0, '这一处单独去掉了就不标')

// 句型：so … that
ok(isConnector('that') && isConnector('but also') && !isConnector('literature'), '连接词判断')
const sent = 'He was so tired that he fell asleep.'
const marks: any[] = [{ id: 'p1', text: 'so', sentIdx: 0, localStart: 7, localEnd: 9, color: 'lilac', createdAt: '1' }]
const fresh: any = { id: 'p2', text: 'that', sentIdx: 0, localStart: 16, localEnd: 20, color: 'lilac', createdAt: '2' }
const parts = patternPartsFor([...marks, fresh], fresh, isAuto, sent)
ok(parts?.length === 2 && parts[0].id === 'p1', '同句前面同色的 so + 新涂的 that 合成句型')
ok(!patternPartsFor([...marks, { ...fresh, color: 'sand' }], { ...fresh, color: 'sand' }, isAuto, sent), '颜色不同不合')
ok(!patternPartsFor([...marks, { ...fresh, text: 'asleep' }], { ...fresh, text: 'asleep' }, isAuto, sent), '新涂的不是连接词不合')

const grouped = { id: 'c1', marks: [
  { id: 'p1', text: 'so', sentIdx: 0, localStart: 7, localEnd: 9, color: 'lilac', group: 'g1', pattern: 'so … that', createdAt: '1' },
  { id: 'p2', text: 'that', sentIdx: 0, localStart: 16, localEnd: 20, color: 'lilac', group: 'g1', pattern: 'so … that', createdAt: '2' }
] }
const pi = buildBookHlIndex([grouped] as any, isAuto)
ok(pi.patterns.length === 1 && pi.patterns[0].key === 'so … that' && !pi.words.has('so'), '句型进来源表，几段不单独跟着标')
const t = 'The box is so heavy that nobody can lift it, so we leave it.'
const ph = spreadHitsForSentence(t, 3, pi, [])
ok(ph.length === 2 && t.slice(ph[0].start, ph[0].end) === 'so' && t.slice(ph[1].start, ph[1].end) === 'that' && ph[0].start === 11, '别处的 so … that 两段都标，句末单独的 so 不标')
ok(spreadHitsForSentence('So far so good.', 0, pi, []).length === 0, '没有 that 就不算句型')
ok(findPatternHits('not only cheap but also good', ['not only', 'but also']).length === 1, '多词的句型 not only … but also')

ok(isSpreadable('is an important part of') && !isSpreadable('one two three four five six seven eight nine'), '八个词以内的短语都能全书跟着标')
const longIdx = buildBookHlIndex([{ id: 'x', marks: [{ id: 'l', text: 'is an important part of', color: 'sage', createdAt: '1' }] }] as any, isAuto)
ok(spreadHitsForSentence('Dialects are an important part of culture. Red tourism is an important part of it.', 0, longIdx, []).length === 2, '五个词的短语全书跟着标，is 换成 are 也算')
// 句型变换：be 动词、词形变化、a / an、物主代词
ok(hlKey('is an important part of') === hlKey('were a important parts of'), 'be 动词、a/an、单复数归成同一个键')
const flex = (key: string, t: string) => spreadHitsForSentence(t, 0, buildBookHlIndex([{ id: 'x', marks: [{ id: 'k', text: key, color: 'sand', createdAt: '1' }] }] as any, isAuto), []).map(h => t.slice(h.start, h.end))
ok(flex('is regarded as', 'Dialects are generally regarded as carriers. It was regarded as a milestone.').join('|') === 'was regarded as', '中间插了 generally 的不算，was regarded as 算')
ok(flex('regarded as', 'People regard it as a symbol; bamboo is regarded as noble; regarding as').length === 2, 'regarded 认 regard / regarding')
ok(flex('has become', 'The delta has become a hub and cities have becomed... It had become famous; becoming').length >= 2, 'has become / had become 都认')
ok(flex('carried out', 'They carry out tests and carried out more; carrying out plans.').length === 3, 'carry / carried / carrying')
ok(flex('plays an important role in', 'Tea played an important role in trade.').length === 1, 'plays → played')
ok(flex('their own', 'each has its own culture').length === 1, '物主代词换了也算')
ok(flex('class', 'the classes and a class').length === 2 && flex('status', 'status quo statuses').length >= 1, 'class / status 这种不乱削')
// sb / sth / to do：用句型
const en = buildBookHlIndex([{ id: 'c1', marks: [
  { id: 'e1', text: 'enable', sentIdx: 0, localStart: 0, localEnd: 6, color: 'mist', group: 'g', pattern: 'enable … to', createdAt: '1' },
  { id: 'e2', text: 'to', sentIdx: 0, localStart: 20, localEnd: 22, color: 'mist', group: 'g', pattern: 'enable … to', createdAt: '1' }] }] as any, isAuto)
const es = 'Digital displays enable visitors to gain a deeper understanding.'
ok(spreadHitsForSentence(es, 0, en, []).map(h => es.slice(h.start, h.end)).join('|') === 'enable|to', 'enable sb to do：中间换人、后面换动词都认')
const es2 = 'The system enables workers to control equipment.'
ok(spreadHitsForSentence(es2, 0, en, []).map(h => es2.slice(h.start, h.end)).join('|') === 'enables|to', 'enables 也认')
ok(flex('indeed', 'It is indeed true.').length === 1 && flex('speed', 'high speed').length === 1, '削不对的词照原样认（indeed、speed）')
ok(findPatternHits('It is as cold as ice, as usual.', ['as', 'as']).length === 1, '前后同一个词的句型 as … as')

console.log(fail ? `\n${fail} 项失败` : '\n全部通过')
process.exit(fail ? 1 : 0)

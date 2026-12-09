/**
 * Agent 补中文：只补空着的、只翻题目或连答案一起、翻的时候改过的句子不覆盖。运行：npm run test:fill
 */
import { missingZh, fillTranslations, applyFill } from '../shared/core/fillTranslation.ts'

let fail = 0
function ok(cond: unknown, msg: string) {
  if (!cond) { fail++; console.log('✗', msg) } else console.log('✓', msg)
}

const s = [
  { en: '1，你住的地方', zh: '1，你住的地方', head: 1 },
  { en: '1. Do you like the area that you live in?', zh: '', head: 2, noAlign: true },
  { en: 'Definitely yes.', zh: '' },
  { en: '核心语块：', zh: '', label: true },
  { en: 'quiet and convenient', zh: '安静且方便', recall: true },
  { en: '2. Where do you like to go?', zh: '已有中文', head: 2 }
]
ok(JSON.stringify(missingZh(s, true)) === '[1]', '只翻题目：中文标题、已有中文的题目不翻')
ok(JSON.stringify(missingZh(s, false)) === '[1,2]', '连答案：小标签、词伙不翻')

const calls: string[][] = []
const fake = async (lines: string[]) => { calls.push(lines); return lines.map((l, i) => (l.includes('BAD') ? 'not chinese' : `中${i}`)) }
const ch = [
  { id: 'a', title: 'A', sentences: s },
  { id: 'b', title: 'B', sentences: Array.from({ length: 30 }, (_, i) => ({ en: `${i}. Question ${i}${i === 3 ? ' BAD' : ''}?`, zh: '', head: 1 })) }
]
const r = await fillTranslations(ch, { headsOnly: true, translate: fake })
ok(r.total === 31 && r.done === 30 && calls.length === 2 && calls[0].length === 25, `25 条一批（${calls.map(c => c.length)}），译文不是中文的丢掉`)
ok(r.result.get('a')?.get(1) === '中0', '按章、按句号回填')

let n = 0
const flaky = async (lines: string[]) => { if (n++) throw new Error('超时'); return lines.map(() => '中') }
const r2 = await fillTranslations(ch, { headsOnly: true, translate: flaky })
ok(r2.error === '超时' && r2.done === 25, '第二批失败：前一批翻好的留着，报原因')

const next = applyFill(s, new Map([[1, '你喜欢你住的地方吗？']]), new Map([[1, s[1].en]]))
ok(next?.[1].zh === '你喜欢你住的地方吗？' && next[1].head === 2, '写回中文，其它字段不动')
ok(applyFill(s, new Map([[1, '中']]), new Map([[1, '别的英文']])) === null, '翻的时候英文被改过：不写')
ok(applyFill(s, new Map([[5, '中']])) === null, '已有中文：不覆盖')

if (fail) { console.log(`\n${fail} 项失败`); process.exit(1) }
console.log('\n全部通过')

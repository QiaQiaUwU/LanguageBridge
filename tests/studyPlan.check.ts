/**
 * 学习流程编排回归用例。运行：npm run test:plan
 */
import { buildPlan, splitModules, retryBlocksFor, spacedExtras, lessonsReadyAfter, sentenceGroups, tokenIsWord, sentenceHasWord, MAX_RETRY } from '../shared/core/studyPlan.ts'

let fail = 0
function ok(cond: unknown, msg: string) { if (!cond) { fail++; console.log('✗', msg) } else console.log('✓', msg) }

const W = (n: number, p = 'w') => Array.from({ length: n }, (_, i) => `${p}${i}`)
const base = { mode: 'system' as const, groupSize: 7, moduleGroups: 3, moduleCheck: true }

// ① 200 个新词、没教材：每模块 21 词，检测紧跟在模块后面，不会堆到最后
{
  const p = buildPlan(W(200), [], base)
  ok(p.modules.length === 10 && p.modules.every(m => m.words.length <= 21), `200 词切成 10 个模块（${p.modules.map(m => m.words.length).join(',')}）`)
  const firstCheck = p.blocks.findIndex(b => b.role === 'check')
  const wordsBefore = p.blocks.slice(0, firstCheck).filter(b => b.role === 'learn').reduce((n, b) => n + b.words.length, 0)
  ok(wordsBefore === 21, `第一次检测前只学了 21 个词（${wordsBefore}）`)
  const m0 = p.blocks.filter(b => b.module === 0).map(b => b.role)
  ok(JSON.stringify(m0) === JSON.stringify(['learn', 'groupSpell', 'learn', 'groupSpell', 'learn', 'groupSpell', 'check', 'check', 'lesson']), `模块内顺序：${m0.join(' → ')}`)
  ok(p.blocks.filter(b => b.role === 'learn').every(b => !b.scored) && p.blocks.filter(b => b.role === 'groupSpell').every(b => b.scored), '跟写不计错、拼写计错')
  ok(p.blocks[p.blocks.length - 1].role === 'final', '最后是收尾块')
}

// ② 有教材：一课一个模块（课文跟着模块走），不在课里的散词按大小另成模块
{
  const lessons = [
    { id: 'L1', topic: '天气', words: W(10, 'a') },
    { id: 'L2', topic: '学校', words: W(3, 'b') },
  ]
  const words = [...W(10, 'a'), ...W(3, 'b'), ...W(30, 'z')]
  const mods = splitModules(words, { ...base, lessons })
  ok(mods.length === 4 && mods[0].length === 10 && mods[1].length === 3, `一课一个模块，散词 21+9（${mods.map(m => m.length).join(',')}）`)
  const p = buildPlan(words, [], { ...base, lessons })
  ok(p.modules[0].title === '天气' && p.modules[0].lessonId === 'L1', `模块标题取课的话题：${p.modules.map(m => m.title).join(' / ')}`)
}

// ②b 按课文句子分组：同一句的词一组，组后面跟句子听写；单词顺序跟着句子走
{
  const lesson = {
    id: 'L', topic: '旅行', words: ['journey', 'ticket', 'carry', 'luggage', 'arrive', 'station', 'delay', 'umbrella'],
    sentences: [
      { en: 'Our journey began when we arrived at the station.', zh: '…' },
      { en: 'She carried her luggage and showed the tickets.', zh: '…' },
      { en: 'The train was delayed for an hour.', zh: '…' }
    ]
  }
  const today = ['ticket', 'umbrella', 'journey', 'luggage', 'delay', 'station', 'carry', 'arrive']
  const sg = sentenceGroups(today, lesson, 4)!
  ok(JSON.stringify(sg.groups[0]) === JSON.stringify(['journey', 'arrive', 'station']), `第一组是第一句的词：${JSON.stringify(sg.groups[0])}`)
  ok(JSON.stringify(sg.groups[1]) === JSON.stringify(['ticket', 'carry', 'luggage']) && sg.sents[1].length === 1, `一句一组，不跟下一句并：${JSON.stringify(sg.groups[1])}`)
  ok(JSON.stringify(sg.groups[2]) === JSON.stringify(['delay', 'umbrella']) && sg.sents[2].length === 1 && sg.groups.length === 3, `只有一个词的句子，补上句子里没有的词：${JSON.stringify(sg.groups)}`)
  const many = sentenceGroups([...today, 'x1', 'x2', 'x3', 'x4', 'x5'], lesson, 4)!
  ok(many.sents[many.sents.length - 1].length === 0 && many.groups.flat().length === 13, `多出来的散词另成组、没有句子听写：${JSON.stringify(many.groups)}`)
  const p = buildPlan(today, [], { ...base, groupSize: 4, lessons: [lesson] })
  const roles = p.blocks.filter(b => b.module === 0).map(b => b.role)
  ok(roles.slice(0, 3).join() === 'learn,groupSpell,sentence', `组内顺序：${roles.slice(0, 6).join(' → ')}`)
  ok(p.modules[0].words.slice(0, 3).join() === 'journey,arrive,station', '模块单词顺序按句子重排')
  ok(!sentenceGroups(today, { ...lesson, sentences: [] }, 4), '课文没写好就退回按大小切')
}

// ②c 词形匹配
{
  ok(tokenIsWord('arrived', 'arrive') && tokenIsWord('carried', 'carry') && tokenIsWord('stopping', 'stop') && tokenIsWord('tickets', 'ticket'), '常见变形认得出')
  ok(!tokenIsWord('stationery', 'station') && !tokenIsWord('car', 'carry'), '不是同一个词的不算')
  ok(sentenceHasWord('Many people take part in it.', 'take part in'), '词组按整串匹配')
}

// ②d 例句练习：模块检测之后先例句听写、再例句翻译，课文之前
{
  const p = buildPlan(W(14), [], { ...base, exampleCheck: true })
  const m0 = p.blocks.filter(b => b.module === 0)
  const tail = m0.slice(-5).map(b => b.role + (b.sentenceMode ? ':' + b.sentenceMode : ''))
  ok(tail.join() === 'check,check,sentence:listen,sentence:translate,lesson', `模块末尾：${tail.join(' → ')}`)
  ok(m0.filter(b => b.fromExamples).every(b => b.scored && b.words.length === 14), '例句块计错、候选是整个模块的词')
  ok(!buildPlan(W(14), [], { ...base, exampleCheck: false }).blocks.some(b => b.fromExamples), '关掉就没有')
  ok(!buildPlan(W(14), [], { ...base, mode: 'free', exampleCheck: true }).blocks.some(b => b.fromExamples), 'free 模式没有')
}

// ③ 旧词复习按块走 自测→听写→默写；free 模式没有检测和复习
{
  const p = buildPlan(W(14), W(30, 'r'), base)
  const rv = p.blocks.filter(b => b.role === 'review').map(b => b.type)
  ok(rv.slice(0, 3).join(',') === 'identify,listen,dictation' && rv.length === 6, `复习分 2 块，每块三段（${rv.join(',')}）`)
  const f = buildPlan(W(14), W(30, 'r'), { ...base, mode: 'free' })
  ok(!f.blocks.some(b => b.role === 'check' || b.role === 'review'), 'free 只跟写 + 拼写')
  const d = buildPlan(W(30), [], { ...base, mode: 'dictationOnly' })
  ok(d.blocks.filter(b => b.role === 'check').every(b => b.type === 'dictation') && d.modules.length === 2, '只默写：每模块一块默写')
}

// ④ 回炉：错几个回炉几个，最多两次
{
  const p = buildPlan(W(7), [], base)
  const spell = p.blocks.find(b => b.role === 'groupSpell')!
  const r1 = retryBlocksFor(spell, ['w1', 'w3'])
  ok(r1.length === 2 && r1[0].type === 'followWrite' && !r1[0].scored && r1[1].type === 'spell' && r1[1].scored && r1[1].words.length === 2, '错 2 个：跟写一遍 + 拼写一遍')
  const r2 = retryBlocksFor(r1[1], ['w1'])
  const r3 = retryBlocksFor(r2[1], ['w1'])
  ok(r2.length === 2 && r3.length === 0 && MAX_RETRY === 2, '第三次不再回炉，留到收尾')
  ok(retryBlocksFor(p.blocks[0], ['w1']).length === 0, '不计错的跟写块不回炉')
  ok(retryBlocksFor(spell, []).length === 0, '全对不回炉')
}

// ⑤ 间隔：模块检测顺带抽前面模块错过的词
{
  const p = buildPlan(W(42), [], base)
  const ex = spacedExtras(p, 1, new Set(['w2', 'w5', 'w30']))
  ok(JSON.stringify(ex) === JSON.stringify(['w2', 'w5']), `只抽前面模块的错词：${JSON.stringify(ex)}`)
}

// ⑥ 课文：跨天学完的课也能放；跟本模块无关的不放
{
  const lessons = [
    { id: 'L1', words: ['old1', 'old2', 'new1'] },   // 前两个昨天学的
    { id: 'L2', words: ['new2', 'future'] },         // future 还没学
    { id: 'L3', words: ['x', 'y'] }                  // 跟本模块无关
  ]
  const done = new Set(['old1', 'old2', 'new1', 'new2', 'x', 'y'])
  const r = lessonsReadyAfter(lessons, ['new1', 'new2'], w => done.has(w))
  ok(r.map(l => l.id).join() === 'L1', `只放 L1（跨天学完）：${r.map(l => l.id)}`)
}

console.log(fail ? `\n${fail} 项失败` : '\n全部通过')
process.exit(fail ? 1 : 0)

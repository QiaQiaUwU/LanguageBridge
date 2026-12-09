/**
 * 带标题层级的文档拆书、正文逐行认、默写判分。运行：npm run test:outline
 * 用例照雅思口语 / 作文资料的版面自编。
 */
import { buildOutlineBook, bodyRows, parsePhraseList, parseGlossLine, judgeRecall, isRecallable, recallIndexes, upgradeSentences } from '../shared/core/outlineBook.ts'

let fail = 0
function ok(cond: unknown, msg: string) {
  if (!cond) { fail++; console.log('✗', msg) } else console.log('✓', msg)
}

/* ① 词伙 */
ok(parsePhraseList('gain real-life knowledge — 获得生活常识')?.[0]?.en === 'gain real-life knowledge', '「英文 — 中文」一条')
const ps = parsePhraseList('quiet and convenient（安静且方便）、street market（街市）、daily food（日常食物）')
ok(ps?.length === 3 && ps[1].zh === '街市', '顿号分开的「英文（中文）」')
ok(parsePhraseList('handy（顺手的） / jot down（随手记下）')?.length === 2, '斜杠分开的词伙')
ok(parsePhraseList('upgrade（升级/改进）')?.[0]?.zh === '升级/改进', '括号里的斜杠不切')
ok(parsePhraseList('I like the area I live in.') === null, '普通英文句子不是词伙')

/* ② 正文 */
const rows = bodyRows([
  ' Definitely yes. I like it because it is quiet.\u200c',
  '核心语块：quiet and convenient（安静且方便）、street market（街市）',
  'Introduction：',
  'Nowadays, whether ______ has become a controversial issue.',
  '如今，是否______已经成为一个有争议的问题。',
  '(注：这题和第3题高度重合)'
])
ok(rows[0].en === 'Definitely yes.' && rows[1].en.startsWith('I like it') && !rows[0].zh, '英文段落照常分句，零宽字符去掉')
ok(rows[2].label && rows[3].en === 'quiet and convenient' && rows[3].zh === '安静且方便', '「核心语块：」变成小标签 + 词伙')
ok(rows[5].label && rows[6].zh.startsWith('如今') && rows[6].en.startsWith('Nowadays'), '英文一行 + 中文一行配成一句')
ok(!rows[7].en && rows[7].zh.includes('注'), '注释单独一行，不当译文')
ok(rows.filter(isRecallable).length === 3, '能默写的：两条词伙 + 一行模板')

/* ③ 拆书：标题 1 是书名；短的话题整章 + 大纲，长的往下拆 */
const L = (level: number, text: string) => ({ level, text })
const long = 'x'.repeat(200)
const lines = [
  L(1, '雅思口语'),
  L(2, 'Part1'), L(3, '必考题'),
  L(4, '1，你住的地方'),
  L(5, '1. Do you like the area?'), L(0, 'Yes. ' + long), L(0, '核心语块：street market（街市）'),
  L(5, '2. Where do you go?'), L(0, 'The square. ' + long),
  L(4, '2，家乡'),
  L(5, '1. Where is your hometown?'), L(0, 'Wuhan. ' + long),
  L(2, ''),
  L(2, 'Part 2&Part 3'), L(3, '人物题'),
  L(4, '发小'), L(5, 'Part 2: Describe a friend.'), L(0, 'My friend. ' + long), L(5, 'Part 3: Friendship'), L(6, '1. Why?'), L(0, 'Because. ' + long),
  L(4, '成功商业的人'), L(5, 'Part 2: Describe a person.'), L(0, 'My cousin. ' + long)
]
const book = buildOutlineBook(lines, '文件名', 600)!
ok(book.title === '雅思口语', '唯一的标题 1 当书名')
ok(book.chapters.map(c => c.title).join('|') === '1，你住的地方|2，家乡|发小|成功商业的人', '按话题切章：' + book.chapters.map(c => c.title).join('|'))
ok(book.chapters[0].path.join('/') === 'Part1/必考题' && book.chapters[2].path.join('/') === 'Part 2&Part 3/人物题', '章节记着上级目录')
const c0 = book.chapters[0]
ok(c0.outline.length === 2 && c0.sentences[c0.outline[1].sentenceIndex].en === '2. Where do you go?', '章内大纲指向正文里的小标题')
ok(c0.sentences[0].head === 1 && c0.sentences[0].noAlign, '小标题在正文里、不对轴')
ok(book.chapters[2].outline.map(o => o.level).join() === '1,1,2', '大纲保留层级（Part 3 下面的题是第二层）')
ok(buildOutlineBook([L(0, 'a'), L(0, 'b')], 'x') === null, '没有标题层级的不走这条路')

/* ④ 默写判分 */
ok(judgeRecall('take care of each other\'s children', 'Take care of each other’s children.').ok, '大小写、标点、引号写法不算错')
const r = judgeRecall('maintain social order', 'maintian social order')
ok(!r.ok && r.close, '拼错一个词：不算对，但标成「拼写」')
ok(!judgeRecall('maintain social order', 'keep social order').ok, '换了词算错')
ok(judgeRecall('whether ______ has become', 'whether has become').ok, '填空横线不参与比对')

/* ④b 同义说法：「A / B / C(中文)」整行一条 */
const alt = parsePhraseList('increase / rise / grow / climb / go up(上升)')
ok(alt?.length === 1 && alt[0].en === 'increase / rise / grow / climb / go up' && alt[0].zh === '上升', '斜杠隔开的同义说法 + 半角括号中文：整行一条')
ok(parsePhraseList('handy（顺手的） / jot down（随手记下）')?.length === 2, '每段各带中文的还是拆成两条')
ok(judgeRecall('increase / rise / grow', 'grow, increase / rise').ok, '同义说法顺序不限、逗号斜杠都行')
const partial = judgeRecall('increase / rise / grow', 'increase / rize')
ok(!partial.ok && !partial.close && partial.ops.some(o => o.kind === 'miss' && o.src === 'grow') && partial.ops.some(o => o.kind === 'typo'), '漏写一个算错，拼错的标出来')
ok(judgeRecall('overtake / surpass', 'overtake / surpas').close, '只拼错算「拼写」')
const essay = bodyRows(['Introduction：People have different views. Some argue that it helps.', '人们看法不同。有些人认为它有帮助。'])
ok(essay[0].label && essay[1].en.startsWith('People') && essay[1].zh.startsWith('人们') && essay[1].recall, '「Introduction：英文段落」和下一行中文配成一句')

/* ④c 口语「扩充语料」：中文说明在前、英文在冒号后；作文里三个短横 */
const g = parseGlossLine('表达“有购买欲”：have the desire to buy / be attracted by（被吸引）')
ok(g?.en === 'have the desire to buy / be attracted by' && g.zh === '表达“有购买欲”（被吸引）', '「中文说明：英文（注释）」：看中文写英文，注释并进提示')
ok(parseGlossLine('代替 advertisements：ads（口语缩写）/ commercials（视频里的商业广告')?.en === 'ads/ commercials', '括号没写完也能去掉')
ok(parseGlossLine('公平：减少经济障碍、平等机会。') === null && parseGlossLine('Overview：总趋势（谁升谁降）。') === null, '冒号后是中文的不算')
ok(bodyRows(['代替 cheap：affordable（平价的）'])[0].recall, '这种行能默写')
ok(judgeRecall('ads/ commercials', 'commercials / ads').ok, '斜杠一边有空格也按同义说法判')
ok(parsePhraseList('improve efficiency --- 提高效率')?.[0]?.zh === '提高效率', '三个短横隔开的词伙')

/* ④d 旧数据原地升级：一行变一行，句号不动 */
const old = [
  { en: '1. 动态图趋势词', zh: '1. 动态图趋势词', head: 1, noAlign: true },
  { en: 'increase / rise / grow / climb / go up(上升)', zh: '', para: true },
  { en: '', zh: '代替 cheap：affordable（平价的）', para: true, noAlign: true },
  { en: 'I like it. It is quiet.', zh: '' },
  { en: 'quiet and convenient', zh: '安静且方便', recall: true },
  { en: 'handy（顺手的） / jot down（随手记下）', zh: '' }
]
const up = upgradeSentences(old as any)!
ok(up.length === old.length, '升级后行数不变（句号不动）')
ok(up[1].en === 'increase / rise / grow / climb / go up' && up[1].zh === '上升' && up[1].recall && up[1].para, '同义说法那一行拆出中文、能默写，其他字段保留')
ok(up[2].en === 'affordable' && up[2].recall && !up[2].noAlign, '「代替 cheap：affordable」那一行能默写')
ok(up[3] === old[3] && up[0] === old[0] && up[4] === old[4], '普通句子、标题、已经能默写的不动')
ok(up[5] === old[5], '要拆成两条的不动（会挪句号）')
ok(upgradeSentences(up) === null, '升级过的再跑一遍没有改动')

/* ⑤ 哪些能默写 */
const article = [{ en: 'I like it.', zh: '我喜欢。' }, { en: 'It is quiet.', zh: '很安静。' }, { en: 'The end.', zh: '完。' }, { en: 'Good.', zh: '好。' }]
ok(recallIndexes(article).size === 0, '普通中英对照文章不变成默写')
const list = ['obey laws|遵守法律', 'role models|榜样', 'cope with stress|应对压力', 'scholarships|奖学金'].map(x => ({ en: x.split('|')[0], zh: x.split('|')[1] }))
ok(recallIndexes(list).size === 4, '整篇都是短语对照的词表可以默写')

console.log(fail ? `\n${fail} 项失败` : '\n全部通过')
process.exit(fail ? 1 : 0)

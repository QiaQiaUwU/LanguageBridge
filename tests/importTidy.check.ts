/**
 * 新东方整页复制的阅读题：开头公告、试卷名、说明、标题不进正文；段首题号；已导入文章就地整理；译文残留。
 * 运行：node --experimental-strip-types --no-warnings tests/importTidy.check.ts
 */
import { parseExamPaper, missingQuestions, rangeText } from '../shared/core/examPaper.ts'
import { stripSiteNoise } from '../shared/core/sitePaste.ts'
import { tidyImportedArticle, cleanZh, needsTidy } from '../shared/core/importTidy.ts'

let fail = 0
const ok = (c: unknown, m: string) => { if (!c) { fail++; console.log('✗', m) } else console.log('✓', m) }
const NOTICE = '本平台将于 2026 年 11 月 30 日停止登录，后续练习及模考请前往新东方在线雅思站ielts.koolearn.com。本平台内的学习数据和模考记录不会同步，如需留存，请提前导出。'

const butterflies = `${NOTICE}
剑雅19Test 4-Passage 1
Read the text below and answer questions 1-13
The impact of climate change on butterflies in Britain
According to conservationists, populations of around two thirds of butterfly species have declined in Britain over the past 40 years. If this trend continues, it might have unpredictable knock-on effects for other species in the ecosystem.
Butterflies prefer outdoor conditions to be ‘just right’, which means neither too hot nor too cold.
Questions 1-6
Do the following statements agree with the information given in Reading Passage 1?
In boxes 1-6 on your answer sheet, write
TRUE if the statement agrees with the information
FALSE if the statement contradicts the information
NOT GIVEN if there is no information on this
1
Butterfly numbers have fallen in Britain.
2
Caterpillars eat plants.
3
Birds eat butterflies.
4
Temperatures are rising.
5
Phenology is a term used by scientists.
6
All species advance.
Questions 7-13
Complete the notes below.
Choose ONE WORD ONLY from the passage for each answer.
Butterflies
Data came from 7
Species with flexible 8 benefit
Small Blue colonies up to 9 strong
High Brown Fritillary found in 10 woodland
Silver-studded Blue may add a second 11
White Admiral caterpillars eat 12
Decline linked to 13 change`

const p1 = parseExamPaper(butterflies, '剑雅19Test 4-Passage 1')!
ok(p1.type === 'reading', '阅读')
ok(p1.title === '剑雅19Test 4-Passage 1', '试卷名认成标题：' + p1.title)
ok(/answer questions 1-13/.test(p1.intro), '说明认出来')
ok(p1.passageTitle === 'The impact of climate change on butterflies in Britain', '文章标题：' + p1.passageTitle)
ok(p1.passage.startsWith('According to conservationists'), '正文从第一句开始：' + p1.passage.slice(0, 40))
ok(!/本平台|koolearn/.test(p1.passage), '正文里没有公告')
ok(p1.groups.length === 2 && p1.groups[0].items.length === 6 && p1.groups[0].sub === 'tfng', '判断题 6 道')
ok(p1.groups[1].sub === 'fill' && (p1.groups[1].notes || []).length >= 7, '笔记填空')
ok(!missingQuestions(p1).length, '不缺题')

// 公告和标题挤成一行
const glued = parseExamPaper(`${NOTICE} 剑雅20Test 4-Passage 1 Read the text below and answer questions 1-13\nGeorgia O’Keeffe\nFor seven decades, Georgia O’Keeffe (1887–1986) was a major figure in American art. She was famous.\n` + butterflies.slice(butterflies.indexOf('Questions 1-6')), '剑雅20Test 4-Passage 1')!
ok(glued.passageTitle === 'Georgia O’Keeffe' && glued.passage.startsWith('For seven decades'), '挤成一行的公告也拆开：' + glued.passageTitle + ' / ' + glued.passage.slice(0, 20))

// 标题配对题：题号印在段首
const coral = `剑雅20Test 3-Passage 2
Read the text below and answer questions 14-26
Can the planet’s coral reefs be saved?
A
14
Conservationists have put the final touches to a giant artificial reef they have been assembling at London Zoo. Samples of corals have been added.
B
15
Corals are composed of tiny animals, known as polyps, with tentacles for capturing small marine creatures.
C 16 As a result, coral reefs are often described as the ‘rainforests of the sea’.
Questions 14−16
Reading Passage 2 has three sections, A–C.
Choose the correct heading for each section from the list of headings below.
List of Headings
i A guide to the coral
ii Why reefs matter
iii A new exhibition
iv Threats to reefs
Questions 20 and 21
Choose TWO letters, A–E.
Which TWO statements are made about corals?
A They are animals.
B They are plants.
C They glow.
D They need algae.
E They live in cold water.
Questions 22–26
Complete the summary below.
Choose NO MORE THAN TWO WORDS from the passage for each answer.
Reefs cover 22 of the ocean bed and house 23 of marine species.`
const p2 = parseExamPaper(coral, '剑雅20Test 3-Passage 2')!
ok(!/\b1[456]\b/.test(p2.passage.split('\n\n').slice(0, 5).join(' ')), '段首题号去掉')
ok(p2.passageTitle === 'Can the planet’s coral reefs be saved?', '问句标题：' + p2.passageTitle)
ok(/^A\n\nConservationists|^A Conservationists/.test(p2.passage), '段落字母留着：' + p2.passage.slice(0, 30))
const h = p2.groups.find(g => g.from === 14)!
ok(h && h.sub === 'headings' && h.items.map(i => i.text).join('|') === 'Paragraph A|Paragraph B|Paragraph C', '标题配对补出三道题：' + JSON.stringify(h?.items))
ok(h && (h.choices || []).length === 4, '标题表 4 个')
ok(p2.groups.some(g => g.from === 20 && g.sub === 'mcq-multi'), '多选认出来')
const miss = missingQuestions(p2)
ok(rangeText(miss) === '17–19', '缺 17–19：' + rangeText(miss))

// 题组标题里的全角连字符、不留空格
const odd = parseExamPaper(`Read the text below and answer questions 1-3\nTitle\nSome passage text goes here and is long enough to be a passage sentence. Another one follows here.\nQuestions1－3\nDo the following statements agree with the information given in Reading Passage 1?\nTRUE if the statement agrees with the information\nFALSE if the statement contradicts the information\nNOT GIVEN if there is no information on this\n1 A\n2 B\n3 C`, 'x Passage 1')!
ok(odd && odd.groups.length === 1 && odd.groups[0].from === 1 && odd.groups[0].to === 3, '「Questions1－3」也认')

// 已经导入、开头没处理的：就地整理
const art = {
  title: ' 剑雅20Test 2-Passage 3',
  sentences: [
    { en: `${NOTICE} 剑雅20Test 2-Passage 3 Read the text below and answer questions 27-40 Invasion of the Robot Umpires A few years ago, Fred DeJesus became the first umpire to use ABS.`, zh: '' },
    { en: 'Instead of making any judgments himself, DeJesus had decisions fed to him.', zh: '"德赫苏斯自己不作判断。" Good.' },
    { en: 'Could it help cities face the threats to our food supplies?', zh: 'Could it help cities face the threats to our food supplies? -> 它能否帮助城市应对粮食供应面临的威胁？' },
    { en: 'Researchers are working to reduce these threats A Last year, companies sent more than 400 satellites into orbit.', zh: '研究人员正在努力减少这些威胁 A 去年，各公司向轨道发射了400多颗卫星。' },
    { en: 'B 15 Corals are composed of tiny animals.', zh: 'B 15 珊瑚由微小的动物组成。' },
    { en: 'C 16 Conservationists like it.', zh: '16位环保主义者喜欢它。' }
  ],
  exam: { intro: 'Read the text below and answer questions 14-40', passageTitle: 'Invasion of the Robot Umpires', groups: [{ title: 'Questions 14–19', from: 14, to: 19, kind: 'other', instructions: ['List of Headings'], items: [], choices: [{ key: 'i', text: 'x' }, { key: 'ii', text: 'y' }] }] }
}
ok(needsTidy(art), '认出要整理')
const r = tidyImportedArticle(art as any)
const ss = r.article.sentences!
console.log(r.changes.join('；'))
ok(r.article.title === '剑雅20Test 2-Passage 3', '标题空格')
ok(ss[0].en === 'A few years ago, Fred DeJesus became the first umpire to use ABS.', '第 1 句只剩正文：' + ss[0].en)
ok(ss[1].zh === '德赫苏斯自己不作判断。', '引号 + Good 去掉：' + ss[1].zh)
ok(ss[2].zh === '它能否帮助城市应对粮食供应面临的威胁？', '「英文 -> 中文」：' + ss[2].zh)
ok(ss[3].en === 'Researchers are working to reduce these threats' && ss[4].en.startsWith('A Last year'), '小标题拆开')
ok(ss[3].zh === '研究人员正在努力减少这些威胁' && ss[4].zh.startsWith('A 去年'), '中文跟着拆：' + ss[3].zh + ' / ' + ss[4].zh)
ok(ss[5].en === 'B Corals are composed of tiny animals.' && ss[5].zh === 'B 珊瑚由微小的动物组成。', '段首题号：' + ss[5].zh)
ok(ss[6].zh === '环保主义者喜欢它。', '「16位」去掉：' + ss[6].zh)
ok(r.article.exam.groups[0].items.map((i: any) => i.no).join(',') === '15,16', '题号补成标题配对题目')
ok(!tidyImportedArticle(r.article).changes.length, '再跑一次不改')

// 正常句子不动
const filler = Array.from({ length: 4 }, (_, i) => ({ en: `Sentence number ${i} is here.`, zh: '句子。' }))
const plain = tidyImportedArticle({ title: 'x', sentences: [...filler, { en: 'We tested plan A Instead of B and found nothing.', zh: '我们试了方案A。' }, { en: 'Vitamin B Complex is good.', zh: '好。' }] } as any)
ok(!plain.changes.length, '正文里的 plan A / Vitamin B 不切')
ok(cleanZh('“小蓝蝶”很小。') === '“小蓝蝶”很小。', '正常中文引号不动')
ok(cleanZh('他说："好的。"') === '他说："好的。"', '句中英文引号不动')
ok(cleanZh('Good morning', 'Good morning') === '', '没翻的英文清空')

// 真实页面：新东方 剑雅18 Test 2 Passage 1 整页复制
{
  const { readFileSync } = await import('node:fs')
  const raw = readFileSync(new URL('./fixtures/xdf-18t2p1.txt', import.meta.url), 'utf8')
  const p = parseExamPaper(raw, '剑雅18Test 2-Passage 1')!
  ok(p.passageTitle === 'Stonehenge' && p.passage.startsWith('For centuries'), '真实页面：标题、正文开头')
  ok(!/本平台|焕新|立即前往|开始做题|点击查看|收藏本题|题目纠错/.test(JSON.stringify(p)), '真实页面：网页文字全去掉')
  const notes = (p.groups[0].notes || []).map(l => l.map(x => ('blank' in x ? `[${x.blank}]` : x.text)).join(''))
  ok(notes.includes('Stage 1:') && notes.includes('Stage 3:'), 'Stage 1: 不是空位')
  const blanks = notes.join(' ').match(/\[\d+\]/g) || []
  ok(blanks.join('') === '[1][2][3][4][5][6][7][8]', '1–8 各一个空位：' + blanks.join(''))
  ok(p.groups[1].sub === 'tfng' && p.groups[1].items.length === 5 && p.groups[1].judge?.length === 3, '判断题 9–13')
  ok(!p.groups[1].instructions.includes('Choose'), '单独的 Choose 去掉')
  ok(!missingQuestions(p).length, '真实页面不缺题')
}

if (fail) { console.log(`\n${fail} 项失败`); process.exit(1) } else console.log('\n全部通过')

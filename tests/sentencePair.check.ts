/**
 * 范文英中按句对开、已导入文章重排、重排后划线 / 默写 / 笔记 / 大纲跟着挪。运行：npm run test:pair
 * 素材照《雅思作文》母题1 的套模板范文和「科技 › 核心词伙」（2026-11-12 用户截图）。
 */
import { splitZhSentences, alignSentences, pairParagraph } from '../shared/core/sentencePair.ts'
import { bodyRows, restructureSentences, upgradeSentences, recallIndexes } from '../shared/core/outlineBook.ts'
import { remapArticle, remapNoteHtml, remapKey, remapMakeBankRefs } from '../shared/core/sentenceRemap.ts'
import { splitEnglishSentences } from '../shared/core/textSplit.ts'
import { essayOf } from '../shared/core/writingExam.ts'
import { phrasesIn } from '../shared/core/sentenceMaking.ts'

let fail = 0
function ok(cond: unknown, msg: string) {
  if (!cond) { fail++; console.log('✗', msg) } else console.log('✓', msg)
}

const INTRO_EN = 'People have different views on whether the purpose of education is to prepare useful members of society or to help individuals achieve personal ambitions. Some argue that education benefits society, while others believe that it focuses on individual development. In my opinion, although both views have some merit, I believe that education should primarily aim to cultivate useful members of society.'
const INTRO_ZH = '人们对教育的目的有不同看法。有些人认为教育是为了培养社会有用成员或帮助个人实现个人抱负。一些人认为教育有益于社会，而另一些人认为它侧重于个人发展。在我看来，虽然两种观点都有一定道理，但我认为教育主要应该旨在培养社会有用成员。'
const BODY_EN = 'On the one hand, those who support social development argue that education is essential for society. This is because a country needs schools to help students become qualified professionals. For example, universities train doctors and engineers. Therefore, these people contribute to economic growth and maintain social order.'
const BODY_ZH = '一方面，支持社会发展的人认为教育对社会至关重要。这是因为国家需要学校帮助学生成为合格的专业人才。例如，大学培养医生和工程师。因此，这些人促进经济增长并维持社会秩序。'

/* ① 中文切句、对齐 */
ok(splitZhSentences('他说：“好。”然后走了！对吗？').length === 3, '中文按句末标点切，右引号跟着前一句')
const ip = pairParagraph(splitEnglishSentences(INTRO_EN), INTRO_ZH)!
ok(ip.length === 3 && ip[0].zh.startsWith('人们') && ip[0].zh.includes('个人抱负') && ip[1].zh.startsWith('一些人') && ip[2].zh.startsWith('在我看来'),
  '3 句英文对 4 句中文：第一句英文配前两句中文')
const bp = pairParagraph(splitEnglishSentences(BODY_EN), BODY_ZH)!
ok(bp.length === 4 && bp.every((p, k) => p.from === k) && bp[2].zh === '例如，大学培养医生和工程师。', '4 对 4 一句一句对上')
ok(alignSentences(['A very long English sentence that goes on and on and on for quite a while indeed.', 'Short.'], ['短。', '这是一句非常非常非常非常非常非常非常非常非常非常非常长的中文。']) === null, '长短完全反着的对不齐，返回 null')

/* ② 新导入：范文段落按句对开，都能默写 */
const rows = bodyRows(['Introduction：' + INTRO_EN, INTRO_ZH, 'Body 1：', BODY_EN, BODY_ZH])
ok(rows[0].label && rows.slice(1, 4).every(r => r.recall && r.en && r.zh) && rows[1].para && !rows[2].para, '「Introduction：英文段」+ 中文段 → 三条能默写的句子，第一条起段')
ok(rows[4].label && rows.slice(5).length === 4 && rows.slice(5).every(r => r.recall), 'Body 1 四句各配各的中文')
const arts = { id: 'a', title: 'x', sentences: [{ en: '套模板范文（Discuss both views模板）：', zh: '套模板范文（Discuss both views模板）：', head: 2 }, ...rows], chapters: [{ title: '套模板范文', sentenceIndex: 0, level: 2 }] } as any
const essay = essayOf(arts, 0)
ok(essay[0].label === 'Introduction' && essay[0].en === splitEnglishSentences(INTRO_EN).join(' ') && essay[0].zh === INTRO_ZH, '范文限时默写拼回来的段落和原文一样')
ok(phrasesIn(arts).length === 0, '范文的句子不当造句的词伙')

/* ③ 已导入的旧数据：英文拆成三句、中文一整段单独一行（截图 1、2） */
const intro = splitEnglishSentences(INTRO_EN)
const old = [
  { en: '套模板范文（Discuss both views模板）：', zh: '套模板范文（Discuss both views模板）：', head: 2, noAlign: true, para: true },
  { en: 'Introduction', zh: 'Introduction', label: true, noAlign: true, para: true },
  { en: intro[0], zh: '', para: true },
  { en: intro[1], zh: '' },
  { en: intro[2], zh: '' },
  { en: '', zh: INTRO_ZH, para: true, noAlign: true },
  { en: 'Body 1', zh: 'Body 1', label: true, noAlign: true, para: true },
  ...splitEnglishSentences(BODY_EN).map((en, k) => ({ en, zh: '', ...(k ? {} : { para: true }) })),
  { en: '', zh: BODY_ZH, para: true, noAlign: true },
  // 截图 3：两行「--- 」词伙被配成了一条
  { en: 'information overload --- 信息过载', zh: 'sedentary lifestyle --- 久坐不动的生活方式', para: true, recall: true },
  { en: 'increase productivity', zh: '提高生产力', para: true, recall: true },
  { en: 'handy（顺手的） / jot down（随手记下）', zh: '', para: true }
] as any[]
const re = restructureSentences(old)!
const S = re.sentences
ok(S.length === old.length, `行数：并掉两行中文、拆开两行词伙，一减一加（${old.length} → ${S.length}）`)
ok(S[2].en === intro[0] && S[2].zh.startsWith('人们') && S[2].recall && S[2].para && !S[2].noAlign, 'Introduction 第一句配上中文、能默写、起段')
ok(S[4].en === intro[2] && S[4].zh.startsWith('在我看来') && S[5].label, 'Introduction 第三句配上，中文那一行没了')
ok(S.slice(6, 10).every(r => r.recall && r.zh) && S[8].zh === '例如，大学培养医生和工程师。', 'Body 1 四句各配各的')
ok(S[10].en === 'information overload' && S[10].zh === '信息过载' && S[11].en === 'sedentary lifestyle' && S[11].zh === '久坐不动的生活方式' && S[11].recall, '配错的两条「---」词伙拆回两条')
ok(S[12].en === 'increase productivity' && S[13].en === 'handy' && S[14].en === 'jot down' && S[14].zh === '随手记下', '一行两条的拆开，不相干的不动')
ok(recallIndexes(S).has(2) && recallIndexes(S).has(11), '拆出来的都能默写')
ok(restructureSentences(S) === null, '重排过的再跑没有改动')
ok(upgradeSentences(S) === null, '和一行变一行的升级不冲突')

/* ④ 跟着挪 */
const mPurpose = intro[0].indexOf('the purpose')
const art: any = {
  id: 'ch1', title: '母题1', sentences: old,
  marks: [
    { id: 'm1', text: 'the purpose of education', sentIdx: 2, localStart: mPurpose, localEnd: mPurpose + 24, start: 0, end: 0, color: 'sage', createdAt: '' },
    { id: 'm2', text: 'merit', sentIdx: 4, localStart: intro[2].indexOf('merit'), localEnd: intro[2].indexOf('merit') + 5, start: 0, end: 0, color: 'mist', createdAt: '' },
    { id: 'm3', text: 'essential', sentIdx: 7, localStart: old[7].en.indexOf('essential'), localEnd: 0, start: 0, end: 0, color: 'mist', createdAt: '' },
    { id: 'm4', text: 'sedentary', sentIdx: 12, localStart: 0, localEnd: 9, start: 0, end: 0, color: 'sand', createdAt: '' },
    { id: 'm5', text: 'overload', sentIdx: 12, localStart: 12, localEnd: 20, start: 0, end: 0, color: 'sand', createdAt: '' },
    { id: 'm6', text: 'jot', sentIdx: 14, localStart: old[14].en.indexOf('jot'), localEnd: 0, start: 0, end: 0, color: 'sand', createdAt: '' }
  ],
  recallDrafts: { 13: 'increase productivty', 12: 'information overload / sedentary life' },
  chapters: [{ title: '套模板范文', sentenceIndex: 0, level: 2 }, { title: 'Body 1', sentenceIndex: 6, level: 3 }],
  lastChapter: 6,
  makeBank: [{ zh: 'x', en: 'y', uses: [], at: ['ch1:13', 'other:13'] }]
}
const moved = remapArticle(art, S, re.map)
const mk = (id: string) => moved.marks!.find(m => m.id === id)
ok(mk('m1')?.sentIdx === 2 && S[2].en.slice(mk('m1')!.localStart!, mk('m1')!.localEnd!) === 'the purpose of education', '划线：句号没变的原位不动')
ok(mk('m3')?.sentIdx === 6 && S[6].en.slice(mk('m3')!.localStart!, mk('m3')!.localEnd!) === 'essential', '划线：中文行并掉之后的往前挪一句')
ok(mk('m5')?.sentIdx === 10 && S[10].en.slice(mk('m5')!.localStart!, mk('m5')!.localEnd!) === 'overload', '划线：拆开的词伙落到拆出来的那一条')
ok(mk('m4')?.sentIdx === 11 && mk('m4')!.localStart === 0, '划线：位置对不上但原文在拆出来的另一条里，挪过去')
const lost = remapArticle({ ...art, marks: [{ ...art.marks[0], text: 'nowhere', sentIdx: 12 }] }, S, re.map)
ok(!lost.marks!.length, '划线：原文哪里都找不到的丢掉（留着只会划在别的字上）')
ok(mk('m6')?.sentIdx === 14 && S[14].en.slice(mk('m6')!.localStart!, mk('m6')!.localEnd!) === 'jot', '划线：一行两条拆开后落到第二条')
ok(moved.recallDrafts![12] === 'increase productivty' && !moved.recallDrafts![13], '默写草稿跟着句号挪')
ok(moved.chapters![1].sentenceIndex === 5 && moved.lastChapter === 5, '大纲和书签跟着挪')
ok(moved.makeBank![0].at.join() === 'ch1:12,other:13', '题库里指向这一篇的位置挪了，别的章的不动')
ok(remapMakeBankRefs([{ zh: '', en: '', uses: [], at: ['ch1:13'] }], 'ch1', re.map)![0].at[0] === 'ch1:12', '别的章题库里指向这一篇的也挪')
const note = '<div id="note-vocab-section"><p>• <a href="#" class="note-mark-link" data-art="ch1" data-sent-idx="7">essential</a></p><p>• <a href="#" class="note-mark-link" data-art="ch2" data-sent-idx="7">x</a></p><p>• <a href="#" class="note-mark-link" data-sent-idx="13">y</a></p></div>'
const n1 = remapNoteHtml(note, 'ch1', re.map, false)
ok(n1.includes('data-art="ch1" data-sent-idx="6"') && n1.includes('data-art="ch2" data-sent-idx="7"') && n1.includes('data-sent-idx="13">y'), '整本笔记：只挪这一章的词条')
ok(remapNoteHtml(note, 'ch1', re.map, true).includes('data-sent-idx="12">y'), '这一篇自己的笔记：没写 data-art 的也挪')
ok(remapKey('ch1:6', 'ch1', re.map) === 'ch1:5' && remapKey('ch1:-1', 'ch1', re.map) === 'ch1:-1' && remapKey('ch2:6', 'ch1', re.map) === 'ch2:6', '造句勾的小标题键跟着挪')

console.log(fail ? `\n${fail} 项失败` : '\n全部通过')
process.exit(fail ? 1 : 0)

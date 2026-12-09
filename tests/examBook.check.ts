/**
 * 整本真题拆分的回归用例（版面拼行、骨架、听力原文、答案表、AI 整理结果的校验、对答案）。
 * 用例里的文字是自编的，只模仿书的版面。运行：npm run test:exam
 */
import { layoutPageLines, type PdfItem } from '../shared/core/pdfLayout.ts'
import { parseDictation, supplementKind, parseAnswerLines } from '../shared/core/examBook.ts'
import { parseExamPaper } from '../shared/core/examPaper.ts'
import { headOf, sortSetChapters } from '../shared/core/examBook.ts'
import { IMG_MARK } from '../shared/core/docxRead.ts'
import { chapterGroup, essaysOf, addEssay, switchEssay, removeEssay } from '../shared/core/examBook.ts'
import { splitExamBook, partToExam, partTitle, bookTag, cleanScript, parseKeyLines, unfoldColumns, applyTidy, answerMatches, passageSentences, figurePages } from '../shared/core/examBook.ts'

let fail = 0
function ok(cond: unknown, msg: string) {
  if (!cond) { fail++; console.log('✗', msg) } else console.log('✓', msg)
}

/* ① 版面：同一行的说话人和台词、两列选项、页码 */
const it = (str: string, x: number, y: number): PdfItem => ({ str, x, y, w: str.length * 5, h: 10 })
const lines = layoutPageLines([
  it('Good morning, library desk.', 80, 700), it('R:', 40, 700),
  it('I would like to join, please.', 80, 686), it('W:', 40, 686),
  it('A', 40, 650), it('a red card', 60, 650), it('C', 300, 650), it('a blue card', 320, 650),
  it('B', 40, 636), it('a green card', 60, 636), it('D', 300, 636), it('a white card', 320, 636),
  it('12', 280, 40)
])
ok(lines[0] === 'R: Good morning, library desk.' && lines[1] === 'W: I would like to join, please.', '说话人和台词在同一行')
ok(lines.includes('A a red card\tC a blue card') && !lines.includes('12'), '两列选项保留分栏，页码去掉')
ok(unfoldColumns(['A a red card\tC a blue card', 'B a green card\tD a white card']).join('|') === 'A a red card|B a green card|C a blue card|D a white card', '两列选项按 A B C D 展开')

/* ② 骨架：目录里的 Test 1 不算；听力原文、答案、范文归到对应模块 */
const P = (s: string) => s.split('\n')
const pages: string[][] = [
  P('Contents\nTest 1\t10\nAudioscripts\t96\nListening and Reading answer keys\t119'),
  P('Test 1\nLISTENING\nPART 1 Questions 1–4\nComplete the notes below.\nWrite ONE WORD ONLY for each answer.\nLibrary card\n• colour of card: 1\n• bring a 2\tfor proof\n10\t→ p. 30\nPART 2 Questions 5–6\nQuestions 5 and 6\nChoose TWO letters, A–E.\nWhich TWO rooms are closed?\nA the hall\tD the lab\nB the gym\tE the cafe\nC the studio'),
  P('Test 1\nREADING\nREADING PASSAGE 1\nYou should spend about 20 minutes on Questions 1–3, which are based on Reading Passage 1 below.\nThe paper mill\nPaper was made by hand in the valley for three hundred years before the mill arrived.\nThe mill changed the village quickly, and most families found work there within a decade of opening.\nQuestions 1–3\nDo the following statements agree with the information given in Reading Passage 1?\nTRUE if the statement agrees with the information\nFALSE if the statement contradicts the information\nNOT GIVEN if there is no information on this\n1 Paper was made by machine before the mill.\n2 The mill opened in winter.\n3 Most families worked at the mill.\nWRITING\nWRITING TASK 2\nYou should spend about 40 minutes on this task.\nSome people think libraries are no longer needed. Discuss.\nWrite at least 250 words.\nSPEAKING\nPART 1\nDo you use a library?'),
  P('Audioscripts\nTEST 1\nPART 1\nanna:\tHello, I would like a library card.\nben:\tOf course. The standard card is green\tQ1\n\tand you need to bring a photo.\tQ2\nPART 2\nWelcome to the centre. The hall and the\tQ5&6\nlab are closed this week.'),
  P('Listening and Reading answer keys\nTEST 1\nLISTENING\nPart 1, Questions 1–4\tPart 2, Questions 5–6\n1 green\t5&6 IN EITHER ORDER\n2 photo\tA\n3 (a) pen\tD\n4 10 / ten\nREADING\nReading Passage 1, Questions 1–3\n1 FALSE\n2 NOT GIVEN\n3 TRUE\nIf you score …\n11 years of practice may be needed.'),
  P('Sample Writing answers\nTEST 1, WRITING TASK 2\nThis is an answer written by a candidate who achieved a Band 6.0 score.\n' + Array(14).fill('Libraries still matter to many people because they offer a quiet place.').join('\n') + '\nHere is the examiner’s comment:\nThe response is clear.')
]
const sk = splitExamBook(pages)!
ok(sk && sk.tests === 1 && sk.parts.map(p => partTitle(p)).join('|') === 'Test 1 听力 Part 1|Test 1 听力 Part 2|Test 1 阅读 Passage 1|Test 1 写作 Task 2|Test 1 口语', '拆出听力两段、阅读、写作、口语')
const [l1, l2, r1, w2] = sk.parts
ok(l1.script?.join('|') === 'Anna: Hello, I would like a library card.|Ben: Of course. The standard card is green and you need to bring a photo.', '听力原文：续行接回，Q 标记去掉，说话人首字母大写')
ok(l1.answers?.[1] === 'green' && l1.answers?.[3] === '(a) pen' && l1.answers?.[4] === '10 / ten', '答案归到 Part 1')
ok(l2.answers?.[5] === 'A,D' && l2.answers?.[6] === 'A,D', '「5&6 IN EITHER ORDER」记成两题同一组答案')
ok(r1.answers?.[1] === 'FALSE' && r1.answers?.[3] === 'TRUE' && !r1.answers?.[11], '阅读答案按题号范围取；评分说明里的数字不算题号')
ok(!l1.lines.some(l => /p\. 30/.test(l)), '页脚的页码指引去掉')
ok((w2.sample?.length || 0) >= 2 && /Band 6\.0/.test(w2.sample![0]), '书后范文归到写作题')

const e1 = partToExam(l1)
ok(e1.type === 'listening' && e1.groups.length === 1 && e1.groups[0].from === 1 && e1.groups[0].to === 4 && e1.groups[0].kind === 'fill', 'Part 1 没有题组标题时按标题行的题号范围补')
ok(e1.passage.startsWith('Anna: Hello') && e1.answerKey?.[2] === 'photo' && e1.src === 'book', '听力：原文作正文，带答案')
const er = partToExam(r1)
ok(er.passageTitle === 'The paper mill' && /three hundred years/.test(er.passage) && er.groups[0]?.kind === 'tfng' && er.groups[0].items.length === 3, '阅读：标题、正文、判断题')
const ew = partToExam(w2)
ok(ew.type === 'writing' && ew.prompt?.some(l => /libraries are no longer needed/.test(l)) && /Band 6\.0/.test(ew.passage), '写作：题干 + 范文')
ok(bookTag('【17】剑桥雅思17（A类）') === '剑17' && partTitle(l1, '剑17') === '剑17 Test 1 听力 Part 1', '章节名带册号')

/* ③ 听力原文、答案表的其它写法 */
ok(cleanScript(['R = Receptionist', 'R:\tGood evening.\tQ1', 'W:\tI lost my', '\tbag.', 'Note: this is fine']).join('|') === 'R = Receptionist|R: Good evening.|W: I lost my bag. Note: this is fine', '说话人对照独立成行，Note: 不当说话人')
const k = parseKeyLines(['Section 1\tSection 2', '1 A\t3 A', '2A\t4 talk//give a talk', '9\t41\t5 open', '\t6 E\tin'])
ok(k[1] === 'A' && k[2] === 'A' && k[3] === 'A' && k[4] === 'talk//give a talk' && k[5] === 'open' && k[6] === 'E' && k[9] === undefined, '两栏答案表；题号接不上的不收')
const ss = passageSentences('R = Receptionist\n\nR: Good evening. Can I help?\n\nW: Yes')
ok(ss.length === 4 && ss[0].noAlign && ss[1].para && !ss[2].para && ss[3].en === 'W: Yes', '按段分句，对照表不参与对轴')
ok(figurePages({ ...l1, lines: ['1 Which picture?', 'A\tB\tC\tD'], linePages: [7, 7] }).join() === '7', '图片选项的页要配图')

/* ④ AI 整理结果的校验 */
const good = JSON.stringify({ groups: [{ title: 'Questions 1-4', from: 1, to: 4, kind: 'fill', instructions: ['Complete the notes below.'], notesTitle: 'Library card', notes: ['colour of card: {{1}}', 'bring a {{2}} for proof', 'pen: {{3}}', 'fee: £{{4}}'], items: [] }] })
const t1 = applyTidy(e1, l1, '```json\n' + good + '\n```')
ok(!t1.rejected.length && t1.exam.groups[0].notes?.length === 4 && t1.exam.groups[0].section === 'Part 1' && t1.exam.passage === e1.passage, '整理结果采用：空位就位，听力原文不动')
const t2 = applyTidy(e1, l1, JSON.stringify({ groups: [{ from: 1, to: 4, kind: 'fill', notes: ['only {{1}}'], items: [] }] }))
ok(t2.rejected.length === 1 && t2.exam.groups === e1.groups, '题号不全：不采用')
const t3 = applyTidy(er, r1, JSON.stringify({ passage: ['A completely rewritten passage about something else entirely, with new words everywhere.'], groups: [] }))
ok(t3.exam.passage === er.passage && t3.rejected.some(x => x.startsWith('正文')), '正文被改写：不采用')
ok(applyTidy(e1, l1, 'sorry').rejected[0] === '返回的不是 JSON', '不是 JSON：不采用')

/* ⑤ 对答案 */
ok(answerMatches('give a talk', 'talk//give a talk') && answerMatches('Deadlines', '(meeting) deadlines (for essays)') && answerMatches('prescott', 'Prescott (must be correct spelling with capital “P”)'), '多个可接受答案、可选括号、备注')
ok(answerMatches('ten', '10 / ten') && answerMatches('B,D', 'D,B') && !answerMatches('litter', 'dogs') && !answerMatches('', 'A'), '斜杠同位、多选不分先后、答错')

/* ⑦ 扫描版：标题有错字、没有「Test n」、答案表左听力右阅读 */
const hk = (x: string) => { const h = headOf(x); return h ? h.t + ('n' in h ? h.n : '') : '' }
ok(hk('Test1') === 'test1' && hk('T E S T 2') === 'test2' && hk('READlNG PASSAGE 2') === 'passage2' && hk('W RITING TASK 1') === 'task1' && hk('SECTION 2 Questions11-20') === 'sec2', '标题里少空格、多空格、I 认成 l 都认')
ok(!headOf('Reading Passage 1 has seven paragraphs, A-G.') && !headOf('Part 1') && !headOf('Listening') && hk('Listeningand ReadingAnswer Keys') === 'keys' && hk('TEST A, WRITING TASK 1 (GENERAL TRAINING)') === 'general', '正文里提到的、小写的不算标题')
const scan: string[][] = [
  P('Test1\t10\nTapescripts\t130'),
  P('SECTION 1\tQuestions1-2\nComplete the notes.\n1 name of club\n2 day of meeting\nREADlNG PASSAGE 1\nThe old bridge\n' + Array(6).fill('The bridge was built a very long time ago by the people of the town.').join('\n') + '\nQuestions 1-2\n1 The bridge is new.\n2 The bridge is long.\nW RITING TASK 1\nDescribe the chart.\nSPEAKING\nPART 1\nDo you like bridges?'),
  P('SECTION 1\tQuestions1-2\nComplete the form.\n1 surname\n2 street\nREADING PASSAGE 1\nThe new road\n' + Array(6).fill('The road was opened last year and many people now use it every day.').join('\n') + '\nQuestions 1-2\n1 The road is old.\n2 The road is busy.'),
  P('Tapescripts\nSECTION 1\nA:\tWelcome to the chess club.\nSECTION 1\nB:\tCan I take your surname?'),
  P('Listeningand ReadingAnswer Keys\nTEST 1\nLISTENING\t\tACADEMIC READING\nSection 1, Questions 1-2\t\tReading Passage 1, Questions 1-2\n1 chess\t\t1 FALSE\n2 Monday\t\t2 TRUE\nTEST 2\nLISTENING\t\tACADEMIC READING\nSection 1, Questions 1-2\t\tReading Passage 1, Questions 1-2\n1 Brown\t\t1 FALSE\n2 High Street\t\t2 NOT GIVEN')
]
const sc = splitExamBook(scan)!
const at = (t: number, k: string) => sc.parts.find(p => p.test === t && p.kind === k)!
ok(sc && sc.tests === 2 && sc.parts.filter(p => p.test === 1).map(p => p.kind).join() === 'listening,reading,writing,speaking', '没有「Test 2」这一行：听力第 1 段再出现就是下一套；口语的 PART 1 不当听力')
ok(at(1, 'listening').script?.[0] === 'A: Welcome to the chess club.' && at(2, 'listening').script?.[0] === 'B: Can I take your surname?', '听力原文不写 TEST：段号重来就是下一套')
ok(at(1, 'listening').answers?.[1] === 'chess' && at(1, 'reading').answers?.[2] === 'TRUE' && at(2, 'listening').answers?.[2] === 'High Street' && at(2, 'reading').answers?.[2] === 'NOT GIVEN', '答案表左听力右阅读，按栏分开')
ok(!at(1, 'listening').lines.some(l => /chess club/.test(l)), '听力原文不会被当成题目')

/* ⑧ Word：图片记在它所在的模块上；零散导入的章节自动归位 */
const withImg = splitExamBook([[...scan[1].slice(0, 3), IMG_MARK + 'rId7', ...scan[1].slice(3)], scan[2], scan[3], scan[4]])!
ok(withImg.parts[0].figures?.join() === 'rId7' && !withImg.parts[0].lines.some(l => l.includes(IMG_MARK)), '图片标记记到模块上，不当文字')
const order = sortSetChapters([
  { id: 'a', title: '剑5 Test 2 阅读 Passage 1' }, { id: 'x', title: '随笔' }, { id: 'b', title: '剑5 Test 1 口语' },
  { id: 'c', title: '剑5 Test 2 听力 Section 3' }, { id: 'd', title: '剑4 Test 4 写作 Task 1' }, { id: 'e', title: '剑5 Test 1 听力 Section 1' }
])
ok(order.join() === 'd,x,e,b,c,a', '套题章节按 册 → 套 → 模块 → 序号 归位，别的章节不动')

/* ⑨ 在当前这一章上补内容 */
const dict = 'logo  精听听写:  剑雅20 Test 1-Section 1原文纠错 下载音频 结束训练\n 句子列表\n第1句 — 4.32s\n\n\n第2句 — 8.69s\n\n第3句 — 8.15s\n\n句子精听全文精听\n播放一次\n\n速度X1.0\n\n00:00 / 04:39\n显示 / 隐藏原文 显示 / 隐藏译文 快捷键：“空格” 播放/暂停 上一句 下一句 显示原文 显示译文 “shift” 重播\n\nWOMAN: Could you suggest a cafe?\n\n女人：你能推荐一家咖啡馆吗？\n\n2:\nMAN: Try the one by the river. It opens at nine.\n\n男人：试试河边那家。九点开门。\n\n3:\nWOMAN: Thanks.\n\n女人：谢谢。\n'
const dl = parseDictation(dict)
ok(dl?.length === 3 && dl[0].en === 'WOMAN: Could you suggest a cafe?' && dl[0].zh === '女人：你能推荐一家咖啡馆吗？' && dl[1].en.endsWith('It opens at nine.') && dl[2].zh === '女人：谢谢。', '精听页复制的听力原文：界面文字去掉，一句一条带译文，第 1 句没有编号也认')
const qPage = '189****578800:03暂停答题退出练习交卷\n剑雅20Test 1-Section 1\nListen and answer questions 1-10\n00:02 / 08:08\nQuestions 1–4\n\nComplete the table below.\n\nWrite ONE WORD AND/OR A NUMBER for each answer.\n\n收藏本题\n\n题目纠错\n\nName of cafe\tLocation\tReason\nThe Mill\n\nRiver Street\n\nGood for people who like 1\n \n\nThe 2\n is a nice place to sit\n\nCorner House\n\n3\n food\n\nNeed to pay £4\n  deposit\n'
ok(supplementKind(dict) === 'transcript' && supplementKind(qPage) === 'questions' && supplementKind('1 TRUE\n2 FALSE') === 'answers', '认出贴进来的是原文、题目还是答案')
const qp = parseExamPaper(qPage, '剑雅20Test 1-Section 1')
const blanks = (qp?.groups[0]?.notes || []).flat().filter(x => 'blank' in x).map(x => (x as { blank: number }).blank)
ok(qp?.groups.length === 1 && qp.groups[0].kind === 'fill' && blanks.join() === '1,2,3,4', '网站复制的表格填空题：四个空位都在')
const al = parseAnswerLines('答案\n1 TRUE\n2. NOT GIVEN\n第3题：library\n4、 10 / ten\n5 这题考的是细节\n14 B', 1, 7)
ok(al[1] === 'TRUE' && al[2] === 'NOT GIVEN' && al[3] === 'library' && al[4] === '10 / ten' && !al[5] && !al[14], '一行一题的答案；带解析的句子、范围外的题号不收')

/* ⑥ 目录分级、多篇范文 */
const cg2 = chapterGroup('剑雅19Test 1-Passage 1')
ok(cg2?.set === '剑雅19 Test 1' && cg2.kind === 'reading' && cg2.short === '阅读 Passage 1' && cg2.no === 1 && chapterGroup('C19 Test2 Listening Section 4')?.short === '听力 Section 4' && chapterGroup('剑5 Test 3 Task 2')?.kind === 'writing' && chapterGroup('Latest news') === null, '章节名写法宽松：没空格、用横线、不写模块名都认')
const cg = chapterGroup('剑17 Test 1 听力 Part 3')
ok(cg?.set === '剑17 Test 1' && cg.kind === 'listening' && cg.short === '听力 Part 3' && cg.no === 3 && chapterGroup('Test 2 口语')?.no === 0 && chapterGroup('随便一篇文章') === null, '章节名拆成套题 + 模块')
ok(ew.essays?.length === 1 && ew.essays[0].label === 'Band 6.0', '书后范文进范文列表')
let host: any = { sentences: passageSentences(ew.passage).map((s, i) => (i === 1 ? { ...s, zh: '译文' } : s)), marks: [{ id: 'm1' }], rawEnglish: ew.passage, exam: ew }
host = addEssay(host, 'Band 8', 'First para. Second sentence.\nNext para.')
ok(host.exam.essays.length === 2 && host.exam.essayIndex === 1 && host.exam.passageTitle === 'Band 8' && host.sentences.length === 3 && host.sentences[2].para && host.marks.length === 0, '加一篇范文并切过去')
host = switchEssay(host, 0)
ok(host.exam.passageTitle === 'Band 6.0' && host.sentences[1].zh === '译文' && host.marks.length === 1, '切回第一篇：译文、划线原样恢复')
host = addEssay(host, 'Band 8', 'Replaced.')
ok(host.exam.essays.length === 2 && host.rawEnglish === 'Replaced.', '同名范文替换')
host = removeEssay(host, 1)
ok(host.exam.essays.length === 1 && host.exam.essayIndex === 0 && host.sentences[1].zh === '译文', '删掉当前这篇，回到剩下的')
host = removeEssay(host, 0)
ok(host.exam.essays.length === 0 && host.sentences.length === 0 && host.exam.passage === '', '删光')
ok(essaysOf({ ...ew, essays: undefined, passage: 'Old one.', passageTitle: '' }).map(e => e.label).join() === '范文', '老数据的单篇范文补成列表')

console.log(fail ? `\n${fail} 项失败` : '\n全部通过')
if (fail) process.exit(1)

/**
 * 新东方 ieltscat 整页复制：题目页、精听页、两页贴在一起。
 * 运行：node --experimental-strip-types --no-warnings tests/xdfPaste.check.ts
 */
import { parseExamPaper, looksLikeExam } from '../shared/core/examPaper.ts'
import { stripSiteNoise, looksLikeDialogue, titleKey, parseAnswerRun } from '../shared/core/sitePaste.ts'

let fail = 0
const ok = (c: unknown, m: string) => { if (!c) { fail++; console.log('✗', m) } else console.log('✓', m) }

const questions = `精听本文
开始做题
退出
剑雅20 Test 1-Section 1
Listen and answer questions 1-10
00:00 / 08:08
1.0倍速
查看原文
Questions 1–10 Complete the table below.
Write ONE WORD AND/OR A NUMBER for each answer.
收藏本题
题目纠错
Name of restaurant
Location
Reason for recommendation
Other comments
The Junction
Greyson Street, near the station
Good for people who are especially keen on
1
Quite expensive
The
2
is a good place for
a drink
Paloma
In Bow Street next to the cinema
3
food, good for sharing
Staff are very friendly
Need to pay £50 deposit
A limited selection of
4
food on the menu
The
5
At the top of a
6
A famous chef
All the
7
are very good
Only uses
8
ingredients
Set lunch costs £
9
per person
Portions probably of
10
size
1、fish2、roof3、Spanish4、vegetarian5、Audley6、hotel7、reviews8、local9、30|thirty10、average
查看解析`

const transcript = `句子列表
第1句 — 4.32s
第2句 — 8.69s
句子精听
全文精听
显示 / 隐藏原文 显示 / 隐藏译文 快捷键： “空格” 播放/暂停 上一句 下一句 显示原文 显示译文 “shift” 重播
...
WOMAN: I’ ve been meaning to ask you for some advice about restaurants.
女人：我一直想请你推荐一下餐厅。
2: WOMAN: I need to book somewhere to celebrate my sister’ s 30th birthday and I liked the sound of that place you went to for your mum’ s 50th.
女人：我需要预订一个地方庆祝我姐姐的30岁生日，我喜欢你为你妈庆祝50岁生日的那个地方。
3: MAN: The Junction? Yeah, I’ d definitely recommend that for a special occasion. We had a great time there. Everyone really enjoyed it.
男人：The Junction？是的，我绝对推荐那里作为特别的场合。
4: WOMAN: Where is it again? I can’ t remember.
女人：那地方在哪儿来着？我记不清了。
5: MAN: It’ s on Greyson Street, only about a two minute walk from the station.
男人：在Greyson街，离车站大约只有两分钟的步行路程。`

const q = parseExamPaper(questions, '剑雅20Test 1-Section 1')!
ok(looksLikeExam(questions), '题目页认成试题')
ok(q && q.type === 'listening', '认成听力')
ok(q.groups.length === 1 && q.groups[0].kind === 'fill', '一个填空题组')
ok(q.answerKey?.[9] === '30 / thirty' && q.answerKey?.[10] === 'average' && q.answerKey?.[1] === 'fish', '答案栏拆成答案')
const notes = (q.groups[0].notes || []).map(l => l.map(x => 'blank' in x ? `[${x.blank}]` : x.text).join('').trim())
console.log(notes.join('\n'))
ok(notes.some(l => l === 'Good for people who are especially keen on [1]'), '空位接在 keen on 后面')
ok(notes.some(l => l === 'The [2] is a good place for a drink'), 'The 2 is a good place for a drink')
ok(notes.some(l => l === 'Set lunch costs £[9] per person'), '£9')
ok(!q.groups[0].instructions.some(l => /倍速|查看|收藏/.test(l)), '说明里没有网页按钮')

const clean = stripSiteNoise(transcript)
console.log(clean)
ok(!/隐藏|快捷键|第1句|句子精听/.test(clean), '精听页按钮去掉')
ok(/I’ve been/.test(clean) && /can’t/.test(clean), '撇号空格修好')
ok(!/^\d+:/m.test(clean), '句号前缀去掉')
ok(looksLikeDialogue(clean), '认成对话')

const both = parseExamPaper(questions + '\n' + transcript, 'x')!
ok(both.passage.includes('WOMAN: I need to book') && both.groups.length === 1, '两页贴一起：原文 + 题目')
ok(both.passage.includes('女人：我需要预订'), '原文译文保留')
ok(titleKey('剑雅20 Test 1-Section 1') === titleKey('剑雅20Test 1-Section 1'), '标题归一')
const r2 = parseAnswerRun('11、A12、B13、C14、A15&16、B,D17、C18、A19、E20、B')
ok(r2?.[11] === 'A' && r2?.[15] === 'B,D' && r2?.[16] === 'B,D' && r2?.[20] === 'B', '多选「15&16、」答案')
ok(!/句子精听|全文精听/.test(stripSiteNoise('句子精听全文精听')), '「句子精听全文精听」去掉')
const mono = parseExamPaper(`Questions 11–12
Choose the correct letter, A, B or C.
11
Heather says pottery differs from other art forms because
A it lasts longer in the ground.
B it is practised by more people.
C it can be repaired more easily.
12
Archaeologists identify pottery from
A the clay.
B the marks.
C the shape.
Hello and welcome. My name’s Heather McCallum and I’m one of the potters who work here.
Before we go into the workshop, I just want to say a bit about the craft of pottery.
Then we’ll have a look at the equipment, and you can try making a pot of your own.
Like many people, I’m sure you know that pottery as an art form is very old indeed.`, '剑雅20 Test 1-Section 2')!
ok(mono.type === 'listening' && mono.groups[0].items.length === 2 && mono.passage.startsWith('Hello and welcome'), '独白原文贴在题目后面：拆开')
ok(mono.groups[0].items[1].options?.length === 3, '最后一题的选项没被原文吞掉')
if (fail) { console.log(`\n${fail} 项失败`); process.exit(1) } else console.log('\n全部通过')

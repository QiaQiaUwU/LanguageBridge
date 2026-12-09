/** 听写回归：说话人标签不算答案、句尾不被切掉、纯英文录音不被当成双语、漏词不串、缩写算一处 */
import { alignSentencesToTranscript, audioLooksBilingual, type TimedWord } from '../shared/core/forcedAlign.ts'
import { stripSpeaker, speakerLabelOf } from '../shared/core/speakerLabel.ts'
import { alignWords, scoreOps } from '../shared/core/wordAlign.ts'
import { splitForDictation, slotStates, alignLive } from '../shared/core/dictationSplit.ts'
import { stripSiteNoise } from '../shared/core/sitePaste.ts'

let fail = 0
const check = (label: string, ok: boolean, extra = '') => {
  if (!ok) fail++
  console.log(`${ok ? '✓' : '✗'} ${label}${extra ? '：' + extra : ''}`)
}

/* ① 说话人标签 */
check('JAN: 去掉', stripSpeaker('JAN: Oh, hello.') === 'Oh, hello.')
check('Receptionist: 去掉', stripSpeaker('Receptionist: Good morning.') === 'Good morning.')
check('R: 去掉', stripSpeaker('R: Good evening.') === 'Good evening.')
check('小写 peter: 去掉', stripSpeaker('peter: Right.') === 'Right.')
check('Note: 不是说话人', speakerLabelOf('Note: the office closes at 5.') === '')
check('Name: 不是说话人', speakerLabelOf('Name: Jane Smith') === '')
check('句中冒号不动', stripSpeaker('The time is 10:30 now.') === 'The time is 10:30 now.')

/* ② 对轴：识别把人名拼错、标签不在音频里 —— 句尾不被切到下一句 */
const sents = [
  "JAN: Oh, hello. My name's Jan. Are you the right person to talk to about the Buckworth Conservation Group?",
  'MAN: Yes, I am. How can I help?'
]
// 模拟 wav2vec2 贪心解码：每词 0.3 秒，人名识别成乱码，两句之间停 0.6 秒
const spoken1 = "oh hello my name's jan are you the right person to talk to about the buckwath conservaton grub".split(' ')
const spoken2 = 'yes i am how can i help'.split(' ')
const timed: TimedWord[] = []
let t = 1
for (const w of spoken1) { timed.push({ word: w, start: t, end: t + 0.25 }); t += 0.3 }
const end1 = t - 0.05
t += 0.6
const start2 = t
for (const w of spoken2) { timed.push({ word: w, start: t, end: t + 0.25 }); t += 0.3 }
const r = alignSentencesToTranscript(sents, timed, t + 1)
check('第一句一直放到 Group 读完', r[0].end >= end1, `句尾 ${r[0].end}，Group 读完 ${end1.toFixed(2)}`)
check('第二句开头没被削掉', r[1].start <= start2, `第二句从 ${r[1].start} 开始，Yes 在 ${start2.toFixed(2)}`)
check('标签 JAN 不算进词数', r[0].total === 18, String(r[0].total))
check('拼错的人名也算对上（模糊命中）', r[0].matched >= 17, `${r[0].matched}/${r[0].total}`)

/* ③ 纯英文录音（句间停顿很短）不是双语；真双语（每句后面一段差不多长的中文）是 */
const mono = Array.from({ length: 8 }, (_, k) => ({ start: k * 4, end: k * 4 + 4, matched: 5, total: 5, speechStart: k * 4 + 0.2, speechEnd: k * 4 + 3.6 }))
check('纯英文录音不当双语', !audioLooksBilingual(mono))
const bi = Array.from({ length: 8 }, (_, k) => ({ start: k * 8, end: k * 8 + 8, matched: 5, total: 5, speechStart: k * 8 + 0.2, speechEnd: k * 8 + 3.6 }))
check('真双语录音认得出', audioLooksBilingual(bi))

/* ④ 判分：漏一个词只扣这个词，不会整句都对不上 */
const orig = "Oh hello. My name's Jan. Are you the right person to talk to about the Buckworth Conservation Group?"
const ops = alignWords(orig, "oh hello my name's jan are you right person to talk about the buckworth conservation group")
check('漏两个词：其余都对上', ops.filter(o => o.kind === 'ok').length === 16 && ops.filter(o => o.kind === 'miss').length === 2, String(scoreOps(ops)))
const ops2 = alignWords(orig, "oh hello my name is jan are you the right person to talk to about the buckworth conservation group")
check("name is 写成全称算一处", ops2.filter(o => o.kind !== 'ok').length === 1 && ops2.every(o => o.kind !== 'extra'), String(scoreOps(ops2)))

/* ⑤ 切短句：一段话里的几句分开，长句在逗号 / 连接词处切，词范围首尾相接 */
const sp = splitForDictation("But please note if there are more than nine people on either side of the boat, we'll move some of you over, otherwise all eighteen of us will end up in the sea!")
check('长句切成几段', sp.length >= 2, sp.map(p => p.text).join(' | '))
check('每段不超过 16 个词', sp.every(p => p.w1 - p.w0 <= 16))
check('词范围首尾相接', sp.every((p, k) => k === 0 || p.w0 === sp[k - 1].w1))
check('短句不切', splitForDictation("Yes, I'm Peter. I'm the secretary.").length === 1)
const sp2 = splitForDictation('It wasn\u2019t until the development of a reliable electric motor and a means of transferring power from the generator to a moving train that the world\u2019s first deep-level electric railway became possible')
check('不把「from / the generator」这种意群拆开', !sp2.some(p => /from$/.test(p.text)), sp2.map(p => p.text).join(' | '))

/* ⑥ 对轴记下每个词的时间：切出来的段按词截音频 */
check('每句都有词级时间', r.every(x => x.words && x.words.length === x.total * 2))
const w = r[0].words!
check('词级时间单调、落在句子区间里', w.every((x, k) => k === 0 || x >= w[k - 1] - 0.001) && w[0] >= r[0].start && w[w.length - 1] <= r[0].end + 0.001)

/* ⑦ 网页横幅不进正文（停服通知、账号计时条，以及它们被翻成英文的样子） */
const noisy = ['雅思备考焕新出发，新东方在线雅思站陪你继续练！', '本平台将于 2026 年 11 月 30 日停止登录，后续练习及模考请前往新东方在线雅思站ielts.koolearn.com。',
  '立即前往雅思站', '189****578800:52暂停答题退出练习交卷',
  'This platform will stop allowing logins on November 30, 2026.', 'In the first half of the 1800s, London grew.'].join('\n')
check('横幅、账号计时条去掉，正文留着', stripSiteNoise(noisy) === 'In the first half of the 1800s, London grew.', JSON.stringify(stripSiteNoise(noisy)))

/* ⑧ 空位：漏写一个词，后面写对的不跟着错开变红 */
const tgt = 'are you the right person to talk to'
const typedLive = 'are you right person to '
const st = slotStates(alignLive(tgt, typedLive), typedLive, true, false)
check('漏写的 the 标红', st[2].state === 'bad', JSON.stringify(st[2]))
check('后面写对的 right / person 是绿的', st[3].state === 'ok' && st[3].typed === 'right' && st[4].state === 'ok', JSON.stringify(st.slice(3, 5)))
check('还没写到的不标红', st[6].state === '' && st[7].state === '', JSON.stringify(st.slice(6)))
const typing = 'are you the rig'
const st2 = slotStates(alignLive(tgt, typing), typing, true, false)
check('正在打的词显示在它的空位上、不判错', st2[3].state === '' && st2[3].typed === 'rig', JSON.stringify(st2[3]))
check('空位个数等于原文词数', st.length === tgt.split(' ').length)
const done = 'are you right person to talk to'
const st3 = slotStates(alignWords(tgt, done), done, true, true)
check('判完：只有漏写的 the 是红的', st3.filter(x => x.state === 'bad').length === 1 && st3[2].state === 'bad', JSON.stringify(st3.map(x => x.state)))

/* ⑨ 英式 / 美式拼写都算对；真拼错的照样算拼错 */
for (const [a, b] of [['colour', 'color'], ['organised', 'organized'], ['centre', 'center'], ['travelled', 'traveled'], ['programme', 'program']]) {
  check(`${b} 当 ${a} 算对`, alignWords(a, b)[0].kind === 'ok')
}
for (const [a, b] of [['four', 'for'], ['promise', 'promize'], ['secretary', 'scretary']]) {
  check(`${b} 不当 ${a} 算对`, alignWords(a, b)[0].kind !== 'ok')
}

console.log(fail ? `\n✗ ${fail} 项失败` : '\n✓ 全部通过')
if (fail) process.exit(1)

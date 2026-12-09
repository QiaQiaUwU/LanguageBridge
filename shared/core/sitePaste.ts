/**
 * 从做题网站（新东方 ieltscat 等）整页复制下来的文字，去掉页面上的按钮、播放器、快捷键说明。
 *
 * 这些字不是材料内容，混进来之后：
 *  - 被分句器当成某一句的「译文」（灰字一行「显示 / 隐藏原文 显示 / 隐藏译文 快捷键…」）
 *  - 被题目解析当成说明或选项（「1.0倍速」「查看原文」「收藏本题」）
 * 规则只认这些固定的界面文字，正文里正常出现的词不会被误删。
 */

/** 整行都是界面文字 */
const NOISE_LINE: RegExp[] = [
  /^(收藏本题|题目纠错|查看解析|查看原文|查看答案|精听本文|开始做题|退出|退出练习|交卷|提交|上一题|下一题|暂停答题)$/,
  /^(句子列表|句子精听|全文精听|播放一次|循环播放|原文纠错|下载音频|结束训练|从该页面下载\s*音频)$/,
  /^(显示\s*\/\s*隐藏(原文|译文)|快捷键[:：]?|“?空格”?|播放\s*\/\s*暂停|上一句|下一句|显示原文|显示译文|“?shift”?|重播)$/i,
  /^第\s*\d+\s*句\s*[—–-]+\s*[\d.]+\s*s$/,          // 第1句 — 4.32s
  /^\d{1,2}:\d{2}\s*\/\s*\d{1,2}:\d{2}$/,            // 00:00 / 08:08
  /^(速度\s*[xX×]\s*)?[\d.]+\s*倍速$|^速度\s*[xX×]\s*[\d.]+$/,
  /^精听听写[:：]?$/,
  /^[.。…·]{2,}$/,                                    // 正在播放那一句前面的「...」
  // 做题网站的停服 / 迁移公告（新东方「本平台将于 … 停止登录 … 请提前导出」）：整行都是公告
  /^[\u4e00-\u9fff][^\n]*(停止登录|停止服务|模考记录|学习数据)[^\n]*(导出|迁移|前往|koolearn)/i
]

/**
 * 公告夹在一行中间时（复制时和标题挤成一行）：从一个汉字开始、到句号结束的那一截。
 * 只认这几个固定词，正文里的中文译文不会被误删。
 */
const NOTICE_INLINE = /(?:^|(?<=[\s。]))[\u4e00-\u9fff][^。\n]*?(?:停止登录|停止服务|koolearn\.com|模考记录|学习数据|提前导出)[^。\n]*。?/gi

/** 一行里夹着的界面文字片段（复制时常被挤到同一行） */
const NOISE_INLINE: RegExp[] = [
  /显示\s*\/\s*隐藏原文/g,
  /显示\s*\/\s*隐藏译文/g,
  /快捷键[:：]\s*/g,
  /[“"]空格[”"]\s*播放\s*\/\s*暂停/g,
  /上一句\s*下一句/g,
  /显示原文\s*显示译文/g,
  /[“"]shift[”"]\s*重播/gi,
  /[\d.]+\s*倍速/g,
  /查看原文|收藏本题|题目纠错|查看解析/g,
  /句子精听|全文精听|播放一次|循环播放|原文纠错|下载音频|结束训练|精听本文|开始做题/g,
  /速度\s*[xX×]\s*[\d.]+/g
]

const CJK = /[\u4e00-\u9fff]/

export function stripSiteNoise(raw: string): string {
  const out: string[] = []
  for (let line of String(raw || '').replace(/\r\n?/g, '\n').split('\n')) {
    let t = line.replace(/\u00a0/g, ' ').trim()
    if (!t) { out.push(''); continue }
    if (NOISE_LINE.some(r => r.test(t))) continue
    t = t.replace(NOTICE_INLINE, ' ')
    for (const r of NOISE_INLINE) t = t.replace(r, ' ')
    t = t.replace(/\s{2,}/g, ' ').trim()
    if (!t) continue
    // 精听页每句前面的序号「2:」「15：」
    t = t.replace(/^\d{1,3}\s*[:：]\s+(?=[A-Za-z\u4e00-\u9fff])/, '')
    // 网页字体把撇号排成「I’ ve」「can’ t」
    t = t.replace(/([A-Za-z])\s*([’'])\s+(ve|t|s|d|ll|re|m)\b/g, '$1$2$3')
    // 只剩中文标点、空格的残渣
    if (!/[A-Za-z0-9]/.test(t) && !CJK.test(t)) continue
    out.push(t)
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

/**
 * 网页答案栏：「1、fish2、roof3、Spanish …10、average」或逐行「1、fish」。
 * 按题号连续往后找，答案里的数字（「9、30|thirty」）不会被当成下一个题号。
 */
export function parseAnswerRun(text: string): Record<number, string> | null {
  const s = text.replace(/\s+/g, ' ').trim()
  // 题号标签：「11、」，多选题常写成「15&16、」「15-16、」
  const TAG = (n: number) => new RegExp(`(?:^|(?<=\\S)|\\s)${n}(?:\\s*[&,，\\-–]\\s*(\\d{1,2}))?\\s*、`, 'g')
  const first = /^(\d{1,2})(?:\s*[&,，\-–]\s*(\d{1,2}))?\s*、/.exec(s)
  if (!first) return null
  let no = Number(first[1])
  let last = Number(first[2] || first[1])
  let pos = first[0].length
  const out: Record<number, string> = {}
  for (;;) {
    const re = TAG(last + 1)
    re.lastIndex = pos
    const m = re.exec(s)
    const val = s.slice(pos, m ? m.index : s.length).trim()
    if (!val) return null
    const v = val.replace(/\s*\|\s*/g, ' / ')
    for (let k = no; k <= last; k++) out[k] = v
    if (!m) break
    no = last + 1
    last = Number(m[1] || no)
    pos = m.index + m[0].length
  }
  return Object.keys(out).length >= 2 ? out : null
}

/** 听力原文的说话人行：WOMAN: / MAN: / JANE: / Receptionist: */
export const SPEAKER_LINE = /^[A-Z][A-Za-z.' ]{0,24}\s*[:：]\s*\S/

/** 一整段都是对话（每行都带说话人），用来认出「只有听力原文」的那一页 */
export function looksLikeDialogue(raw: string): boolean {
  const lines = String(raw || '').split('\n').map(l => l.trim()).filter(l => /[A-Za-z]/.test(l) && !CJK.test(l))
  if (lines.length < 4) return false
  const spk = lines.filter(l => SPEAKER_LINE.test(l) && /^[A-Z]{2,}|^[A-Z][a-z]+\s*:/.test(l))
  // 说话人要重复出现；笔记填空「Area: …」「Habitats: …」每行一个标签，不是对话
  const who = new Set(spk.map(l => l.split(/[:：]/)[0].trim().toLowerCase()))
  return spk.length / lines.length >= 0.5 && who.size <= 6 && who.size * 2 <= spk.length
}

/** 用来认同一套题：去掉空格、标点、大小写（「剑雅20 Test 1」和「剑雅20Test 1」是同一个） */
export function titleKey(t: string): string {
  return String(t || '').toLowerCase().replace(/[\s\u3000·，,.。:：\-—–_()（）【】\[\]]+/g, '')
}

/**
 * 试题页开头挤在一行里的几样东西：试卷名（剑雅19Test 4-Passage 1）、答题说明（Read the text below and answer questions 1-13）。
 * 拆成各占一行，试题解析才认得出标题和说明，不会连同文章标题一起糊进正文第一句。
 */
export const PAPER_NAME = /(?:剑雅|剑桥雅思|剑桥|Cambridge(?:\s*IELTS)?)\s*\d{1,2}\s*(?:Test\s*\d)\s*[-–—]?\s*(?:Passage|Section|Part)\s*\d/i
export const PAPER_INTRO = /(?:Read the text below and answer|You should spend about \d+ minutes on|Listen and answer)\s+questions?\s*\d{1,2}\s*(?:[-–—~]|to|and)\s*\d{1,2}(?:\s*(?:which are\s+)?based on Reading Passage \d(?:\s+below)?)?\.?/i
export function splitPaperPreamble(lines: string[]): string[] {
  const out: string[] = []
  lines.forEach((l, i) => {
    if (i > 6 || l.length < 30) { out.push(l); return }
    let rest = l
    const parts: string[] = []
    const name = new RegExp(PAPER_NAME.source + '\\S*', 'i').exec(rest)
    if (name && name.index === 0) { parts.push(name[0]); rest = rest.slice(name[0].length).trim() }
    const intro = PAPER_INTRO.exec(rest)
    if (intro && intro.index === 0) { parts.push(intro[0]); rest = rest.slice(intro[0].length).trim() }
    if (parts.length) { out.push(...parts); if (rest) out.push(rest) } else out.push(l)
  })
  return out
}

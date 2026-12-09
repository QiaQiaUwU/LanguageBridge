/**
 * 题库体检：把导出的题库包（manifest.json + articles/*.json）里每一篇按当前规则重新解析，查结构上的毛病。
 *
 * 用法：node --experimental-strip-types --no-warnings scripts/exam-audit.mts <题库包解压目录> [--stored] [--only 关键字] [--show]
 *   --stored  查包里存着的结构（不重新解析）
 *   --show    每篇都打出题组摘要
 *
 * 查的东西：题号漏了 / 重叠、题型没认出来、选择题没选项、配对题没选项表、填空没空位、
 * 阅读正文太短或混进了题目、听力没原文。
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseExamPaper, examGroups, missingBlanks, type ExamPaper, type ExamGroup } from '../shared/core/examPaper.ts'

const args = process.argv.slice(2)
const dir = args.find(a => !a.startsWith('--')) || '.'
const stored = args.includes('--stored')
const show = args.includes('--show')
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : ''

const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))

/** 按标题推这一篇该有的题号范围 */
function expectedRange(title: string): [number, number] | null {
  const s = /Section\s*(\d)/i.exec(title)
  if (s) { const n = +s[1]; return [n * 10 - 9, n * 10] }
  const p = /Passage\s*(\d)/i.exec(title)
  if (p) return ([[1, 13], [14, 26], [27, 40]] as [number, number][])[+p[1] - 1] || null
  return null
}

function slotsOf(g: ExamGroup): Set<number> {
  const out = new Set<number>()
  const multi = !g.items.length && !!g.choices?.length && g.kind !== 'fill'
  if (multi) for (let n = g.from; n <= g.to; n++) out.add(n)
  for (const it of g.items) out.add(it.no)
  for (const l of g.notes || []) for (const s of l) if ('blank' in s) out.add(s.blank)
  g.table?.rows?.forEach(r => r.forEach(c => c.forEach(line => line.forEach(s => { if ('blank' in s) out.add(s.blank) }))))
  return out
}

/** 原文里这道题的题干后面紧跟着有没有 A. 选项：没有就是源数据本来就缺（网页上是图片 / 控件） */
function rawHasOptions(raw: string, stem: string): boolean {
  const at = raw.indexOf(stem.slice(0, 40))
  if (at < 0) return true
  return /^\s*A[.\s]/.test(raw.slice(at + stem.length, at + stem.length + 80).replace(/^[^\n]*\n/, ''))
}

function audit(exam: ExamPaper | null, title: string, sentences: number, raw = ''): string[] {
  const out: string[] = []
  if (!exam) return [/Questions?\s*\d/.test(raw) ? '认不出是试题' : '〔源数据缺〕只有听力原文，没有题目']
  const groups = examGroups(exam)
  const want = expectedRange(title)
  const have: number[] = []
  for (const g of groups) for (let n = g.from; n <= g.to; n++) have.push(n)
  const dup = have.filter((n, i) => have.indexOf(n) !== i)
  if (dup.length) out.push(`题号重复：${[...new Set(dup)].join(',')}`)
  if (want) {
    const miss: number[] = []
    for (let n = want[0]; n <= want[1]; n++) if (!have.includes(n)) miss.push(n)
    if (miss.length) out.push(`缺题组：${miss.join(',')}`)
    const extra = have.filter(n => n < want[0] || n > want[1])
    if (extra.length) out.push(`题号超出范围：${[...new Set(extra)].join(',')}`)
  }
  for (const g of groups) {
    const tag = `[${g.from}-${g.to} ${g.sub || g.kind}]`
    if (!g.sub || g.sub === 'other') out.push(`${tag} 题型没认出来：${(g.instructions[0] || '').slice(0, 60)}`)
    const slots = slotsOf(g)
    const lack: number[] = []
    for (let n = g.from; n <= g.to; n++) if (!slots.has(n)) lack.push(n)
    if (lack.length) out.push(`${tag} 没有作答位置：${lack.join(',')}`)
    if (g.boxMissing) out.push(`${tag} 〔源数据缺〕选项表没复制下来，已按说明给字母`)
    if (g.sub === 'mcq') for (const it of g.items) {
      if ((it.options?.length || 0) < 3) out.push(raw && !rawHasOptions(raw, it.text) ? `${tag} 〔源数据缺〕第${it.no}题选项` : `${tag} 第${it.no}题选项只有 ${it.options?.length || 0} 个`)
      if (!it.text.trim()) out.push(`${tag} 第${it.no}题没有题干`)
    }
    if (g.sub === 'mcq-multi' && !g.boxMissing && (g.choices?.length || 0) < 4) out.push(`${tag} 多选的选项表只有 ${g.choices?.length || 0} 个`)
    if ((g.sub === 'match' || g.sub === 'endings' || g.sub === 'headings') && !g.choices?.length && !g.letters?.length) out.push(`${tag} 配对题没有选项表`)
    if (g.sub === 'match-info' && !g.letters?.length && !g.choices?.length) out.push(`${tag} 段落配对没有字母`)
    if (g.sub === 'label' && !g.choices?.length && !g.letters?.length) out.push(`${tag} 地图题没有字母`)
    if (g.sub === 'summary-box' && !g.choices?.length && !g.letters?.length) out.push(`${tag} 选词填空没有词框`)
    for (const it of g.items) {
      if (/\b(Questions?\s+\d|Choose|Write the correct letter)\b/.test(it.text) && g.sub !== 'mcq-multi') out.push(`${tag} 第${it.no}题题干里混进了说明：${it.text.slice(0, 50)}`)
      if (it.text.length > 260) out.push(`${tag} 第${it.no}题题干过长（${it.text.length}）：${it.text.slice(0, 50)}…`)
      for (const o of it.options || []) if (o.text.length > 200) out.push(`${tag} 第${it.no}题选项 ${o.key} 过长：${o.text.slice(0, 40)}…`)
    }
    for (const c of g.choices || []) if (c.text.length > 160) out.push(`${tag} 选项 ${c.key} 过长：${c.text.slice(0, 40)}…`)
    for (const l of g.notes || []) {
      const t = l.map(s => ('blank' in s ? `[${s.blank}]` : s.text)).join('')
      if (/[\u4e00-\u9fff]/.test(t)) out.push(`${tag} 笔记里混进中文：${t.slice(0, 40)}`)
    }
    for (const l of g.instructions) if (/[\u4e00-\u9fff]/.test(l)) out.push(`${tag} 说明里混进中文：${l.slice(0, 40)}`)
  }
  const mb = missingBlanks(exam)
  if (mb.length) out.push(`填空题没找到空位：${mb.join(',')}`)
  if (exam.type === 'reading') {
    const words = (exam.passage.match(/[A-Za-z]+/g) || []).length
    if (words < 500) out.push(`阅读正文只有 ${words} 词`)
    if (/\bQuestions?\s+\d{1,2}\s*[–-]\s*\d{1,2}\b/.test(exam.passage)) out.push('正文里混进了题组标题')
    if (!exam.passageTitle) out.push('没认出文章标题')
  }
  if (exam.type === 'listening' && !sentences && !exam.passage.trim()) out.push('听力没有原文')
  if (/Passage/i.test(title) && exam.type !== 'reading') out.push(`题型认成了 ${exam.type}`)
  if (/Section/i.test(title) && exam.type !== 'listening') out.push(`题型认成了 ${exam.type}`)
  return out
}

let bad = 0
let total = 0
const tally = new Map<string, number>()
for (const e of manifest.articles) {
  if (only && !e.title.includes(only)) continue
  const art = JSON.parse(readFileSync(join(dir, e.file), 'utf8'))
  total++
  let exam: ExamPaper | null
  if (stored) exam = art.exam || null
  else if (art.exam?.src === 'book') exam = art.exam
  else exam = art.rawEnglish ? parseExamPaper(art.rawEnglish, art.title) : null
  const sentences = stored || art.exam?.src === 'book' ? (art.sentences?.length || 0) : (exam?.passage ? 1 : 0)
  const issues = audit(exam, art.title, sentences, art.rawEnglish || '')
  if (show && exam) console.log(`· ${art.title}  ${exam.type}  ${exam.groups.map(g => `${g.from}-${g.to}:${g.sub}`).join(' ')}  标题「${exam.passageTitle}」`)
  if (!issues.length) continue
  bad++
  console.log(`\n■ ${art.title}（${e.file}）${art.exam?.src === 'book' ? ' [书]' : ''}`)
  for (const x of issues) {
    console.log('   - ' + x)
    const k = x.replace(/第\d+题选项$/, '第N题选项').replace(/^\[[^\]]+\]\s*/, '').replace(/[：:].*$/, '').replace(/\d+/g, 'N')
    tally.set(k, (tally.get(k) || 0) + 1)
  }
}
console.log(`\n共 ${total} 篇，有问题的 ${bad} 篇`)
for (const [k, n] of [...tally].sort((a, b) => b[1] - a[1])) console.log(`  ${String(n).padStart(3)}  ${k}`)

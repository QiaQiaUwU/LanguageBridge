/**
 * 表格填空（Complete the table below）按表格显示。
 *
 * 网页整页复制下来的表格，单元格是一格一行：表头挤成一行
 * 「Name of restaurant Location Reason for recommendation Other comments」，下面每格各占一行，
 * 一格里还可能有两三行（「Quite expensive」「The 2 ___ is a good place for a drink」都在 Other comments 这格）。
 * 解析器只看得到一行一行的字，分不出哪几行是同一格、表头哪里断开 —— 这件事规则做不了，交给模型：
 * 只让它把「第几行」分到「第几行第几列」，不让它改写任何文字，空位、答案、翻译都还挂在原来的笔记行上。
 *
 * 另一种来源：AI 整理 PDF 时按提示词把表格一行写成「列1 | 列2 {{7}} | 列3」，这种直接按竖线切，不用再问模型。
 */
import type { ExamGroup, NoteSeg } from './examPaper.ts'

export interface ExamTable {
  /** 表头各列 */
  head: string[]
  /** 表格上方的标题（notesTitle 整个是表头时没有） */
  title?: string
  /** 当表头用掉的笔记行（表头写在笔记第一行而不是 notesTitle 时） */
  headLines?: number[]
  /** rows[行][列] = 这一格是笔记的第几行（可以几行，也可以空） */
  rows: number[][][]
  /** 整理时笔记有几行：对不上（笔记被改过）就不用这张表 */
  n: number
}

/** 显示用：每一格是几行笔记 */
export interface ShownTable {
  title: string
  head: string[]
  rows: NoteSeg[][][][]
  /** notesTitle 整个是表头：上方不再单独显示 notesTitle */
  titleIsHead: boolean
}

const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** 题组是不是表格填空 */
export function isTableGroup(g: ExamGroup): boolean {
  if (g.kind !== 'fill' || !g.notes?.length) return false
  return /\btable\b/i.test([g.title, ...(g.instructions || [])].join(' '))
}

/** 笔记一行按竖线切成几格（空位不会跨格） */
function splitPipes(line: NoteSeg[]): NoteSeg[][] {
  const cells: NoteSeg[][] = [[]]
  for (const s of line) {
    if ('blank' in s) { cells[cells.length - 1].push(s); continue }
    const parts = s.text.split('|')
    parts.forEach((p, k) => {
      if (k > 0) cells.push([])
      if (p.trim()) cells[cells.length - 1].push({ text: p.trim() })
    })
  }
  return cells
}

/** 「列1 | 列2 {{7}} | 列3」这种一行一行的表 */
function pipeTable(g: ExamGroup): ShownTable | null {
  const lines = g.notes || []
  const piped = lines.filter(l => l.some(s => 'text' in s && s.text.includes('|')))
  if (lines.length < 2 || piped.length < lines.length * 0.6) return null
  const titlePiped = (g.notesTitle || '').includes('|')
  const head = titlePiped ? g.notesTitle!.split('|').map(x => x.trim()).filter(Boolean) : []
  const rows = lines.map(l => splitPipes(l).map(cell => (cell.length ? [cell] : [])))
  const cols = Math.max(head.length, ...rows.map(r => r.length))
  for (const r of rows) while (r.length < cols) r.push([])
  return { title: titlePiped ? '' : g.notesTitle || '', head, rows, titleIsHead: titlePiped }
}

/** 这个题组按表格显示的样子；不是表格、或者整理过的表对不上现在的笔记，返回 null */
export function examTableOf(g: ExamGroup): ShownTable | null {
  const notes = g.notes || []
  const t = g.table
  if (t && t.n === notes.length && t.head.length && t.rows.length) {
    return {
      title: t.title || '',
      head: t.head,
      rows: t.rows.map(r => t.head.map((_, c) => (r[c] || []).filter(i => notes[i]).map(i => notes[i]))),
      titleIsHead: !t.title
    }
  }
  return pipeTable(g)
}

/** 表头的中文：整句翻译按空格切开，段数正好等于列数才用 */
export function splitHeadZh(zh: string, cols: number): string[] {
  const parts = String(zh || '').trim().split(/[\s　|｜/、]+/).filter(Boolean)
  return parts.length === cols ? parts : []
}

const lineText = (line: NoteSeg[]) => line.map(s => ('blank' in s ? `[${s.blank}]` : s.text)).join('').replace(/\s+/g, ' ').trim()

/** 问模型怎么分格 */
export function tabulatePrompt(g: ExamGroup): string {
  const lines = (g.notes || []).map((l, i) => `${i}: ${lineText(l)}`).join('\n')
  return `下面是雅思「表格填空」题的表格，被网页复制压成了一行一行的字：表头挤在「标题」那一行里，下面每个单元格各占一行或几行（一个格子里可能有好几行），按「从左到右、从上到下」的顺序排列。[数字] 是题目空位。

标题：${g.notesTitle || '（无）'}
${lines}

请还原成表格，只输出 JSON，不要解释、不要代码块：
{"title": "", "head": ["列名1", "列名2"], "headLines": [], "rows": [[[0], [1], [2, 3]], [[4], [], [5]]]}

规则：
1. head 是各列的表头，照抄原文（通常就是把「标题」那一行按列切开；表头如果在下面的某几行里，把那几行的编号放进 headLines，head 照抄那几行）。
2. title：「标题」那一行不是表头、而是表格的名字时，照抄到 title；是表头就留空字符串。
3. rows 是表格的每一行，每行的格子数等于 head 的列数；每个格子是一个编号数组，写这一格由哪几行组成，没有内容的格子写 []。
4. 每个编号（0 到 ${(g.notes || []).length - 1}）在 headLines 和 rows 里一共只出现一次，不能漏，顺序不变。
5. 不改写、不翻译任何文字，只分格子。`
}

/** 模型的回答 → 表；对不上（漏行、重复、列数不齐、表头是编出来的）返回 null */
export function parseTabulate(g: ExamGroup, reply: string): ExamTable | null {
  const notes = g.notes || []
  let data: any
  try {
    const s = String(reply || '').replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim()
    data = JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1))
  } catch { return null }
  const head = Array.isArray(data?.head) ? data.head.map((x: unknown) => String(x ?? '').trim()).filter(Boolean) : []
  if (head.length < 2 || head.length > 8) return null
  const headLines: number[] = Array.isArray(data?.headLines) ? data.headLines.map(Number).filter((n: number) => Number.isInteger(n)) : []
  const rawRows: unknown[] = Array.isArray(data?.rows) ? data.rows : []
  const seen: number[] = [...headLines]
  const rows: number[][][] = []
  for (const r of rawRows) {
    if (!Array.isArray(r) || r.length > head.length) return null
    const row: number[][] = []
    for (let c = 0; c < head.length; c++) {
      const cell = Array.isArray(r[c]) ? (r[c] as unknown[]).map(Number) : r[c] == null ? [] : [Number(r[c])]
      if (cell.some(n => !Number.isInteger(n) || n < 0 || n >= notes.length)) return null
      seen.push(...cell)
      row.push(cell)
    }
    if (row.some(c => c.length)) rows.push(row)
  }
  // 每一行笔记正好用一次
  if (seen.length !== notes.length || new Set(seen).size !== notes.length || !rows.length) return null
  // 表头得是原文里的字：不是从标题里切的、也不是用掉的那几行，就是编的
  const source = norm([g.notesTitle || '', ...headLines.map(i => lineText(notes[i]))].join(' '))
  if (!head.every((h: string) => norm(h) && source.includes(norm(h)))) return null
  const title = String(data?.title || '').trim()
  const out: ExamTable = { head, rows, n: notes.length }
  if (title && norm(g.notesTitle || '').includes(norm(title))) out.title = title
  else if (headLines.length && g.notesTitle) out.title = g.notesTitle
  if (headLines.length) out.headLines = headLines
  return out
}

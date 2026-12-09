/**
 * PDF 一页文字按版面位置拼成行。
 *
 * fileExtract 原来按内容流的顺序拼：同一行里左边的「R:」和右边的台词在流里不相邻，
 * 就成了一串「R: W: R: P:」后面跟一串台词；双栏的选项、答案表也全部错位。
 * 这里只看坐标：
 *  - 基线接近的归为一行，行内按 x 排
 *  - 行内的大空隙是栏间距，用 \t 标出来（左右两栏、选项两列、答案两列）
 *  - 行距明显变大的地方留一个空行，当段落提示
 * 栏怎么读（先左后右，还是一行一行）由上层按内容决定，见 examBook.ts。
 *
 * 纯函数，不依赖 pdfjs，node 里可以直接测。
 */

export interface PdfItem {
  str: string
  /** 左下角坐标（PDF 坐标系，y 向上） */
  x: number
  y: number
  w: number
  h: number
}

interface Row { y: number; h: number; items: PdfItem[] }

/** 单独成段的小标记：题号、选项字母、罗马数字、说话人。它和后面文字之间的空隙不算分栏 */
const LABEL = /^(\(?\d{1,2}[.)]?|[A-Z][.)]?|[ivx]{1,4}[.)]?|[A-Z][A-Za-z]{0,11}:|[•·●▪*\-–])$/

function buildRows(items: PdfItem[]): Row[] {
  // 私有区字符是符号字体里的勾、括号，提出来只是乱码
  const list = items.map(it => ({ ...it, str: it.str.replace(/[\uE000-\uF8FF]/g, '') })).filter(it => it.str && it.str.trim()).slice().sort((a, b) => b.y - a.y || a.x - b.x)
  const rows: Row[] = []
  for (const it of list) {
    const r = rows[rows.length - 1]
    const tol = Math.max(2, Math.min(it.h || 10, r?.h || 10) * 0.45)
    if (r && Math.abs(r.y - it.y) <= tol) {
      r.items.push(it)
      r.h = Math.max(r.h, it.h || 0)
    } else {
      rows.push({ y: it.y, h: it.h || 10, items: [it] })
    }
  }
  for (const r of rows) r.items.sort((a, b) => a.x - b.x)
  return rows
}

/** 一行切成若干段：段内正常空格，段间是大空隙 */
function rowSegments(r: Row): { text: string; x: number; end: number }[] {
  let chars = 0
  let width = 0
  for (const it of r.items) { chars += it.str.length; width += it.w }
  const cw = chars ? Math.max(2.5, width / chars) : (r.h || 10) * 0.5
  const wide = Math.max(cw * 3.2, 12)
  const segs: { text: string; x: number; end: number }[] = []
  let cur: { text: string; x: number; end: number } | null = null
  for (const it of r.items) {
    const s = it.str.replace(/\s+/g, ' ')
    if (!cur) { cur = { text: s.trim(), x: it.x, end: it.x + it.w }; continue }
    const gap = it.x - cur.end
    if (gap > wide) {
      segs.push(cur)
      cur = { text: s.trim(), x: it.x, end: it.x + it.w }
    } else {
      const glue = gap > cw * 0.28 || /^\s/.test(s) || /\s$/.test(cur.text) ? ' ' : ''
      cur.text = (cur.text + glue + s.trim()).replace(/\s+/g, ' ')
      cur.end = Math.max(cur.end, it.x + it.w)
    }
  }
  if (cur) segs.push(cur)
  // 字距拉开的词（P e r c u s s i o n）并回去
  for (const s of segs) s.text = s.text.replace(/\b(?:[A-Za-z] ){3,}[A-Za-z]\b/g, m => (/[a-z]/.test(m) ? m.replace(/ /g, '') : m))
  // 题号、选项字母、说话人和后面的文字并成一段
  const out: typeof segs = []
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i]
    const next = segs[i + 1]
    const numThenLetter = /^\(?\d/.test(s.text) && !!next && /^[A-Z]$/.test(next.text)
    if (next && LABEL.test(s.text) && (!LABEL.test(next.text) || numThenLetter) && next.x - s.end < wide * 5) {
      out.push({ text: `${s.text} ${next.text}`, x: s.x, end: next.end })
      i++
    } else {
      out.push(s)
    }
  }
  return out
}

/**
 * 一组行按原样输出。行距变大处留空行。
 * 栏的位置在整页里是对齐的：右边各栏的起点聚成几列，每一段落在第几列就在前面补几个 \t。
 * 这样「答案表左两栏听力、右两栏阅读」这种版面，同一栏的内容在每一行都是同一个下标。
 */
function emitRows(rows: Row[], lead: number): string[] {
  const segRows = rows.map(rowSegments)
  let leftEdge = Infinity
  const starts: number[] = []
  for (const segs of segRows) {
    leftEdge = Math.min(leftEdge, segs[0].x)
    for (const s of segs.slice(1)) if (!starts.some(x => Math.abs(x - s.x) < 12)) starts.push(s.x)
  }
  starts.sort((a, b) => a - b)
  const colOf = (x: number): number => {
    let best = -1
    let d = 14
    starts.forEach((c, k) => { if (Math.abs(c - x) < d) { d = Math.abs(c - x); best = k } })
    return best < 0 ? -1 : best + 1
  }
  const out: string[] = []
  for (let i = 0; i < rows.length; i++) {
    if (i > 0 && rows[i - 1].y - rows[i].y > lead * 1.55) out.push('')
    const cells: string[] = []
    let prev = -1
    segRows[i].forEach((s, j) => {
      let col = colOf(s.x)
      if (j === 0 && (col < 0 || s.x <= leftEdge + 40)) col = s.x <= leftEdge + 40 ? 0 : col
      if (col < 0 || col <= prev) col = prev + 1
      cells[col] = s.text
      prev = col
    })
    out.push(Array.from(cells, c => c || '').join('\t'))
  }
  return out
}

/**
 * 扫描版常把书的左右两页扫成一张横向的页。横向、并且中线上几乎没有字的，按中线拆成两页。
 */
export function splitSpread(items: PdfItem[], pageW: number, pageH: number): PdfItem[][] {
  if (!(pageW > pageH * 1.15) || items.length < 20) return [items]
  const mid = pageW / 2
  const crossing = items.filter(it => it.x < mid - 6 && it.x + it.w > mid + 6).length
  if (crossing > items.length * 0.03) return [items]
  const left = items.filter(it => it.x + it.w / 2 < mid)
  const right = items.filter(it => it.x + it.w / 2 >= mid)
  return left.length && right.length ? [left, right] : [items]
}

type Span = [number, number]
const GUTTER = 7

/** 这一行在版心里空着的横向区间：词间的大空隙，加上行首之前、行尾之后 */
function freeSpans(r: Row, minX: number, maxX: number): Span[] {
  const out: Span[] = []
  let end = minX
  for (const it of r.items) {
    if (it.x - end >= GUTTER) out.push([end, it.x])
    end = Math.max(end, it.x + it.w)
  }
  if (maxX - end >= GUTTER) out.push([end, maxX])
  return out
}

function intersect(a: Span[], b: Span[]): Span[] {
  const out: Span[] = []
  for (const x of a) for (const y of b) {
    const lo = Math.max(x[0], y[0])
    const hi = Math.min(x[1], y[1])
    if (hi - lo >= GUTTER) out.push([lo, hi])
  }
  return out
}

const median = (xs: number[]) => { const s = xs.slice().sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0 }

/**
 * 一段连续的行是不是左右两栏的正文：有一条贯穿的竖直空带，两边都是成句的文字。
 * 说话人一栏（R: W:）、题号一栏、页边的 Q27 标记、表单的「Name:」一栏都不算 —— 它们得和右边的字留在同一行。
 */
function proseSides(rows: Row[], g: Span): { left: PdfItem[]; right: PdfItem[] } | null {
  const mid = (g[0] + g[1]) / 2
  const left: PdfItem[] = []
  const right: PdfItem[] = []
  const lt: string[] = []
  const rt: string[] = []
  for (const r of rows) {
    const l = r.items.filter(it => it.x + it.w / 2 < mid)
    const rr = r.items.filter(it => it.x + it.w / 2 >= mid)
    if (l.length) { left.push(...l); lt.push(l.map(i => i.str).join(' ')) }
    if (rr.length) { right.push(...rr); rt.push(rr.map(i => i.str).join(' ')) }
  }
  if (lt.length < 6 || rt.length < 6) return null
  if (median(lt.map(t => t.length)) < 14 || median(rt.map(t => t.length)) < 14) return null
  if (lt.join('').length < 200 || rt.join('').length < 200) return null
  if (lt.filter(t => /[:：]$/.test(t.trim())).length > lt.length * 0.4) return null
  // 逐条编号的（答案表、选项两列）不是正文
  const listed = (ts: string[]) => ts.filter(t => /^\(?\d{1,2}\b|^[A-L]\s/.test(t.trim())).length > ts.length * 0.3
  if (listed(lt) || listed(rt)) return null
  return { left, right }
}

/**
 * 一页的行。
 *
 * 左右两栏的正文先读完左栏再读右栏（两栏基线对不齐也不要紧，各栏单独成行）；
 * 其它情况一行一行输出，栏间用 \t，段落间隔是空串。
 */
export function layoutPageLines(items: PdfItem[]): string[] {
  const rows = buildRows(items)
  // 页码：最上或最下一行只有一个 1–3 位数
  const isPageNo = (r?: Row) => !!r && r.items.length <= 3 && /^\d{1,3}$/.test(r.items.map(i => i.str).join('').replace(/\s+/g, ''))
  if (isPageNo(rows[rows.length - 1])) rows.pop()
  if (isPageNo(rows[0])) rows.shift()
  if (!rows.length) return []
  const gaps: number[] = []
  for (let i = 1; i < rows.length; i++) gaps.push(rows[i - 1].y - rows[i].y)
  const lead = median(gaps) || 12
  let minX = Infinity
  let maxX = -Infinity
  for (const r of rows) for (const it of r.items) { minX = Math.min(minX, it.x); maxX = Math.max(maxX, it.x + it.w) }

  const out: string[] = []
  const push = (lines: string[], gapBefore: boolean) => {
    if (gapBefore && out.length && out[out.length - 1] !== '') out.push('')
    out.push(...lines)
  }
  let pending: Row[] = []
  const flush = () => { if (pending.length) { push(emitRows(pending, lead), false); pending = [] } }

  let i = 0
  while (i < rows.length) {
    let cand = freeSpans(rows[i], minX, maxX)
    let j = i + 1
    let best: { end: number; sides: { left: PdfItem[]; right: PdfItem[] } } | null = null
    while (cand.length && j <= rows.length) {
      // 到 j 为止这一段能不能成两栏：取能延伸到最远的那一次
      if (j - i >= 6) {
        for (const g of cand) {
          const sides = proseSides(rows.slice(i, j), g)
          if (sides) { best = { end: j, sides }; break }
        }
      }
      if (j === rows.length) break
      cand = intersect(cand, freeSpans(rows[j], minX, maxX))
      j++
    }
    if (best) {
      flush()
      const gapBefore = i > 0 && rows[i - 1].y - rows[i].y > lead * 1.55
      push(emitRows(buildRows(best.sides.left), lead), gapBefore)
      push(emitRows(buildRows(best.sides.right), lead), true)
      out.push('')
      i = best.end
    } else {
      pending.push(rows[i])
      i++
    }
  }
  flush()
  while (out.length && out[out.length - 1] === '') out.pop()
  return out
}

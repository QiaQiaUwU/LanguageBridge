/**
 * 笔记栏的粘贴和清理。
 *
 * 笔记是 contenteditable，浏览器默认把剪贴板里的 HTML 原样塞进来：
 * 从豆包 / 网页复制的段落带着行内样式（橘色底、固定字号、word-break: break-all），
 * 在笔记里就是一片橘色块、单词在中间断行（「choose fro / m」，2026-11-21 用户截图）；
 * 表格要么被拍平成一串字，要么带着人家的 class 和宽度挤成一团。
 *
 * 这里统一过一遍：
 *   - 纯文本：制表符分隔的几行（从表格软件、AI 对话里复制的表）、Markdown 表格 → 表格；**粗体** → 粗体
 *   - HTML：只留结构（段落、粗体、列表、表格、标题），样式、class、颜色、字号一律去掉
 *   - 已经存进笔记里的旧内容：打开时去掉行内样式、拆掉没意义的 span / font
 */

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** 一行字里的 Markdown 行内格式：**粗体**、`代码`。先转义再套标签 */
export function inlineMd(s: string): string {
  return esc(s)
    .replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
}

function tableHtml(rows: string[][]): string {
  const n = Math.max(...rows.map(r => r.length))
  const pad = (r: string[]) => [...r, ...Array(n - r.length).fill('')]
  const [head, ...body] = rows
  const th = pad(head).map(c => `<th>${inlineMd(c.trim())}</th>`).join('')
  const tr = body.map(r => `<tr>${pad(r).map(c => `<td>${inlineMd(c.trim())}</td>`).join('')}</tr>`).join('')
  return `<div class="note-table"><table><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table></div>`
}

const isMdRow = (l: string) => /^\s*\|.*\|\s*$/.test(l) || (l.includes('|') && l.split('|').length >= 3)
const isMdSep = (l: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(l)
const mdCells = (l: string) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim())

/**
 * 纯文本 → 笔记 HTML。认不出表格、也没有任何格式的普通文字返回 null（交给浏览器默认粘贴）。
 */
export function textToNoteHtml(text: string): string | null {
  const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n')
  const out: string[] = []
  let structured = false
  let i = 0
  while (i < lines.length) {
    const l = lines[i]
    // 制表符分隔：连续两行以上都带 \t
    if (l.includes('\t')) {
      let j = i
      while (j < lines.length && lines[j].includes('\t')) j++
      if (j - i >= 2) {
        out.push(tableHtml(lines.slice(i, j).map(r => r.split('\t'))))
        structured = true
        i = j
        continue
      }
    }
    // Markdown 表格：表头 + 分隔行 + 若干行
    if (isMdRow(l) && i + 1 < lines.length && isMdSep(lines[i + 1])) {
      const rows = [mdCells(l)]
      let j = i + 2
      while (j < lines.length && isMdRow(lines[j])) rows.push(mdCells(lines[j++]))
      out.push(tableHtml(rows))
      structured = true
      i = j
      continue
    }
    const t = l.trim()
    i++
    if (!t) continue
    const h = /^(#{1,4})\s+(.+)$/.exec(t)
    if (h) { out.push(`<h4>${inlineMd(h[2])}</h4>`); structured = true; continue }
    const li = /^(?:[-*•·]|\d{1,2}[.)、])\s+(.+)$/.exec(t)
    if (li) {
      const ordered = /^\d/.test(t)
      const items = [li[1]]
      while (i < lines.length) {
        const m = /^(?:[-*•·]|\d{1,2}[.)、])\s+(.+)$/.exec(lines[i].trim())
        if (!m || /^\d/.test(lines[i].trim()) !== ordered) break
        items.push(m[1]); i++
      }
      const tag = ordered ? 'ol' : 'ul'
      out.push(`<${tag}>${items.map(x => `<li>${inlineMd(x)}</li>`).join('')}</${tag}>`)
      structured = true
      continue
    }
    const p = inlineMd(t)
    if (p !== esc(t)) structured = true
    out.push(`<p>${p}</p>`)
  }
  if (!structured) return null
  return out.join('')
}

/* ------------------------------------------------------------------ */
/* HTML（要浏览器的 DOM；只在页面里调）                                    */
/* ------------------------------------------------------------------ */

const BLOCK = new Set(['P', 'DIV', 'SECTION', 'ARTICLE', 'HEADER', 'FOOTER', 'MAIN', 'ASIDE', 'FIGURE', 'CAPTION'])
const KEEP = new Set(['P', 'BR', 'STRONG', 'EM', 'U', 'S', 'CODE', 'PRE', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'H4',
  'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TD', 'TH', 'SUB', 'SUP'])
const RENAME: Record<string, string> = { B: 'STRONG', I: 'EM', DEL: 'S', STRIKE: 'S', H1: 'H4', H2: 'H4', H3: 'H4', H5: 'H4', H6: 'H4', DT: 'P', DD: 'P' }
const DROP = new Set(['SCRIPT', 'STYLE', 'META', 'LINK', 'TITLE', 'HEAD', 'NOSCRIPT', 'IFRAME', 'OBJECT', 'SVG', 'IMG', 'VIDEO', 'AUDIO', 'CANVAS', 'BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'FORM'])

/** 行内样式里写着粗体的 span（飞书、Google 文档这么存粗体） */
const boldStyle = (el: Element) => /font-weight\s*:\s*(bold|[6-9]00)/i.test(el.getAttribute('style') || '')

function cleanNode(node: Node, doc: Document): Node[] {
  if (node.nodeType === 3) {
    const t = node.textContent || ''
    if (!/\*\*[^*\n]+\*\*/.test(t)) return [doc.createTextNode(t)]
    // 文字里残留的 Markdown 粗体
    const span = doc.createElement('span')
    span.innerHTML = inlineMd(t)
    return Array.from(span.childNodes)
  }
  if (node.nodeType !== 1) return []
  const el = node as Element
  let tag = el.tagName.toUpperCase()
  if (DROP.has(tag)) return []
  const kids = () => Array.from(el.childNodes).flatMap(c => cleanNode(c, doc))
  if (RENAME[tag]) tag = RENAME[tag]
  if (BLOCK.has(tag)) {
    // 里面已经有块级元素的 div 只是个壳，拆掉；只装着文字的当段落
    const inner = kids()
    const hasBlock = inner.some(n => n.nodeType === 1 && /^(P|UL|OL|TABLE|DIV|H4|BLOCKQUOTE|PRE)$/.test((n as Element).tagName))
    if (hasBlock || tag !== 'P' && !inner.some(n => (n.textContent || '').trim())) return inner
    const p = doc.createElement('p')
    p.append(...inner)
    return (p.textContent || '').trim() || p.querySelector('br') ? [p] : []
  }
  if (tag === 'TABLE') {
    const wrap = doc.createElement('div')
    wrap.className = 'note-table'
    const t = doc.createElement('table')
    t.append(...kids())
    wrap.append(t)
    return [wrap]
  }
  if (KEEP.has(tag)) {
    const out = doc.createElement(tag.toLowerCase())
    for (const a of ['colspan', 'rowspan']) {
      const v = el.getAttribute(a)
      if (v && (tag === 'TD' || tag === 'TH')) out.setAttribute(a, v)
    }
    // 表格单元格里的段落拆成换行，别把行撑得很高
    const inner = kids()
    if (tag === 'TD' || tag === 'TH') {
      inner.forEach((n, k) => {
        if (n.nodeType === 1 && (n as Element).tagName === 'P') {
          if (k > 0) out.append(doc.createElement('br'))
          out.append(...Array.from(n.childNodes))
        } else out.append(n)
      })
    } else out.append(...inner)
    return [out]
  }
  // span、font、a 这些：只留里面的字；行内样式写着粗体的换成 strong
  const inner = kids()
  if ((tag === 'SPAN' || tag === 'FONT') && boldStyle(el)) {
    const b = doc.createElement('strong')
    b.append(...inner)
    return [b]
  }
  return inner
}

/** 剪贴板里的 HTML → 只留结构的笔记 HTML；什么都没剩返回 '' */
export function cleanPastedHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const out = doc.createElement('div')
  out.append(...Array.from(doc.body.childNodes).flatMap(n => cleanNode(n, doc)))
  // 顶层散着的文字、行内元素收进段落，粘到哪都是完整的一段
  const fixed = doc.createElement('div')
  let p: HTMLElement | null = null
  for (const n of Array.from(out.childNodes)) {
    const block = n.nodeType === 1 && /^(P|UL|OL|DIV|H4|BLOCKQUOTE|PRE)$/.test((n as Element).tagName)
    if (block) { p = null; fixed.append(n); continue }
    if (n.nodeType === 3 && !(n.textContent || '').trim()) continue
    if (!p) { p = doc.createElement('p'); fixed.append(p) }
    p.append(n)
  }
  return fixed.innerHTML.trim()
}

/**
 * 已经在笔记里的旧内容：去掉行内样式、拆掉没有 class 的 span / font，文字里的 **粗体** 换成粗体。
 * 笔记里自己生成的东西都用 class、不用行内样式，所以 style 可以整个去掉。改过返回 true。
 */
export function tidyNotesDom(root: HTMLElement): boolean {
  let changed = false
  for (const el of Array.from(root.querySelectorAll<HTMLElement>('[style]'))) {
    el.removeAttribute('style')
    changed = true
  }
  for (const el of Array.from(root.querySelectorAll('font, span:not([class])'))) {
    el.replaceWith(...Array.from(el.childNodes))
    changed = true
  }
  const walker = root.ownerDocument.createTreeWalker(root, 4)
  const hits: Text[] = []
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (/\*\*[^*\n]+\*\*/.test(n.textContent || '')) hits.push(n as Text)
  for (const t of hits) {
    if (t.parentElement?.closest('code, pre')) continue
    const span = root.ownerDocument.createElement('span')
    span.innerHTML = inlineMd(t.textContent || '')
    t.replaceWith(...Array.from(span.childNodes))
    changed = true
  }
  return changed
}

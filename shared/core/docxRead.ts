/**
 * 读 Word（.docx）：按文档顺序给出每一行文字，以及图片出现在哪一行。
 *
 * mammoth 的 extractRawText 只给纯文字：表格的列、文本框里的字（PDF 转出来的 Word 里
 * 标题、选项经常在文本框里）、图片的位置都没有。整本真题要靠这些才能拆对、才能把图挂回题目上。
 *
 *  - 段落 → 一行；表格 → 一行一行，单元格之间用 \t（和 pdfLayout 的分栏一个约定）
 *  - 文本框里的段落排在它所在段落的前面
 *  - 图片 → 单独一行的标记（IMG_MARK + 编号），图片本身在 images 里
 *
 * 不用 DOM：解压用浏览器自带的 DecompressionStream，XML 按标签顺序扫。node 里可以直接跑。
 */

export const IMG_MARK = '\u0001IMG:'

export interface DocxImage {
  mime: string
  data: Uint8Array
  /** 版面上的宽高，单位英寸（没写就是 0） */
  w: number
  h: number
}

export interface DocxContent {
  lines: string[]
  images: Record<string, DocxImage>
  /**
   * 标题行：行号 → 标题级别（1 = 标题 1）。
   * 按段落样式认（styles.xml 里名字是 heading N / 标题 N，或带大纲级别的样式，顺着 basedOn 往上找），
   * 段落自己写了大纲级别的也算。只记正文里的段落，表格、文本框里的不算。
   */
  heads: Record<number, number>
}

/** 段落样式 id → 标题级别。styleId 在各家 Word 里不一样（Heading1、1、000006…），得按样式名和大纲级别认 */
function headingStyles(stylesXml: string): Map<string, number> {
  const info = new Map<string, { name: string; based?: string; outline?: number }>()
  for (const m of stylesXml.matchAll(/<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/g)) {
    if (!/w:type="paragraph"/.test(m[1])) continue
    const id = /w:styleId="([^"]+)"/.exec(m[1])?.[1]
    if (!id) continue
    const name = /<w:name w:val="([^"]+)"/.exec(m[2])?.[1] || ''
    const based = /<w:basedOn w:val="([^"]+)"/.exec(m[2])?.[1]
    const ol = /<w:outlineLvl w:val="(\d)"/.exec(m[2])?.[1]
    info.set(id, { name, based, outline: ol != null ? Number(ol) : undefined })
  }
  const out = new Map<string, number>()
  const levelOf = (id: string, depth = 0): number => {
    const st = info.get(id)
    if (!st || depth > 10) return 0
    const n = /^(?:heading|标题)\s*(\d)$/i.exec(st.name.trim())
    if (n) return Number(n[1])
    if (st.outline != null && st.outline < 9) return st.outline + 1
    return st.based ? levelOf(st.based, depth + 1) : 0
  }
  for (const id of info.keys()) {
    const lv = levelOf(id)
    if (lv) out.set(id, lv)
  }
  return out
}

/* ---------- zip ---------- */

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate-raw')
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(ds)
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** 读出 zip 里需要的文件。只认「存储」和「deflate」两种，docx 只会用这两种 */
async function unzip(buf: ArrayBuffer, want: (name: string) => boolean): Promise<Map<string, Uint8Array>> {
  const u8 = new Uint8Array(buf)
  const dv = new DataView(buf)
  const out = new Map<string, Uint8Array>()
  // 末尾的中央目录结束记录
  let eocd = -1
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break }
  }
  if (eocd < 0) throw new Error('不是有效的 docx')
  const count = dv.getUint16(eocd + 10, true)
  let p = dv.getUint32(eocd + 16, true)
  const dec = new TextDecoder()
  for (let n = 0; n < count && p + 46 <= u8.length; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break
    const method = dv.getUint16(p + 10, true)
    const csize = dv.getUint32(p + 20, true)
    const nameLen = dv.getUint16(p + 28, true)
    const extraLen = dv.getUint16(p + 30, true)
    const commentLen = dv.getUint16(p + 32, true)
    const local = dv.getUint32(p + 42, true)
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nameLen))
    p += 46 + nameLen + extraLen + commentLen
    if (!want(name)) continue
    const lNameLen = dv.getUint16(local + 26, true)
    const lExtraLen = dv.getUint16(local + 28, true)
    const start = local + 30 + lNameLen + lExtraLen
    const raw = u8.subarray(start, start + csize)
    if (method === 0) out.set(name, raw)
    else if (method === 8) out.set(name, await inflate(raw))
  }
  return out
}

/* ---------- document.xml ---------- */

const unescapeXml = (t: string) => t
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
  .replace(/&amp;/g, '&')

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' }

interface Ctx {
  /** 正在攒的段落 */
  para: string | null
  /** 这个段落的标题级别（0 = 正文） */
  level: number
  /** 段落里遇到的图片，段落结束时跟在它后面 */
  imgs: string[]
  /** 表格：正在攒的行、单元格 */
  row: string[] | null
  cell: string[] | null
  out: string[]
}

export async function readDocx(buf: ArrayBuffer): Promise<DocxContent> {
  const files = await unzip(buf, n => n === 'word/document.xml' || n === 'word/styles.xml' || n === 'word/_rels/document.xml.rels' || /^word\/media\//.test(n))
  const xmlBytes = files.get('word/document.xml')
  if (!xmlBytes) throw new Error('docx 里没有正文')
  const dec = new TextDecoder()
  const xml = dec.decode(xmlBytes)

  // 关系表：rId → media 文件
  const rels = new Map<string, string>()
  const relXml = files.get('word/_rels/document.xml.rels')
  if (relXml) {
    for (const m of dec.decode(relXml).matchAll(/<Relationship\b[^>]*>/g)) {
      const id = /\bId="([^"]+)"/.exec(m[0])?.[1]
      const target = /\bTarget="([^"]+)"/.exec(m[0])?.[1]
      if (id && target) rels.set(id, target.replace(/^\/?(word\/)?/, 'word/'))
    }
  }

  const styleXml = files.get('word/styles.xml')
  const headStyle = styleXml ? headingStyles(dec.decode(styleXml)) : new Map<string, number>()
  const heads: Record<number, number> = {}

  const images: Record<string, DocxImage> = {}
  const stack: Ctx[] = [{ para: null, level: 0, imgs: [], row: null, cell: null, out: [] }]
  const top = () => stack[stack.length - 1]
  let fallback = 0          // 在 mc:Fallback 里：是给旧版 Word 看的重复内容，跳过
  let inText = false
  let extent = { w: 0, h: 0 }

  const endPara = (c: Ctx) => {
    if (c.para == null) return
    const text = c.para.replace(/[ \u00a0]+/g, ' ').replace(/ ?\t ?/g, '\t').trim()
    const lines = [...(text ? text.split('\n') : ['']), ...c.imgs.map(id => IMG_MARK + id)]
    const level = c.level
    c.para = null
    c.level = 0
    c.imgs = []
    if (c.cell) { for (const l of lines) if (l) c.cell.push(l) }
    else {
      // 标题：整段是一行标题（里面的换行拼回去）。只记最外层正文里的
      if (level && text && stack.length === 1 && c === stack[0]) {
        heads[c.out.length] = level
        c.out.push(text.replace(/\s*\n\s*/g, ' '))
        c.out.push(...lines.filter(l => l.startsWith(IMG_MARK)))
        return
      }
      c.out.push(...lines)
    }
  }

  const re = /<(\/?)([a-zA-Z0-9]+:[a-zA-Z0-9]+)([^>]*)>|([^<]+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(xml))) {
    if (m[4] != null) {
      if (inText && !fallback && top().para != null) top().para += unescapeXml(m[4])
      continue
    }
    const close = m[1] === '/'
    const tag = m[2]
    const attrs = m[3]
    const selfClose = attrs.endsWith('/')
    if (tag === 'mc:Fallback') { if (!selfClose) fallback += close ? -1 : 1; continue }
    if (fallback) continue
    const c = top()
    switch (tag) {
      case 'w:p':
        if (close) endPara(c)
        else if (selfClose) { if (!c.cell) c.out.push('') }
        else { c.para = ''; c.level = 0 }
        break
      case 'w:pStyle':
        if (!close && c.para != null) {
          const id = /\bw:val="([^"]+)"/.exec(attrs)?.[1]
          if (id && headStyle.has(id)) c.level = headStyle.get(id)!
        }
        break
      case 'w:outlineLvl':
        // 段落自己写的大纲级别（9 = 正文）
        if (!close && c.para != null) {
          const v = Number(/\bw:val="(\d)"/.exec(attrs)?.[1] ?? 9)
          if (v < 9) c.level = v + 1
        }
        break
      case 'w:t': inText = !close && !selfClose; break
      case 'w:tab': if (!close && c.para != null) c.para += '\t'; break
      case 'w:br': case 'w:cr': if (!close && c.para != null) c.para += '\n'; break
      case 'w:tr':
        if (!close) c.row = []
        else if (c.row) {
          // 单元格里的图片标记不能和文字拼在一行，拿出来放在这一行后面
          const marks: string[] = []
          const cells = c.row.map(cell => cell.split('\n').filter(l => (l.startsWith(IMG_MARK) ? (marks.push(l), false) : true)).join(' ').trim())
          if (cells.some(Boolean)) c.out.push(cells.join('\t').replace(/\t+$/, ''))
          c.out.push(...marks)
          c.row = null
        }
        break
      case 'w:tc':
        if (!close) c.cell = []
        else if (c.cell) { (c.row ||= []).push(c.cell.join('\n')); c.cell = null }
        break
      case 'w:txbxContent':
        // 文本框：里面的段落单独成行，排在它所在的段落前面
        if (!close) stack.push({ para: null, level: 0, imgs: [], row: null, cell: null, out: [] })
        else if (stack.length > 1) {
          const box = stack.pop()!
          endPara(box)
          const host = top()
          if (host.cell) host.cell.push(...box.out.filter(Boolean))
          else host.out.push(...box.out)
        }
        break
      case 'wp:extent': {
        const cx = Number(/\bcx="(\d+)"/.exec(attrs)?.[1] || 0)
        const cy = Number(/\bcy="(\d+)"/.exec(attrs)?.[1] || 0)
        extent = { w: cx / 914400, h: cy / 914400 }
        break
      }
      case 'a:blip': {
        if (close) break
        const id = /\br:embed="([^"]+)"/.exec(attrs)?.[1]
        const path = id ? rels.get(id) : undefined
        const data = path ? files.get(path) : undefined
        const ext = (path || '').split('.').pop()!.toLowerCase()
        if (id && data && MIME[ext]) {
          if (!images[id]) images[id] = { mime: MIME[ext], data, w: extent.w, h: extent.h }
          if (c.para != null) c.imgs.push(id)
          else c.out.push(IMG_MARK + id)
        }
        extent = { w: 0, h: 0 }
        break
      }
    }
  }
  return { lines: stack[0].out, images, heads }
}

/**
 * 是不是题目里用得上的图：地图、图表、流程图、图片选项。
 * 转出来的 Word 里大半「图片」是分隔线、项目符号、页眉的小图标，按版面尺寸和文件大小筛掉。
 */
export function isFigure(img: DocxImage): boolean {
  if (img.data.length < 3000) return false
  if (img.w && img.h) return img.w >= 1.1 && img.h >= 0.7
  return img.data.length >= 12000
}

/**
 * 把一个 DOM 节点导出成 PNG。
 * 做法：克隆节点，把计算后的样式逐个内联（CSS 变量这时已经解析成具体颜色），
 * 放进 <svg><foreignObject>，画到 canvas 上。
 * 不引第三方库；页面里没有跨域图片，所以不会被 canvas 污染。
 */
const PROPS = [
  'display', 'position', 'top', 'left', 'right', 'bottom', 'box-sizing', 'width', 'height', 'min-width', 'max-width',
  'margin', 'padding', 'border', 'border-radius', 'border-top', 'border-bottom', 'border-left', 'border-right',
  'background', 'background-color', 'background-image', 'color', 'opacity', 'box-shadow',
  'font', 'font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing',
  'text-align', 'text-decoration', 'text-decoration-style', 'text-transform', 'white-space', 'word-break', 'overflow-wrap', 'vertical-align',
  'flex', 'flex-direction', 'flex-wrap', 'align-items', 'align-self', 'justify-content', 'gap', 'row-gap', 'column-gap',
  'grid-template-columns', 'grid-column', 'transform', 'overflow',
  'fill', 'stroke', 'stroke-width', 'stroke-dasharray', 'font-variant-numeric'
]

function styleText(cs: CSSStyleDeclaration): string {
  const parts: string[] = []
  for (const p of PROPS) {
    const v = cs.getPropertyValue(p)
    if (v) parts.push(`${p}:${v}`)
  }
  return parts.join(';')
}

/**
 * 伪元素（::before / ::after）变成真元素。
 *
 * 图标字体（remixicon 的 <i class="ri-xxx">）、列表圆点全靠 ::before 的 content 画出来，
 * 克隆节点时伪元素不会跟着走，导出的图里图标全没了，只剩空位。
 */
function materializePseudo(src: Element, dst: Element) {
  for (const which of ['::before', '::after'] as const) {
    const cs = getComputedStyle(src, which)
    const content = cs.getPropertyValue('content')
    if (!content || content === 'none' || content === 'normal') continue
    const text = content.replace(/^["']|["']$/g, '').replace(/\\([0-9a-f]{1,6})\s?/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    if (!text && !cs.getPropertyValue('background-image').includes('url')) continue
    const span = document.createElement('span')
    span.setAttribute('style', styleText(cs) + ';display:' + (cs.display === 'block' ? 'block' : 'inline-block'))
    span.textContent = text
    if (which === '::before') dst.insertBefore(span, dst.firstChild)
    else dst.appendChild(span)
  }
}

function inlineStyles(src: Element, dst: Element) {
  const cs = getComputedStyle(src)
  ;(dst as HTMLElement).setAttribute('style', styleText(cs))
  // 去掉动画，导出的是静态图
  ;(dst as HTMLElement).style.animation = 'none'
  ;(dst as HTMLElement).style.transition = 'none'
  const sc = src.children, dc = dst.children
  for (let i = 0; i < sc.length; i++) if (dc[i]) inlineStyles(sc[i], dc[i])
  // 子元素处理完再插伪元素，免得下标错位
  materializePseudo(src, dst)
}

/**
 * 把页面用到的网页字体打进 SVG。
 *
 * SVG 当图片画到 canvas 上时不能加载任何外部资源，
 * 所以图标字体、自定义字体必须以 data: URL 内嵌，否则图标变方框、字体回落。
 * 只处理同源字体，失败就跳过（最多是图标缺失，不影响导出本身）。
 */
async function embeddedFontCss(usedFamilies: Set<string>): Promise<string> {
  const out: string[] = []
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList
    try { rules = sheet.cssRules } catch { continue }
    for (const rule of Array.from(rules)) {
      if (!(rule instanceof CSSFontFaceRule)) continue
      const fam = rule.style.getPropertyValue('font-family').replace(/["']/g, '').trim()
      if (!usedFamilies.has(fam.toLowerCase())) continue
      const src = rule.style.getPropertyValue('src')
      // 优先 woff2，体积最小
      const urls = [...src.matchAll(/url\(["']?([^"')]+)["']?\)/g)].map(m => m[1])
      const url = urls.find(u => /woff2/i.test(u)) || urls[0]
      if (!url) continue
      try {
        const abs = new URL(url, sheet.href || location.href).href
        const blob = await (await fetch(abs)).blob()
        const data = await new Promise<string>((res, rej) => {
          const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = rej; r.readAsDataURL(blob)
        })
        out.push(`@font-face{font-family:"${fam}";src:url(${data});font-weight:${rule.style.getPropertyValue('font-weight') || 'normal'};font-style:${rule.style.getPropertyValue('font-style') || 'normal'}}`)
      } catch { /* 取不到就算了 */ }
    }
  }
  return out.join('')
}

function collectFamilies(root: Element): Set<string> {
  const fams = new Set<string>()
  const add = (v: string) => v.split(',').forEach(f => fams.add(f.replace(/["']/g, '').trim().toLowerCase()))
  const all = [root, ...Array.from(root.querySelectorAll('*'))]
  for (const el of all) {
    add(getComputedStyle(el).fontFamily)
    add(getComputedStyle(el, '::before').fontFamily)
  }
  return fams
}

/** 浏览器画布上限：iOS Safari 约 1677 万像素，单边 Chrome 约 32767、Safari 约 16384 */
const MAX_PIXELS = 16_000_000
const MAX_SIDE = 16_000

function safeName(name: string): string {
  return name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120) || '导出'
}

export async function nodeToPngBlob(el: HTMLElement, scale = 2, background?: string): Promise<Blob> {
  // 用排版尺寸而不是屏幕尺寸：被缩放过的导图也按原大导出
  const w = Math.ceil(Math.max(el.offsetWidth, el.scrollWidth))
  const h = Math.ceil(Math.max(el.offsetHeight, el.scrollHeight))
  if (!w || !h) throw new Error('内容为空')
  // 超长笔记按比例降清晰度，而不是直接导出失败（toBlob 返回 null）
  const s = Math.max(0.5, Math.min(scale, Math.sqrt(MAX_PIXELS / (w * h)), MAX_SIDE / w, MAX_SIDE / h))
  const clone = el.cloneNode(true) as HTMLElement
  inlineStyles(el, clone)
  clone.style.transform = 'none'
  clone.style.position = 'static'
  clone.style.width = w + 'px'
  clone.style.height = h + 'px'
  clone.style.overflow = 'visible'
  clone.style.margin = '0'
  // 交互控件不进图
  clone.querySelectorAll('[data-export-hide], input, select, textarea').forEach(n => n.remove())
  /**
   * 按钮不能一刀切全删：笔记里的英文单词（.nw-word / .nw-dword）本身就是可点的 <button>，
   * 以前连它们一起删了，导出的图只剩中文释义。
   * 现在：纯图标按钮（缩放、全屏这类）删掉；带文字的按钮换成同样式的 <span> 保留。
   */
  clone.querySelectorAll('button').forEach(btn => {
    // 图标字体的 ::before 已被展开成私用区字符（U+E000–U+F8FF），不算文字
    const text = (btn.textContent || '').replace(/[\u200b\s\ue000-\uf8ff]+/g, '')
    if (!text) { btn.remove(); return }
    const span = document.createElement('span')
    span.setAttribute('style', btn.getAttribute('style') || '')
    span.className = btn.className
    while (btn.firstChild) span.appendChild(btn.firstChild)
    btn.replaceWith(span)
  })
  const bg = background || getComputedStyle(document.body).backgroundColor || '#fff'
  const fontCss = await embeddedFontCss(collectFamilies(el))
  const xhtml = new XMLSerializer().serializeToString(clone)
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">` +
    (fontCss ? `<defs><style>${fontCss}</style></defs>` : '') +
    `<foreignObject x="0" y="0" width="100%" height="100%">` +
    `<div xmlns="http://www.w3.org/1999/xhtml" style="background:${bg};width:${w}px;height:${h}px">${xhtml}</div>` +
    `</foreignObject></svg>`
  const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  const img = new Image()
  img.decoding = 'sync'
  await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error('渲染失败')); img.src = url })
  // 内嵌字体解码需要一点时间，Safari 上立刻画会用回落字体
  await new Promise(r => setTimeout(r, 60))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(w * s)
  canvas.height = Math.round(h * s)
  const ctx = canvas.getContext('2d')!
  ctx.scale(s, s)
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(img, 0, 0)
  try {
    return await new Promise<Blob>((res, rej) => canvas.toBlob(b => (b ? res(b) : rej(new Error('图片过大'))), 'image/png'))
  } catch (e) {
    // 老版本 Safari 把 foreignObject 画布当成「被污染」，toBlob 直接抛 SecurityError
    if (e instanceof Error && e.name === 'SecurityError') throw new Error('浏览器不支持')
    throw e
  }
}

/**
 * 这个环境能不能用 <a download> 直接存文件。
 * iOS Safari、微信/QQ 内置浏览器、大部分安卓 WebView 点了没反应或者只是打开一个 blob 页，
 * 这些环境改为弹出图片，让用户长按保存。
 */
function canDirectDownload(): boolean {
  const ua = navigator.userAgent
  if (/MicroMessenger|QQ\/|MQQBrowser|UCBrowser|Quark|; wv\)/i.test(ua)) return false
  const iOS = /iP(hone|od|ad)/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  if (iOS) return false
  return 'download' in HTMLAnchorElement.prototype
}

function showSavePreview(url: string) {
  const box = document.createElement('div')
  box.className = 'lb-save-preview'
  const img = document.createElement('img')
  img.src = url
  img.alt = ''
  const tip = document.createElement('p')
  tip.textContent = '长按保存'
  const close = document.createElement('button')
  close.textContent = '关闭'
  const done = () => { box.remove(); URL.revokeObjectURL(url) }
  close.onclick = done
  box.onclick = e => { if (e.target === box) done() }
  box.append(img, tip, close)
  document.body.appendChild(box)
}

export async function downloadBlob(blob: Blob, name: string) {
  const file = safeName(name)
  // 安全上下文（https / localhost）里的手机：系统分享面板可以直接「存储图像」
  const nav = navigator as Navigator & { canShare?: (d: unknown) => boolean }
  if (!canDirectDownload() && blob.type.startsWith('image/') && nav.canShare && typeof File !== 'undefined') {
    const f = new File([blob], file, { type: blob.type })
    if (nav.canShare({ files: [f] })) {
      try { await nav.share({ files: [f] }); return } catch (e) {
        if (e instanceof Error && e.name === 'AbortError') return
      }
    }
  }
  const url = URL.createObjectURL(blob)
  if (!canDirectDownload() && blob.type.startsWith('image/')) {
    showSavePreview(url)
    return
  }
  const a = document.createElement('a')
  a.href = url
  a.download = file
  a.rel = 'noopener'
  // 不挂进文档的话 Firefox 不触发下载
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

export async function exportNodeAsPng(el: HTMLElement, name: string) {
  const blob = await nodeToPngBlob(el)
  await downloadBlob(blob, name.endsWith('.png') ? name : `${name}.png`)
}

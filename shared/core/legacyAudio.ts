/**
 * 老方式关联的音频，统一搬到后端。
 *
 * 现在的规矩只有一条：音频存在后端的 resources/media/ 里，文章上记 audioUrl。
 * 但早先关联的音频有两种老存法，都在浏览器的 IndexedDB 里：
 *   · blob —— 文件本身存在浏览器里（从视频抽的音轨、后端没起来时的兜底）
 *   · 文件引用 —— 只记了磁盘上那个文件在哪，原文件一删就没了
 * 而且浏览器按「地址 + 端口」分开存，服务换一次端口，老音频就全部「读不到」。
 *
 * 原来只有打开某一篇时才顺手搬那一篇。这里改成进阅读助手时一次搬完：
 *   1. 本端口名下的（migrateLocal）
 *   2. 别的端口名下的（recoverFromAliasPorts）：服务同时在那几个旧端口上应答，
 *      这里把它们的 /migrate-audio.html 嵌进来，由那一页读它自己名下的库
 *
 * 文件引用那种，原文件已经删掉的，哪儿都找不回来 —— 结果里单独数出来，不混在一起。
 */

export interface LegacyNeed { id: string }
export interface LegacyFound { id: string; url: string; name: string }
export interface AliasResult { found: LegacyFound[]; blocked: string[] }

/**
 * 去别的端口名下找。
 * onFound：主页面把地址记到文章上，记成功的返回 true（那边的旧记录才会删）。
 * 只在本机地址下做：同一台机器的不同端口算同一个站点，嵌进来的页面读到的才是它原来的库。
 */
export async function recoverFromAliasPorts(
  need: LegacyNeed[],
  onFound: (f: LegacyFound) => Promise<boolean>,
  timeoutMs = 120_000
): Promise<AliasResult> {
  const total: AliasResult = { found: [], blocked: [] }
  if (!need.length || !/^(127\.0\.0\.1|localhost)$/.test(location.hostname)) return total
  let ports: number[] = []
  try {
    // 旧端口只在找的这一会儿开着，找完就关
    const r = await fetch('/api/alias-ports?open=1')
    if (r.ok) ports = ((await r.json())?.ports || []).filter((p: unknown) => typeof p === 'number')
  } catch { /* 老版本的服务没有这个接口：没有别的端口可找 */ }
  const remaining = new Set(need.map(n => n.id))
  for (const port of ports) {
    if (!remaining.size) break
    if (String(port) === location.port) continue
    const origin = `${location.protocol}//${location.hostname}:${port}`
    const got = await askPort(origin, [...remaining], onFound, timeoutMs)
    for (const f of got.found) { total.found.push(f); remaining.delete(f.id) }
    for (const id of got.blocked) if (!total.blocked.includes(id)) total.blocked.push(id)
  }
  total.blocked = total.blocked.filter(id => remaining.has(id))
  // 留一点时间让那边删完旧记录再关
  setTimeout(() => { fetch('/api/alias-ports?close=1').catch(() => {}) }, 3000)
  return total
}

function askPort(origin: string, ids: string[], onFound: (f: LegacyFound) => Promise<boolean>, timeoutMs: number): Promise<AliasResult> {
  return new Promise(resolve => {
    const frame = document.createElement('iframe')
    frame.style.display = 'none'
    frame.src = `${origin}/migrate-audio.html`
    let settled = false
    const finish = (r: AliasResult) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      window.removeEventListener('message', onMsg)
      // 留一点时间让那边把旧记录删完
      setTimeout(() => frame.remove(), 1500)
      resolve(r)
    }
    const timer = setTimeout(() => finish({ found: [], blocked: [] }), timeoutMs)
    const onMsg = async (ev: MessageEvent) => {
      if (ev.origin !== origin || ev.source !== frame.contentWindow) return
      const d = ev.data
      if (d?.lb === 'migrate-ready') {
        frame.contentWindow?.postMessage({ lb: 'migrate-need', ids }, origin)
      } else if (d?.lb === 'migrate-result') {
        const found: LegacyFound[] = []
        for (const f of (d.found || []) as LegacyFound[]) {
          if (f?.id && f.url && await onFound(f)) found.push(f)
        }
        frame.contentWindow?.postMessage({ lb: 'migrate-done', ids: found.map(f => f.id) }, origin)
        finish({ found, blocked: (d.blocked || []) as string[] })
      }
    }
    window.addEventListener('message', onMsg)
    frame.onerror = () => finish({ found: [], blocked: [] })
    document.body.appendChild(frame)
  })
}

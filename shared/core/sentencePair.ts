/**
 * 一段英文 + 一段中文译文 → 一句英文配一句中文。
 *
 * 范文、模板这类「英文一整段、下一行中文一整段」的：原来要么整段配成一条（默写只能整段写），
 * 要么英文按句拆开、中文整段单独一行（关掉英文就没法写）。
 * 这里把中文按句末标点切开，再按长度比例对到英文句上（Gale-Church 的思路）：
 * 一句英文可以对两三句中文（译文常把长句拆开），两三句英文也可以对一句中文（那几句英文并成一句）。
 * 对不齐（长度比例差太远）就返回 null，调用方照旧整段配一条。
 *
 * 纯逻辑，不调 AI，node 里可以直接测（tests/sentencePair.check.ts）。
 */

/** 中文按句末标点切：。！？（全角半角）和省略号；右引号、右括号跟着前一句 */
export function splitZhSentences(text: string): string[] {
  const t = String(text || '').replace(/\s+/g, ' ').trim()
  if (!t) return []
  const out: string[] = []
  const re = /[^。！？!?…]+(?:[。！？!?]+|…+)?[”’」』）)"]*/g
  for (let m = re.exec(t); m; m = re.exec(t)) {
    const s = m[0].trim()
    if (!s) continue
    // 只剩标点的碎片并回前一句
    if (!/[\u4e00-\u9fffA-Za-z0-9]/.test(s) && out.length) out[out.length - 1] += s
    else out.push(s)
  }
  return out
}

const enLen = (s: string) => s.replace(/\s+/g, '').length
const zhLen = (s: string) => (s.match(/[\u4e00-\u9fff]/g) || []).length + (s.match(/[A-Za-z0-9]/g) || []).length / 3

/** 每种对法的额外代价：一对一最自然，越不对称越贵 */
const BEADS: [number, number, number][] = [
  [1, 1, 0],
  [1, 2, 0.4],
  [2, 1, 0.4],
  [1, 3, 0.9],
  [3, 1, 0.9]
]
/** 平均每组的代价超过这个就算没对齐 */
const MAX_AVG = 0.75

export interface SentencePair {
  en: string
  zh: string
  /** 这一组用了哪几句英文（下标，连续） */
  from: number
  to: number
}

/**
 * 英文句子 + 中文句子按长度对齐。
 * 返回一组组配对（覆盖全部英文和中文）；对不齐返回 null。
 */
export function alignSentences(en: string[], zh: string[]): SentencePair[] | null {
  const n = en.length
  const m = zh.length
  if (!n || !m) return null
  const le = en.map(enLen)
  const lz = zh.map(zhLen)
  const sumE = le.reduce((a, b) => a + b, 0)
  const sumZ = lz.reduce((a, b) => a + b, 0)
  if (!sumE || !sumZ) return null
  // 英文字符 / 中文字的比例按这一段自己算：同一段内容，整体比例是准的
  const r = sumE / sumZ
  const INF = Number.POSITIVE_INFINITY
  const cost: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(INF))
  const back: ([number, number] | null)[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(null))
  const beads: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0))
  cost[0][0] = 0
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      if (cost[i][j] === INF) continue
      for (const [a, b, pen] of BEADS) {
        if (i + a > n || j + b > m) continue
        let A = 0
        let B = 0
        for (let k = i; k < i + a; k++) A += le[k]
        for (let k = j; k < j + b; k++) B += lz[k]
        const c = cost[i][j] + Math.abs(Math.log((A + 1) / (B * r + 1))) + pen
        if (c < cost[i + a][j + b]) {
          cost[i + a][j + b] = c
          back[i + a][j + b] = [i, j]
          beads[i + a][j + b] = beads[i][j] + 1
        }
      }
    }
  }
  if (cost[n][m] === INF) return null
  if (cost[n][m] / beads[n][m] > MAX_AVG) return null
  const out: SentencePair[] = []
  let i = n
  let j = m
  while (i > 0 || j > 0) {
    const p = back[i][j]
    if (!p) return null
    const [pi, pj] = p
    out.unshift({ en: en.slice(pi, i).join(' '), zh: zh.slice(pj, j).join(''), from: pi, to: i })
    i = pi
    j = pj
  }
  return out
}

/** 一段中文对到已经拆好的英文句子上；只有一句英文、或者中文切不开的直接整段配 */
export function pairParagraph(en: string[], zhParagraph: string): SentencePair[] | null {
  const zh = splitZhSentences(zhParagraph)
  if (en.length === 1) return [{ en: en[0], zh: zh.join('') || zhParagraph.trim(), from: 0, to: 1 }]
  return alignSentences(en, zh)
}

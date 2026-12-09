/**
 * 听写切短句。
 *
 * 听力原文按「一个人说的一段话」分句，常常是好几句连在一起
 * （「Oh, hello. My name's Jan. Are you the right person to talk to about the Buckworth Conservation Group?」），
 * 一口气听不下来、也记不住。这里把一句切成几段：
 *   1. 先在句号、问号、叹号处切（一段话里的几句分开）；
 *   2. 还太长的，在逗号、分号、冒号、破折号处切；
 *   3. 再长的，在 and / but / because / which… 这类连接词前面切；
 *   4. 实在没处切，按词数硬切。
 * 太短的碎片（「Oh.」「Yes,」）并到相邻的那段里。
 *
 * 每段记下它是原句里的第几个词到第几个词（词按 WORD 正则数，和对轴的 wordsOf 一致），
 * 播放时用对轴记下的词级时间截取这一段的音频。
 */
import type { AlignOp } from './studyRecords'
import { alignWords, tokenize, type AlignOptions } from './wordAlign.ts'

export const WORD = /[A-Za-z0-9']+/g

export interface Piece {
  text: string
  /** 原句里第几个词开始（含） */
  w0: number
  /** 到第几个词（不含） */
  w1: number
}

const countWords = (t: string) => (t.match(WORD) || []).length
const CONJ = /^(and|but|because|which|that|who|whom|whose|when|where|while|so|or|if|although|though|unless|until|since|as|then)$/i

/** 在 cut 规则给出的位置把一段文字切开（切点之前的标点留在前半段） */
function cutAt(text: string, re: RegExp): string[] {
  const out: string[] = []
  let last = 0
  let m: RegExpExecArray | null
  re.lastIndex = 0
  while ((m = re.exec(text))) {
    const at = m.index + m[0].length
    if (at <= last || at >= text.length) continue
    out.push(text.slice(last, at).trim())
    last = at
  }
  out.push(text.slice(last).trim())
  return out.filter(Boolean)
}

/** 把若干小块按「不超过 max 个词」重新拼起来 */
function pack(parts: string[], max: number): string[] {
  const out: string[] = []
  let cur = ''
  for (const p of parts) {
    if (cur && countWords(cur) + countWords(p) > max) { out.push(cur); cur = p }
    else cur = cur ? `${cur} ${p}` : p
  }
  if (cur) out.push(cur)
  return out
}

/** 在连接词前面切；没有连接词就按词数硬切 */
function splitLong(text: string, max: number, soft: number): string[] {
  const words = text.split(/\s+/).filter(Boolean)
  if (countWords(text) <= soft) return [text]
  // 离中间最近的连接词
  let best = -1
  const mid = words.length / 2
  for (let k = 2; k < words.length - 2; k++) {
    if (CONJ.test(words[k].replace(/[^A-Za-z]/g, '')) && (best < 0 || Math.abs(k - mid) < Math.abs(best - mid))) best = k
  }
  const at = best > 0 ? best : Math.min(max, Math.ceil(words.length / 2))
  return [...splitLong(words.slice(0, at).join(' '), max, soft), ...splitLong(words.slice(at).join(' '), max, soft)]
}

/**
 * 切成短段。max 是一段的目标词数，允许超出三成（宁可稍长，也别把一个意群拆散）。
 * 返回的每段都带着它在原句里的词下标范围。
 */
export function splitForDictation(sentence: string, max = 12): Piece[] {
  const text = String(sentence || '').replace(/\s+/g, ' ').trim()
  if (!text) return []
  const soft = Math.round(max * 1.3)
  if (countWords(text) <= soft) return withRanges([text])

  // 1. 句末标点（后面跟空格）
  let parts = pack(cutAt(text, /[.?!…]+["'”’)]?(?=\s)/g), max)
  // 2. 逗号、分号、冒号、破折号
  parts = parts.flatMap(p => (countWords(p) > soft ? pack(cutAt(p, /[,;:]["'”’)]?(?=\s)|\s[–—-]\s/g), max) : [p]))
  // 3. 连接词 / 硬切
  parts = parts.flatMap(p => (countWords(p) > soft ? splitLong(p, max, soft) : [p]))

  // 太短的碎片并到旁边（优先并到后面，最后一段并到前面）
  const merged: string[] = []
  for (let k = 0; k < parts.length; k++) {
    const p = parts[k]
    if (countWords(p) <= 2 && k + 1 < parts.length && countWords(parts[k + 1]) + countWords(p) <= soft) {
      parts[k + 1] = `${p} ${parts[k + 1]}`
      continue
    }
    if (countWords(p) <= 2 && merged.length && countWords(merged[merged.length - 1]) + countWords(p) <= soft + 2) {
      merged[merged.length - 1] = `${merged[merged.length - 1]} ${p}`
      continue
    }
    merged.push(p)
  }
  return withRanges(merged)
}

function withRanges(parts: string[]): Piece[] {
  let w = 0
  return parts.map(text => {
    const n = countWords(text)
    const piece = { text, w0: w, w1: w + n }
    w += n
    return piece
  })
}

/**
 * 空位显示：按对齐结果（和判分同一套）把输入的词放进对应的空位，给出颜色。
 *
 * 原来第 k 个输入的词填进第 k 个空位：中间漏写一个词，后面所有空位都错开一格，
 * 写对的词也一个个变红 —— 看起来像「对的单词被判错」。
 *
 * @param ops      alignWords(要填的原文, 输入) 的结果
 * @param typed    输入框里的原样文字（用来看最后一个词是不是还在打）
 * @param show     要不要显示对错（实时校对开着，或者已经判过）
 * @param judged   已经判过
 * @returns 每个空位一项，顺序和原文的空位一致
 */
export function slotStates(ops: AlignOp[], typed: string, show: boolean, judged: boolean): { typed: string; state: '' | 'ok' | 'bad' }[] {
  let lastTyped = -1
  ops.forEach((o, k) => { if (o.typed && o.src != null) lastTyped = k })
  const inProgress = !judged && !/\s$/.test(typed)
  const out: { typed: string; state: '' | 'ok' | 'bad' }[] = []
  ops.forEach((o, k) => {
    if (o.src == null) return                    // 多写的词不占空位
    let state: '' | 'ok' | 'bad' = ''
    if (show && o.typed) {
      // 正在输入的最后一个词不判错，免得打一半就变红
      state = o.kind === 'ok' || o.kind === 'moved' ? 'ok' : inProgress && k === lastTyped ? '' : 'bad'
    } else if (show && o.kind === 'miss' && (judged || k < lastTyped)) {
      state = 'bad'                               // 已经写过去了还空着：漏写
    }
    // 连写拆写合成一处的（every day ↔ everyday）占两个空位
    const n = Math.max(1, String(o.src).split(/\s+/).filter(Boolean).length)
    for (let q = 0; q < n; q++) out.push({ typed: q === 0 ? o.typed || '' : '', state })
  })
  return out
}

/**
 * 边写边看时的对齐：只拿原文开头「写到的那一段」去对，后面没写到的词算还没写，不算漏。
 *
 * 整句去对的话，写到「… person to」时最后这个 to 可能对到句尾的 to 上，
 * 中间的 talk to 就成了「漏写」标红。这里试每一种开头长度，挑对上最多的（一样多取短的）。
 */
export function alignLive(target: string, typed: string, opts: AlignOptions = {}): AlignOp[] {
  const words = tokenize(target)
  const n = tokenize(typed).length
  if (!n) return words.map(w => ({ kind: 'miss' as const, src: w }))
  let best: AlignOp[] = []
  let bestScore = -Infinity
  const lo = Math.max(1, n - 3)
  const hi = Math.min(words.length, n + 4)
  for (let L = lo; L <= hi; L++) {
    const ops = alignWords(words.slice(0, L).join(' '), typed, opts)
    const score = ops.reduce((x, o) => x + (o.kind === 'ok' || o.kind === 'moved' ? 1 : o.kind === 'typo' ? 0.5 : o.kind === 'miss' ? -0.6 : -0.4), 0)
    if (score > bestScore + 1e-9) { bestScore = score; best = ops.map(o => ({ ...o })) ; (best as any).L = L }
  }
  const L = (best as any).L as number
  const out: AlignOp[] = [...best, ...words.slice(L).map(w => ({ kind: 'miss' as const, src: w }))]
  // 最后一个词还在打（rig → right）：它是哪个没写的词的开头，就先放进那个空位，别消失
  if (!/\s$/.test(typed)) {
    const xi = out.map(o => o.kind).lastIndexOf('extra')
    const tok = xi >= 0 ? String(out[xi].typed || '').toLowerCase() : ''
    if (tok && xi === out.length - 1 - out.slice(xi + 1).filter(o => o.kind === 'miss').length) {
      const mi = out.findIndex((o, k) => k !== xi && o.kind === 'miss' && Math.abs(k - xi) <= 2 && String(o.src).toLowerCase().startsWith(tok))
      if (mi >= 0) {
        out[mi] = { kind: 'typo', src: out[mi].src, typed: out[xi].typed }
        out.splice(xi, 1)
      }
    }
  }
  return out
}

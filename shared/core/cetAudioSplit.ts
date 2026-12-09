/**
 * 六级整套听力按 Section 切开：靠「每道题后面的答题停顿」数题，不用先对轴（2026-12-02）。
 *
 * 上一版先拿 A + B + C 的原文和整段三十分钟的音频跑一遍强制对齐，对完再拆 —— 一套要跑很久，
 * 好几套排着队，看上去一直在「对轴」，迟迟拆不开。
 *
 * 六级听力每道题念完都留十几秒答题时间，这是整段音频里最长的一批静音。题号是知道的
 * （Section A 1–8、B 9–15、C 16–25），所以：找出最长的那 25 段静音，按时间排好，
 * 第 8 段停顿结束的地方就是 Section B 开始（B 的考试说明从这里念起），第 15 段结束是 C 开始。
 * 切开以后每一节再单独对轴（文本和音频一一对应，对得也更准）。
 * 找到的长停顿比题数少，返回 null，调用方退回「整段对轴再拆」。
 */

export interface Gap { start: number; end: number }

/** 16 kHz 单声道 PCM 里的长静音段（秒） */
export function findLongGaps(pcm: Float32Array, rate = 16000, minGap = 6): Gap[] {
  const hop = Math.round(rate * 0.05)
  const n = Math.floor(pcm.length / hop)
  if (n < 20) return []
  const rms = new Float32Array(n)
  for (let f = 0; f < n; f++) {
    let s = 0
    for (let i = f * hop, e = i + hop; i < e; i++) s += pcm[i] * pcm[i]
    rms[f] = Math.sqrt(s / hop)
  }
  const sorted = Array.from(rms).sort((a, b) => a - b)
  const floor = sorted[Math.floor(n * 0.1)]
  const speech = sorted[Math.floor(n * 0.8)]
  if (speech <= floor * 1.5) return []
  const thr = floor + (speech - floor) * 0.12
  const gaps: Gap[] = []
  let at = -1
  // 静音里偶尔有一两帧杂音（翻页、咳嗽）：短于 0.3 秒的响动不打断静音
  let loud = 0
  for (let f = 0; f <= n; f++) {
    const quiet = f < n && rms[f] < thr
    if (quiet) { if (at < 0) at = f; loud = 0; continue }
    if (at < 0) continue
    if (f < n && ++loud <= 6) continue
    const end = f - (f < n ? loud : 0)
    if ((end - at) * 0.05 >= minGap) gaps.push({ start: at * 0.05, end: end * 0.05 })
    at = -1
    loud = 0
  }
  return gaps
}

/**
 * 各节的题数（[8, 7, 10]）→ 各节的起点（秒，第一节是 0）。认不出返回 null。
 * 取最长的「总题数」段停顿当答题停顿，按时间排好，第 k 节结束在它最后一题的停顿末尾。
 */
export function findCetCuts(pcm: Float32Array, counts: number[], rate = 16000): number[] | null {
  const total = counts.reduce((a, b) => a + b, 0)
  if (counts.length < 2 || total < counts.length) return null
  const gaps = findLongGaps(pcm, rate)
  if (gaps.length < total) return null
  const picked = [...gaps].sort((a, b) => (b.end - b.start) - (a.end - a.start)).slice(0, total).sort((a, b) => a.start - b.start)
  const starts = [0]
  let k = 0
  for (const c of counts.slice(0, -1)) {
    k += c
    // 下一节从这段停顿结束、说话开始前一点点切
    starts.push(Math.max(0, picked[k - 1].end - 0.3))
  }
  for (let i = 1; i < starts.length; i++) if (!(starts[i] > starts[i - 1])) return null
  return starts
}

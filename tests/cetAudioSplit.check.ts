/** 六级整套听力按答题停顿切 Section。运行 npm run test:cetaudio */
import { findCetCuts, findLongGaps } from '../shared/core/cetAudioSplit.ts'
let fail = 0
const ok = (c: unknown, m: string) => { if (!c) { fail++; console.log('✗', m) } else console.log('✓', m) }
const R = 16000
let seed = 1
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
/** 造一段「录音」：说话是噪声，停顿是很小的底噪；记下每节真正开始的时间 */
function build(counts: number[], qPause = 14) {
  const parts: number[][] = []
  let t = 0
  const starts: number[] = []
  const speak = (s: number) => { const a = new Array(Math.round(s * R)); for (let i = 0; i < a.length; i++) a[i] = (rnd() - 0.5) * 0.6; parts.push(a); t += s }
  const quiet = (s: number) => { const a = new Array(Math.round(s * R)); for (let i = 0; i < a.length; i++) a[i] = (rnd() - 0.5) * 0.004; parts.push(a); t += s }
  counts.forEach((c, sec) => {
    starts.push(t)
    speak(20); quiet(4)                      // 考试说明，后面停 4 秒
    let left = c
    while (left > 0) {
      const n = Math.min(left, 4)
      for (let k = 0; k < 8; k++) { speak(6 + rnd() * 6); quiet(0.4 + rnd() * 1.5) }   // 一段对话 / 短文，句间短停顿
      quiet(2)
      for (let q = 0; q < n; q++) { speak(4); quiet(qPause + rnd() * 2) }              // 念题 + 答题停顿
      left -= n
    }
  })
  return { pcm: Float32Array.from(parts.flat()), starts, dur: t }
}
const { pcm, starts } = build([8, 7, 10])
const gaps = findLongGaps(pcm, R)
ok(gaps.length === 25, `找到 25 段答题停顿（${gaps.length}）`)
const cuts = findCetCuts(pcm, [8, 7, 10], R)!
ok(cuts && cuts.length === 3 && cuts[0] === 0, '三节起点')
ok(cuts && Math.abs(cuts[1] - starts[1]) < 0.6 && Math.abs(cuts[2] - starts[2]) < 0.6, `切点落在 B、C 的考试说明开头（${cuts?.map(x => x.toFixed(1))} / 实际 ${starts.map(x => x.toFixed(1))}）`)
const short = build([8, 7, 10], 3)
ok(findCetCuts(short.pcm, [8, 7, 10], R) === null, '停顿太短数不出题：返回 null，退回对轴再拆')
if (fail) { console.log(`\n${fail} 项失败`); process.exit(1) }
console.log('\n全部通过')

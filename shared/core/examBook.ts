/**
 * 整本真题（剑桥雅思这类）拆成一套一套、一个模块一篇。
 *
 * 一本书的结构是固定的：前言 → Test 1…4（听力 4 段、阅读 3 篇、写作 2 题、口语）→
 * 听力原文 → 答案。整本按一篇文章导进来，听力原文、题目、答案全搅在一起。
 * 这里分三步，前两步是规则，不花钱、结果稳定；第三步才用模型：
 *
 *  1. splitExamBook：按标题行切出每个模块，听力原文和答案按 Test / Section 归到对应模块
 *  2. partToExam：听力原文接回说话人、去掉页边的 Q27 标记；答案表解析成 题号 → 答案；
 *     题目先按 examPaper 的规则解析一遍
 *  3. tidyPrompt / applyTidy：题目部分（表格、分栏、图片题、断行）规则解析不干净的，
 *     交给模型整理成结构；回来的结果要过校验，题号对不上、正文被改写的不采用
 *
 * 输入是 pdfLayout 按版面拼出来的行（栏间 \t），每页一组。
 */
import { parseExamPaper, isUnspokenLine, repairGroup, EXAM_PARSER_VERSION, type ExamPaper, type ExamGroup, type NoteSeg, type QuestionKind } from './examPaper.ts'
import { splitEnglishSentences } from './textSplit.ts'
import { IMG_MARK } from './docxRead.ts'

export type BookPartKind = 'listening' | 'reading' | 'writing' | 'speaking'

export interface BookPart {
  test: number
  kind: BookPartKind
  /** Section / Part / Passage / Task 的序号；口语是 0 */
  no: number
  /** 书里的叫法：Section 1、Part 1、Passage 1、Task 1 */
  label: string
  /** 题目（阅读含文章）原样的行，栏间 \t */
  lines: string[]
  /** 每一行在第几页（从 1 起），和 lines 等长 */
  linePages: number[]
  /** 听力原文，一段一个说话人 */
  script?: string[]
  /** 答案：题号 → 答案 */
  answers?: Record<number, string>
  /** 这个模块里出现的图片（Word 里的图片编号，按出现顺序） */
  figures?: string[]
  /** 写作：书后的范文（考生作文 + 考官评语），一段一条 */
  sample?: string[]
  from?: number
  to?: number
}

export interface BookSkeleton {
  tests: number
  parts: BookPart[]
}

const norm = (l: string) => l.replace(/\t/g, ' ').replace(/\s+/g, ' ').trim()

/** 页脚的「→ p. 119」「p. 96」页码指引 */
const FOOT_REF = /^(\d{1,3}\s+)?(→\s*)?p\.\s*\d+(\s+(→\s*)?p\.\s*\d+)*$/i
const Q_RANGE = /Questions?\s*(\d{1,2})\s*(?:[-–—一~]|to|and)\s*(\d{1,2})/gi
/** 页眉里单独一个词的模块名（Listening、Reading…），不是内容 */
const RUNNING_WORD = /^(Listening|R+eading|Writing|Speaking|Practice Tests?)$/i

/**
 * 标题行的识别。
 *
 * 各册的排版、扫描质量差别很大：「Test1」没空格、「READlNG PASSAGE 2」I 认成 l、
 *「W RITING TASK 1」字母间多了空格、「T E S T 1」整个拉开。所以不拿原文去比，
 * 先把空白和标点全去掉再比；大小写只用来区分「标题」和「正文里提到」
 *（正文里是 Reading Passage 1 has seven paragraphs，标题是 READING PASSAGE 1）。
 */
type Head =
  | { t: 'test'; n: number }
  | { t: 'sec'; word: 'SECTION' | 'PART'; n: number; hasQ: boolean; from?: number; to?: number }
  | { t: 'passage'; n: number }
  | { t: 'task'; n: number }
  | { t: 'skill'; k: BookPartKind }
  | { t: 'scripts' } | { t: 'keys' } | { t: 'samples' } | { t: 'general' } | { t: 'sheets' }
  | { t: 'sample'; test: number; task: number }

const squash = (x: string) => x.replace(/[\s.,:;·'’`\-—–_，。•()（）]+/g, '')
/** 没有连着的小写字母：全大写的标题（容忍个别 l、o 这类识别错的字符） */
const isCaps = (x: string) => !/[a-z]{2}/.test(x)

export function headOf(seg: string): Head | null {
  const raw = seg.replace(/\s+/g, ' ').trim()
  if (!raw || raw.length > 64) return null
  const q = squash(raw)
  let m: RegExpExecArray | null
  if ((m = /^(?:PRACTICE)?TEST(\d{1,2})WR[IL1]T[IL1]NGTASK([12])$/i.exec(q))) return { t: 'sample', test: Number(m[1]), task: Number(m[2]) }
  if (/^(?:GENERALTRAINING)?TEST[A-D]/i.test(q) && isCaps(raw)) return { t: 'general' }
  if ((m = /^(?:PRACTICE)?TEST(\d{1,2})$/i.exec(q))) return { t: 'test', n: Number(m[1]) }
  const beforeQ = raw.split(/Questions?/i)[0]
  if (isCaps(beforeQ) && (m = /^(SECTION|PART)([1-4])(QUESTIONS?.*)?$/i.exec(q)) && /SECTION|PART/.test(beforeQ)) {
    const h: Head = { t: 'sec', word: m[1].toUpperCase() as 'SECTION' | 'PART', n: Number(m[2]), hasQ: !!m[3] }
    const r = /Questions?\s*(\d{1,2})\s*[-–—一~]+\s*(\d{1,2})\s*$/i.exec(raw)
    if (r && Number(r[2]) > Number(r[1])) { h.from = Number(r[1]); h.to = Number(r[2]) }
    return h
  }
  if ((m = /^READ[IL1]NGPASSAGE([1-3])$/i.exec(q)) && (isCaps(raw) || raw.length <= 18)) return { t: 'passage', n: Number(m[1]) }
  if ((m = /^WR[IL1]T[IL1]NGTASK([12])$/i.exec(q)) && isCaps(raw)) return { t: 'task', n: Number(m[1]) }
  if (isCaps(raw) && (m = /^(?:ACADEMIC)?(LISTENING|READING|WRITING|SPEAKING)(?:KEYS?|MODULE)?$/i.exec(q))) return { t: 'skill', k: m[1].toLowerCase() as BookPartKind }
  if (/^(TAPESCRIPTS?|AUDIOSCRIPTS?|LISTENINGSCRIPTS?|RECORDINGSCRIPTS?)$/i.test(q)) return { t: 'scripts' }
  if (/^(L[IL1]STEN[IL1]NGANDREAD[IL1]NG)?ANSWERKEYS?$/i.test(q)) return { t: 'keys' }
  if (/^(MODELANDSAMPLEANSWERS|SAMPLEANSWERSFORWR?|SAMPLEWRITINGANSWERS)/i.test(q)) return { t: 'samples' }
  if (/^GENERALTRAINING/i.test(q) && !/[.?]$/.test(raw)) return { t: 'general' }
  if (/^(SAMPLEANSWERSHEETS?|ACKNOWLEDGEMENTS?)$/i.test(q)) return { t: 'sheets' }
  return null
}

interface Tok { head: Head | null; raw: string; page: number; line: number }

/**
 * 每一行切成记号。标题可能只是一行里的一栏（左页的「Questions 6—8」和右页的
 *「SECTION 2」「Questions 11-20」被拼在同一行），所以先看整行，不是标题再一栏一栏看。
 */
function tokenize(pages: string[][]): Tok[] {
  const out: Tok[] = []
  let line = 0
  pages.forEach((lines, pi) => {
    for (const raw of lines) {
      line++
      const page = pi + 1
      const whole = headOf(norm(raw))
      if (whole) { out.push({ head: whole, raw, page, line }); continue }
      const segs = raw.split('\t')
      const heads = segs.map(x => headOf(x))
      if (!heads.some(Boolean)) { out.push({ head: null, raw, page, line }); continue }
      for (let k = 0; k < segs.length; k++) {
        const h = heads[k]
        if (!segs[k].trim()) continue
        // 「SECTION 2」后面那一栏是它的「Questions 11-20」
        if (h && h.t === 'sec' && !h.hasQ && /^Questions?\s*\d/i.test((segs[k + 1] || '').trim())) {
          out.push({ head: headOf(`${segs[k]} ${segs[k + 1]}`) || h, raw: segs[k], page, line })
          k++
          continue
        }
        out.push({ head: h, raw: segs[k], page, line })
      }
    }
  })
  return out
}

/**
 * 认出一本真题的骨架。不是整本真题返回 null。
 *
 * 顺着读一遍，靠标题切换状态：试题区 → 听力原文 → 答案 → 范文（后三个的先后各册不一样）。
 * 「Test n」这一行经常识别不出来，所以套数也靠顺序推：听力第 1 段又出现了一次，就是下一套。
 */
export function splitExamBook(pages: string[][]): BookSkeleton | null {
  const toks = tokenize(pages)
  // 起点：第一个听力第 1 段的标题。目录里是「Test 1 ⇥ 10」，前言里是小写的 Part 1，都对不上
  const start = toks.findIndex(k => k.head?.t === 'sec' && k.head.n === 1 && (k.head.word === 'SECTION' || k.head.hasQ))
  if (start < 0) return null

  const parts: BookPart[] = []
  const find = (test: number, kind: BookPartKind, no: number) => parts.find(p => p.test === test && p.kind === kind && p.no === no)
  const open = (test: number, kind: BookPartKind, no: number, label: string): BookPart => {
    const existing = find(test, kind, no)
    if (existing) return existing
    const p: BookPart = { test, kind, no, label, lines: [], linePages: [] }
    parts.push(p)
    return p
  }

  type Zone = 'tests' | 'scripts' | 'keys' | 'samples' | 'skip'
  let zone: Zone = 'tests'
  let test = 1
  let skill: BookPartKind | '' = ''
  let cur: BookPart | null = null
  let st = 0                       // 听力原文区：第几套
  let lastSec = 0
  let buf: string[] | null = null  // 听力原文 / 范文正在往哪儿收
  const keyToks: Tok[] = []

  for (let i = start; i < toks.length; i++) {
    const { head: h, raw, page } = toks[i]
    const t = norm(raw)
    // Word 里的图片：记在它所在的模块上，不当文字
    if (raw.startsWith(IMG_MARK)) {
      if (zone === 'tests' && cur) (cur.figures ||= []).push(raw.slice(IMG_MARK.length))
      continue
    }

    // 区的切换，在哪个区里都认
    if (h?.t === 'scripts') { if (zone !== 'scripts') { zone = 'scripts'; st = 0; lastSec = 0; buf = null } continue }
    if (h?.t === 'keys') { zone = 'keys'; buf = null; continue }
    if (h?.t === 'samples') { if (zone !== 'samples') { zone = 'samples'; buf = null } continue }
    if (h?.t === 'sheets') { zone = 'skip'; buf = null; continue }
    if (h?.t === 'sample') {
      zone = 'samples'
      const target = find(h.test, 'writing', h.task)
      buf = target ? (target.sample ||= []) : null
      continue
    }

    if (zone === 'tests') {
      // 学术类之后的 General Training 附加题不拆（没有听力，题号、结构都另算）
      if (h?.t === 'general') { zone = 'skip'; cur = null; continue }
      if (h?.t === 'test') { if (h.n === test + 1) { test = h.n; skill = ''; cur = null } continue }
      if (h?.t === 'skill') {
        skill = h.k
        cur = skill === 'speaking' ? open(test, 'speaking', 0, 'Speaking') : null
        continue
      }
      if (h?.t === 'sec') {
        // 口语也分 PART 1–3：前面是写作 / 口语、又不带题号范围的 PART，是口语的
        const listeningHead = h.word === 'SECTION' || h.hasQ || skill === 'listening' || skill === ''
        if (!listeningHead || (skill === 'speaking' && h.word === 'PART' && !h.hasQ)) {
          if (skill !== 'speaking') { skill = 'speaking'; cur = open(test, 'speaking', 0, 'Speaking') }
          cur!.lines.push(raw); cur!.linePages.push(page)
          continue
        }
        // 第 1 段又出现：上一套做完了，这是下一套
        if (h.n === 1 && find(test, 'listening', 1) && (skill !== 'listening' || !!find(test, 'listening', 2))) { test++; }
        skill = 'listening'
        cur = open(test, 'listening', h.n, `${h.word === 'PART' ? 'Part' : 'Section'} ${h.n}`)
        if (h.from) { cur.from = h.from; cur.to = h.to }
        continue
      }
      if (h?.t === 'passage') { skill = 'reading'; cur = open(test, 'reading', h.n, `Passage ${h.n}`); continue }
      if (h?.t === 'task') { skill = 'writing'; cur = open(test, 'writing', h.n, `Task ${h.n}`); continue }
      if (!t) { if (cur && cur.lines.length) { cur.lines.push(''); cur.linePages.push(page) } continue }
      if (RUNNING_WORD.test(t) || FOOT_REF.test(t)) continue
      if (cur) { cur.lines.push(raw); cur.linePages.push(page) }
      continue
    }

    if (zone === 'scripts') {
      if (h?.t === 'general') { buf = null; continue }
      if (h?.t === 'test') { if (h.n >= st) { st = h.n; lastSec = 0 } buf = null; continue }
      if (h?.t === 'sec') {
        // 有的册听力原文不写「TEST 1」：段号从头再来就是下一套
        if (!st) st = 1
        else if (h.n <= lastSec && h.n === 1) st++
        lastSec = h.n
        const target = find(st, 'listening', h.n)
        buf = target ? (target.script ||= []) : []
        continue
      }
      if (h || RUNNING_WORD.test(t) || FOOT_REF.test(t)) continue
      if (buf) buf.push(raw)
      continue
    }

    if (zone === 'keys') { keyToks.push(toks[i]); continue }

    if (zone === 'samples') {
      if (h?.t === 'test' || h?.t === 'general') { buf = null; continue }
      if (!buf || FOOT_REF.test(t) || /^(Additional sample Writing answers|in Resource Bank)$/i.test(t)) continue
      buf.push(raw)
      continue
    }
  }
  if (!parts.some(p => p.kind === 'reading') || !parts.some(p => p.kind === 'listening')) return null

  for (const p of parts) if (p.script) p.script = cleanScript(p.script)
  for (const p of parts) {
    if (!p.sample) continue
    const paras = reflowProse(p.sample)
    if (paras.join(' ').split(/\s+/).length >= 60) p.sample = paras
    else delete p.sample
  }

  /* ---- 答案：一套一套、一页一页、一栏一栏读（左两栏听力、右两栏阅读的版面，按行读会搅在一起） ---- */
  {
    const byTest = new Map<string, string[]>()
    // 先按「TEST n」切成一套一套；General Training 的那几段不要
    const chunks: { test: number; toks: Tok[] }[] = []
    let chunk: { test: number; toks: Tok[] } | null = null
    let implicit = 0
    for (const k of keyToks) {
      if (k.head?.t === 'general') { chunk = { test: 0, toks: [] }; continue }
      if (k.head?.t === 'test') {
        if (!chunk || chunk.test !== k.head.n) { chunk = { test: k.head.n, toks: [] }; chunks.push(chunk) }
        continue
      }
      // 没有「TEST n」这一行的：又从听力开始就是下一套
      const again = (k.head?.t === 'skill' && k.head.k === 'listening') || /^Section\s*1\s*,/i.test(norm(k.raw).split(' ⇥ ')[0])
      if (!chunk || (chunk.test === implicit && again && chunk.toks.some(x => /^Read[il1]ng Passage/i.test(x.raw.trim()) || (x.head?.t === 'skill' && x.head.k === 'reading')))) {
        if (!chunk || chunk.test === implicit) { implicit++; chunk = { test: implicit, toks: [] }; chunks.push(chunk) }
      }
      chunk.toks.push(k)
    }
    for (const ch of chunks) {
      if (!ch.test) continue
      let ks: '' | 'listening' | 'reading' = ''
      const pagesOf = new Map<number, Tok[]>()
      for (const k of ch.toks) { if (!pagesOf.has(k.page)) pagesOf.set(k.page, []); pagesOf.get(k.page)!.push(k) }
      for (const list of pagesOf.values()) {
        // 行 → 栏（带行号，后面并栏时要按行排回去）
        const cols: { row: number; text: string }[][] = []
        const lineOf = new Map<number, Tok[]>()
        for (const k of list) { if (!lineOf.has(k.line)) lineOf.set(k.line, []); lineOf.get(k.line)!.push(k) }
        for (const [row, toksOfRow] of lineOf) {
          const segs = toksOfRow.length === 1 ? toksOfRow[0].raw.split('\t') : toksOfRow.map(k => k.raw)
          segs.forEach((x, c) => { if (x.trim()) (cols[c] ||= []).push({ row, text: x.trim() }) })
        }
        // 只有零星几个字的栏（缩进的「D」「E」、答案的后半截）并回它左边那一栏
        const major: { row: number; text: string }[][] = []
        for (const col of cols) {
          if (!col) continue
          const numbered = col.filter(x => /^\d{1,2}(\s|&|[A-Za-z(£$])|^(Section|Part|Read[il1]ng Passage)\s*\d/i.test(x.text)).length
          if (!major.length || numbered >= 3 || numbered >= col.length * 0.5) major.push(col.slice())
          else major[major.length - 1].push(...col)
        }
        for (const col of major) {
          col.sort((a, b) => a.row - b.row)
          for (const { text: x } of col) {
            const h = headOf(x)
            if (h?.t === 'skill' && (h.k === 'listening' || h.k === 'reading')) { ks = h.k; continue }
            if (h?.t === 'keys') continue
            if (/^(Section|Part)\s*\d\s*,/i.test(x)) ks = 'listening'
            else if (/^Read[il1]ng Passage\s*\d/i.test(x)) ks = 'reading'
            if (!ks || RUNNING_WORD.test(x)) continue
            const key = `${ch.test}:${ks}`
            if (!byTest.has(key)) byTest.set(key, [])
            byTest.get(key)!.push(x)
          }
          if (ks && byTest.has(`${ch.test}:${ks}`)) byTest.get(`${ch.test}:${ks}`)!.push('')
        }
      }
    }
    for (const [k, lines] of byTest) {
      const [t, sk] = k.split(':')
      const keyed = parseKeyLines(lines)
      for (const p of parts) {
        if (p.test !== Number(t) || p.kind !== sk) continue
        const [from, to] = partRange(p)
        const got: Record<number, string> = {}
        for (let n = from; n <= to; n++) if (keyed[n]) got[n] = keyed[n]
        if (Object.keys(got).length) p.answers = got
      }
    }
  }

  for (const p of parts) {
    const [from, to] = partRange(p)
    if (from) { p.from = from; p.to = to }
    while (p.lines.length && !p.lines[p.lines.length - 1]) { p.lines.pop(); p.linePages.pop() }
  }
  // 只有标题、没有内容的（识别出来的空壳）不要
  const kept = parts.filter(p => p.lines.some(l => l.trim()) || p.script?.length)
  return { tests: Math.max(...kept.map(p => p.test)), parts: kept }
}

/** 存在试题里的原始文字还原成模块（重新整理时用） */
export function partOfExam(exam: ExamPaper): BookPart | null {
  const s = exam.part
  if (!s) return null
  const lines = s.text.split('\n')
  return { test: s.test, kind: s.kind, no: s.no, label: s.label, from: s.from, to: s.to, lines, linePages: lines.map(() => 0) }
}

/** 这个模块的题号范围：标题行写了就用标题的，否则取里面所有「Questions a–b」的最小最大 */
export function partRange(p: BookPart): [number, number] {
  if (p.from && p.to) return [p.from, p.to]
  let from = 0
  let to = 0
  for (const l of p.lines) {
    for (const m of norm(l).matchAll(Q_RANGE)) {
      const a = Number(m[1])
      const b = Number(m[2])
      if (b < a || b > 45) continue
      from = from ? Math.min(from, a) : a
      to = Math.max(to, b)
    }
  }
  return [from, to]
}

/* ------------------------------------------------------------------ */
/* 听力原文                                                             */
/* ------------------------------------------------------------------ */

/** 新版剑雅的说话人是小型大写字母，提出来是小写（peter:） */
const SPEAKER = /^([A-Za-z][A-Za-z.'’]{0,14}(?: [A-Za-z][A-Za-z.'’]{0,14}){0,2}|[A-Z]{1,3}\d?)\s*:\s+(\S.*)$/
/** 说话人对照（R = Receptionist）、分隔线 */
const LEGEND = /^[A-Z]{1,3}\d?\s*=\s*[A-Za-z]/
const RULE_LINE = /^[-_=–—.\s]{6,}$/

/**
 * 听力原文：续行接回上一个说话人，一人一段；页边的 Q27 标记去掉。
 * 独白没有说话人，按空行和句末分段。
 */
export function cleanScript(lines: string[]): string[] {
  const out: string[] = []
  let open = false
  for (const raw of lines) {
    const t = raw.split('\t').map(s => s.trim())
      .filter(s => s && !/^(Q\d{1,2}(\s*(and|&|,|-|–)\s*Q?\d{1,2})*|Example|Repeat)$/i.test(s))
      .join(' ').replace(/\s+/g, ' ').trim()
    if (!t) { open = false; continue }
    if (RULE_LINE.test(t)) { open = false; continue }
    if (LEGEND.test(t)) { out.push(t); open = false; continue }
    const sp = SPEAKER.exec(t)
    // 「Note: …」「Remember: …」这类不是说话人：名字后面得像一句话的开头
    if (sp && !/^(note|nb|example|remember|answer|question)$/i.test(sp[1])) {
      const name = /^[a-z]/.test(sp[1]) ? sp[1].replace(/\b[a-z]/g, c => c.toUpperCase()) : sp[1]
      out.push(`${name}: ${sp[2]}`)
      open = true
      continue
    }
    if (open && out.length) {
      const prev = out[out.length - 1]
      out[out.length - 1] = /-$/.test(prev) && /^[a-z]/.test(t) ? prev + t : `${prev} ${t}`
    } else {
      out.push(t)
      open = true
    }
  }
  return out
}

/* ------------------------------------------------------------------ */
/* 答案表                                                               */
/* ------------------------------------------------------------------ */

/**
 * 答案表 → 题号 → 答案。
 *
 * 书里的答案表两三栏并排，旁边还可能夹着解题说明（剑 1），所以不能逐行硬读：
 *  - 每一栏单独成一串，「26 talk//give a talk」一行一题，紧跟着的非题号短行是上一题的续行
 *  - 题号必须接得上（1，或者前一题已经有答案，或者是「Questions 9-15」的起点）才算数，
 *    解题说明里「11 years before…」这种句子不会被当成第 11 题
 *  - 「21&22 IN EITHER ORDER」后面跟两个字母的写法（新版剑雅）记成两题同一个答案 B,D
 */
export function parseKeyLines(lines: string[]): Record<number, string> {
  interface Cand { n: number; text: string; col: number; at: number; run?: boolean }
  const cands: Cand[] = []
  const starts = new Set<number>([1])
  const open: (Cand | null)[] = []
  const pair: ({ a: number; b: number; got: string[] } | null)[] = []
  const pairs: { a: number; b: number; got: string[] }[] = []
  // 「7」单独一行、答案「41」在下一行（答案本身是数字时两栏分开了）：并成一行
  const joined: string[] = []
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    const next = lines[i + 1] || ''
    if (/^\s*\d{1,2}\s*$/.test(l) && next.trim() && !next.includes('\t') && !/^\s*\d{1,2}(\s+\S|[A-Za-z(£$])/.test(next)) { joined.push(`${l.trim()} ${next.trim()}`); i++ }
    else joined.push(l)
  }
  let order = 0
  for (const raw0 of joined) {
    // 行首题号里的 l / I / O 是 1 / 0 认错了（l0 → 10，2l → 21）
    const raw = raw0.replace(/^(\s*)([lI|]\d|\d[lI|]|[lI|][Oo]|\d[Oo])(?=\s)/, (_, sp, d) => sp + d.replace(/[lI|]/g, '1').replace(/[Oo]/g, '0'))
    if (!raw.trim()) { open.length = 0; continue }
    for (const m of norm(raw).matchAll(Q_RANGE)) starts.add(Number(m[1]))
    // 「7 ⇥ 41」：答案本身是数字时题号和答案被分成了两栏，先并回去
    const segs: string[] = []
    for (const s of raw.split('\t')) {
      const prev = segs[segs.length - 1]
      if (prev != null && /^\d{1,2}$/.test(prev.trim()) && s.trim() && !/^\d{1,2}\s+\S/.test(s.trim())) segs[segs.length - 1] = `${prev.trim()} ${s.trim()}`
      else segs.push(s)
    }
    segs.forEach((seg, col) => {
      const l = seg.trim()
      if (!l) return
      const two = /^(\d{1,2})\s*(?:&|and)\s*(\d{1,2})\b\s*(.*)$/i.exec(l)
      if (two) {
        const letters = (two[3].match(/\b[A-L]\b/g) || [])
        const pr = { a: Number(two[1]), b: Number(two[2]), got: /EITHER|ANY/i.test(two[3]) ? [] : letters }
        pairs.push(pr)
        pair[col] = pr.got.length >= 2 ? null : pr
        open[col] = null
        return
      }
      if (pair[col] && /^[A-L]$/.test(l)) {
        pair[col]!.got.push(l)
        if (pair[col]!.got.length >= 2) pair[col] = null
        return
      }
      pair[col] = null
      // 「26 talk」「2A」都认；「10,000」「1-8」「4.30」不是题号
      const m = /^(\d{1,2})(?:[.)]\s+|\s+|(?=[A-Za-z(£$“"]))(.+)$/.exec(l)
      if (m && Number(m[1]) >= 1 && Number(m[1]) <= 45) {
        const c: Cand = { n: Number(m[1]), text: m[2].trim(), col, at: order++ }
        cands.push(c)
        open[col] = c
        return
      }
      // 竖排的「in any order」不是答案
      if (/^(in|any|order|(in )?(either|any) order)$/i.test(l)) return
      const c = open[col]
      // 「with capital letters)」是隔壁栏括号说明的后半截，不接
      const strayNote = l.includes(')') && !l.includes('(') && !/\([^)]*$/.test(c?.text || '')
      if (c && l.length < 50 && !strayNote && !/^[•·“"'‘(]|^(Section|Part|Questions?|Reading|READING|Suggested|If you)\b/.test(l) && !/[.?!]$/.test(c.text)) c.text = `${c.text} ${l}`
      else open[col] = null
    })
  }
  const out: Record<number, string> = {}
  for (const p of pairs) if (p.got.length) { out[p.a] = p.got.join(','); out[p.b] = p.got.join(',') }
  // 前后紧挨着的候选题号连续（12、13、14）：是答案表里的一段，中间缺一两个题号也不影响它
  cands.forEach((c, i) => {
    const prev = cands[i - 1]
    const next = cands[i + 1]
    c.run = (!!prev && prev.col === c.col && prev.n === c.n - 1) || (!!next && next.col === c.col && next.n === c.n + 1)
  })
  // 题号接得上的才收；同一题号有几个候选时取最短的（说明文字比答案长）
  for (let changed = true; changed;) {
    changed = false
    const ready = cands.filter(c => !out[c.n] && (starts.has(c.n) || out[c.n - 1] || (c.run && c.text.length <= 60)))
    const best = new Map<number, Cand>()
    for (const c of ready) { const b = best.get(c.n); if (!b || c.text.length < b.text.length) best.set(c.n, c) }
    for (const [n, c] of best) { out[n] = c.text.replace(/\s+/g, ' ').replace(/^([A-L])\s+(in|any|order|either|way|round)\b.*$/, '$1').trim(); changed = true }
  }
  return out
}

/* ------------------------------------------------------------------ */
/* 题目、文章                                                           */
/* ------------------------------------------------------------------ */

const CLOSED = /[.!?:;…。！？][”"’')\]]*$/
const GROUP_HEAD = /^Questions?\s+\d{1,2}(\s*(?:[-–—]|to|and)\s*\d{1,2})?$/i

/**
 * 分栏行拆开：
 *  - 「A a briefcase ⇥ C a handbag」「B a suitcase ⇥ D a wallet」→ A、B、C、D 各一行
 *  - 其它的栏（表单的「Name: ⇥ Mary」）并成一行
 */
export function unfoldColumns(lines: string[]): string[] {
  const out: string[] = []
  const OPT = /^([A-L])\s+\S/
  let i = 0
  while (i < lines.length) {
    const segs = lines[i].split('\t').map(s => s.trim()).filter(Boolean)
    if (segs.length >= 2 && segs.every(s => OPT.test(s))) {
      const block: string[][] = []
      while (i < lines.length) {
        const s = lines[i].split('\t').map(x => x.trim()).filter(Boolean)
        if (!s.length || !s.every(x => OPT.test(x))) break
        block.push(s)
        i++
      }
      const flat = block.flat()
      flat.sort((a, b) => a.charCodeAt(0) - b.charCodeAt(0))
      out.push(...flat)
      continue
    }
    out.push(segs.join('  '))
    i++
  }
  return out
}

/**
 * 文章断行接成段。
 * 书里一行四十来个字符就换行，段落之间有的只靠缩进。判断「这一行是段末」：
 * 已经收句，并且明显比前后行短；空行处如果上一行收句了，也算段末。
 */
export function reflowProse(lines: string[]): string[] {
  const src = lines.map(l => l.replace(/\t/g, ' ').replace(/\s+/g, ' ').trim())
  const out: string[] = []
  let cur = ''
  const end = () => { if (cur) out.push(cur); cur = '' }
  for (let i = 0; i < src.length; i++) {
    const l = src[i]
    if (!l) { if (cur && CLOSED.test(cur)) end(); continue }
    // 段标（A、B、C）独立成段
    if (/^[A-Z]$/.test(l)) { end(); out.push(l); continue }
    cur = !cur ? l : /[a-z]-$/.test(cur) && /^[a-z]/.test(l) ? cur + l : `${cur} ${l}`
    const around = Math.max(src[i - 1]?.length || 0, src[i + 1]?.length || 0)
    if (CLOSED.test(l) && l.length < around * 0.8) end()
  }
  end()
  return out
}

/**
 * 题目行在交给 examPaper 解析之前的整理（书的排版和做题网站不一样）：
 *  - 空位「(6) ……」「… (4) …」「6 ______」统一成单独的题号，后面按空位处理
 *  - Example 连同它的题干、选项并成一行说明，免得示例的选项被当成整组的选项表
 *  - 图片选项下面那一行「A B C D」去掉
 */
export function questionLines(lines: string[]): string[] {
  const DOTS = '(?:[.…_]\\s?){3,}'
  const flat = unfoldColumns(lines).map(l => l
    .replace(new RegExp(`(?:${DOTS})?\\s*\\((\\d{1,2})\\)\\s*(?:${DOTS})?`, 'g'), ' $1 ')
    .replace(new RegExp(`(^|\\s)(\\d{1,2})\\s*${DOTS}`, 'g'), '$1$2 ')
    .replace(new RegExp(DOTS, 'g'), ' ')
    .replace(/\s+/g, ' ').trim())
  const out: string[] = []
  for (let i = 0; i < flat.length; i++) {
    const l = flat[i]
    if (!l) continue
    if (/^[A-H]( +[A-H]){2,}$/.test(l)) continue
    if (/^Example\b/i.test(l)) {
      const buf = [l]
      while (i + 1 < flat.length && flat[i + 1] && !/^\d{1,2}(\s|$)/.test(flat[i + 1]) && !GROUP_HEAD.test(flat[i + 1]) && buf.length < 7) buf.push(flat[++i])
      out.push(buf.join(' '))
      continue
    }
    out.push(l)
  }
  return out
}

const TITLES: Record<BookPartKind, string> = { listening: '听力', reading: '阅读', writing: '写作', speaking: '口语' }

/** 文件名里的册数 →「剑17」。各册的章节名都是 Test 1 听力 Part 1，带上它才分得开 */
export function bookTag(name: string): string {
  const m = /(?:剑桥?雅思(?:真题)?|剑雅?|Cambridge\s*(?:IELTS)?|IELTS)\s*(\d{1,2})(?!\d)/i.exec(name)
  return m ? `剑${Number(m[1])}` : ''
}

export function partTitle(p: BookPart, tag = ''): string {
  if (tag) return `${tag} ${partTitle(p)}`
  return p.kind === 'speaking' ? `Test ${p.test} ${TITLES.speaking}` : `Test ${p.test} ${TITLES[p.kind]} ${p.label}`
}

/**
 * 阅读：文章和题目分开。
 * 多数是文章在前；「段落标题」题型是题目在前、文章在后 —— 这时最后一个题组的末尾会拖着整篇文章，
 * 从那里切出来。
 */
function splitReading(lines: string[]): { intro: string[]; passage: string[]; questions: string[] } {
  const isHead = (l: string) => GROUP_HEAD.test(norm(l))
  const first = lines.findIndex(isHead)
  if (first < 0) return { intro: [], passage: lines, questions: [] }
  const wordsOf = (ls: string[]) => ls.join(' ').split(/\s+/).filter(Boolean).length
  let head = lines.slice(0, first)
  // 开头的「You should spend about 20 minutes on Questions 1–13…」
  const intro: string[] = []
  while (head.length && (!head[0].trim() || /You should spend|which (are|is) based on|Reading Passage \d|^Passage \d below/i.test(norm(head[0])))) {
    const l = head.shift()!
    if (l.trim()) intro.push(norm(l))
  }
  if (wordsOf(head) >= 150) return { intro, passage: head, questions: lines.slice(first) }

  // 题目在前：从末尾往回找成片的长行
  let cut = lines.length
  let prose = 0
  for (let i = lines.length - 1; i > first; i--) {
    const t = norm(lines[i])
    if (isHead(t)) break
    const w = t.split(' ').filter(Boolean).length
    if (!t || w >= 6 || /^[A-Z]$/.test(t) || (CLOSED.test(t) && w >= 1)) { if (t) prose += w; cut = i; continue }
    // 文章标题：短、不收句，下面是正文
    if (w <= 12 && !CLOSED.test(t) && prose >= 250) { cut = i }
    break
  }
  if (prose >= 250) return { intro, passage: lines.slice(cut), questions: [...head, ...lines.slice(first, cut)] }
  return { intro, passage: head, questions: lines.slice(first) }
}

/** 题目要不要配原书的图：图片选择题（一行只有 A B C D）、地图、图表、流程图 */
export function figurePages(p: BookPart): number[] {
  const pages = new Set<number>()
  if (p.kind === 'writing' && p.no === 1) for (const n of p.linePages) pages.add(n)
  p.lines.forEach((l, i) => {
    const t = norm(l)
    if (/^[A-H]( [A-H]){2,}$/.test(t) && l.includes('\t')) pages.add(p.linePages[i])
    if (/\b(Label the|map|plan|diagram|picture|chart|graph|flow[- ]?chart|illustration|floor plan)\b/i.test(t) && /\b(below|above|following|Label|Which|shows?)\b/i.test(t)) {
      pages.add(p.linePages[i])
    }
  })
  return [...pages].sort((a, b) => a - b)
}

/**
 * 一个模块按规则解析成试题。
 * 结果里题目部分可能还粗糙（表格、图片题），留给 AI 整理；正文、原文、答案这一步就是最终的。
 */
export function partToExam(p: BookPart, bookTitle = ''): ExamPaper {
  const title = [bookTitle, partTitle(p)].filter(Boolean).join(' ')
  const base: ExamPaper = {
    v: EXAM_PARSER_VERSION, type: p.kind === 'speaking' ? 'reading' : p.kind, title, intro: '', passageTitle: '', passage: '', groups: [], src: 'book',
    part: { test: p.test, kind: p.kind, no: p.no, label: p.label, from: p.from, to: p.to, text: p.lines.join('\n') }
  }
  if (p.answers && Object.keys(p.answers).length) base.answerKey = p.answers

  if (p.kind === 'writing') {
    // 「Write at least 150 words.」之后是图表里的字，留给配图
    const last = p.lines.findIndex(l => /at least \d+ words/i.test(l))
    const prompt = reflowProse(unfoldColumns(last >= 0 ? p.lines.slice(0, last + 1) : p.lines))
    const sample = (p.sample || []).join('\n\n')
    if (!sample) return { ...base, prompt }
    const band = /Band\s+\d(?:\.\d)?/i.exec(sample)
    const label = band ? band[0].replace(/\s+/g, ' ') : 'Sample'
    return { ...base, prompt, passage: sample, passageTitle: label, essays: [{ label, text: sample }], essayIndex: 0 }
  }
  if (p.kind === 'speaking') {
    return { ...base, passage: reflowProse(unfoldColumns(p.lines)).join('\n\n') }
  }

  let qLines = p.lines
  let passage = ''
  let passageTitle = ''
  let intro = ''
  if (p.kind === 'reading') {
    const r = splitReading(p.lines)
    intro = r.intro.join(' ')
    const body = r.passage.slice()
    while (body.length && !body[0].trim()) body.shift()
    // 第一行短、不收句、后面隔着正文：文章标题
    const t0 = norm(body[0] || '')
    if (t0 && t0.split(' ').length <= 14 && !CLOSED.test(t0)) { passageTitle = t0; body.shift() }
    passage = reflowProse(body).join('\n\n')
    qLines = r.questions
  } else {
    passage = (p.script || []).join('\n\n')
  }

  const [from, to] = partRange(p)
  let raw = questionLines(qLines).join('\n')
  // 新版 Part 1、Part 4 整段一个题组，题号范围写在「PART 1 Questions 1–10」那一行里
  if (from && !/^Questions?\s+\d/im.test(raw)) raw = `Questions ${from}-${to}\n${raw}`
  else if (from && !/^Questions?\s+\d/i.test(raw.trimStart())) {
    const first = raw.search(/^Questions?\s+\d/im)
    const lead = raw.slice(0, first)
    const m = /^Questions?\s+(\d{1,2})/im.exec(raw.slice(first))
    // 第一个题组标题之前还有带空位的内容：补一个标题
    if (m && Number(m[1]) > from && /(^|\s)\d{1,2}(\s|$)/.test(lead)) raw = `Questions ${from}-${Number(m[1]) - 1}\n${raw}`
  }
  const parsed = /Questions?\s+\d/i.test(raw) ? parseExamPaper(`${title}\n${raw}`, title, { keepLines: true }) : null
  const groups = parsed?.groups || []
  if (p.kind === 'listening' && groups[0]) groups[0].section = p.label
  return { ...base, intro, passageTitle, passage, groups }
}

/**
 * 正文分句，一段一段分。
 * 通用的分句是把全文接成一行再按句号切，听力原文里没有句号收尾的行
 *（R = Receptionist、被打断的半句话）会和下一个人的话粘成一句。
 */
export function passageSentences(passage: string): { en: string; zh: string; para?: boolean; noAlign?: boolean }[] {
  const out: { en: string; zh: string; para?: boolean; noAlign?: boolean }[] = []
  for (const para of passage.split(/\n{2,}/)) {
    const t = para.replace(/\s+/g, ' ').trim()
    if (!t) continue
    const parts = isUnspokenLine(t) ? [t] : splitEnglishSentences(t)
    parts.forEach((en, i) => out.push({ en, zh: '', ...(i === 0 ? { para: true } : {}), ...(isUnspokenLine(en) ? { noAlign: true } : {}) }))
  }
  return out
}

/* ------------------------------------------------------------------ */
/* 目录分级、多篇范文                                                    */
/* ------------------------------------------------------------------ */

const KIND_OF: Record<string, BookPartKind> = { 听力: 'listening', 阅读: 'reading', 写作: 'writing', 口语: 'speaking' }

/**
 * 章节名拆成两级：套题 + 模块。目录按它分级；认不出来的返回 null，照普通章节排。
 *
 * 写法不用很严格，认得出「Test 几」和后面是哪个模块就行：
 *   剑17 Test 1 听力 Part 1 / 剑雅19Test 1-Passage 1 / C19 Test1 Reading Passage 2 / 剑5 Test 2 口语
 * 没写「听力 / 阅读」的按单位推：Passage 是阅读，Section、Part 是听力，Task 是写作。
 */
export function chapterGroup(title: string): { set: string; kind: BookPartKind; kindName: string; short: string; no: number } | null {
  const m = /^(.*?)(?<![A-Za-z])Test\s*(\d+)\s*[-–—·:：,，_]*\s*(.*)$/i.exec(String(title || '').trim())
  if (!m) return null
  let rest = m[3].trim()
  let kind: BookPartKind | '' = ''
  const named = /^(听力|阅读|写作|口语|Listening|Reading|Writing|Speaking)\s*[-–—·:：]?\s*/i.exec(rest)
  if (named) {
    const w = named[1].toLowerCase()
    kind = KIND_OF[named[1]] || (w as BookPartKind)
    rest = rest.slice(named[0].length).trim()
  } else if (/^Passage\b/i.test(rest)) kind = 'reading'
  else if (/^(Section|Part)\b/i.test(rest)) kind = 'listening'
  else if (/^Task\b/i.test(rest)) kind = 'writing'
  if (!kind) return null
  const kindName = { listening: '听力', reading: '阅读', writing: '写作', speaking: '口语' }[kind]
  const prefix = m[1].replace(/[\s\-–—·:：,，_]+$/, '')
  const no = /(\d+)\s*$/.exec(rest)
  return { set: `${prefix} Test ${Number(m[2])}`.trim(), kind, kindName, short: `${kindName} ${rest}`.trim(), no: no ? Number(no[1]) : 0 }
}

/**
 * 书里的套题章节排成固定顺序：册 → 套 → 听力、阅读、写作、口语 → 序号。
 * 一部分一部分导进来的（这次贴听力 Section 3，下次贴阅读 Passage 1），只要章节名是
 *「剑5 Test 2 听力 Section 3」这个格式，就会落到它那一套里该在的位置。
 * 不是这个格式的章节留在原来的位置不动。
 */
export function sortSetChapters<T extends { id: string; title: string }>(chapters: T[]): string[] {
  const KINDS: BookPartKind[] = ['listening', 'reading', 'writing', 'speaking']
  const keyed = chapters.map((c, i) => {
    const g = chapterGroup(c.title)
    if (!g) return null
    const nums = (g.set.match(/\d+/g) || []).map(Number)
    // 「剑5 Test 2」→ 册 5、套 2；没有册号的「Test 2」→ 册 0
    const book = nums.length >= 2 ? nums[nums.length - 2] : 0
    const test = nums[nums.length - 1] || 0
    return { id: c.id, i, key: [book, test, KINDS.indexOf(g.kind), g.no, i], prefix: g.set.replace(/\d+\s*Test\s*\d+$/i, '').trim() }
  })
  const sorted = keyed.filter((k): k is NonNullable<typeof k> => !!k).sort((a, b) => {
    if (a.prefix !== b.prefix) return a.prefix < b.prefix ? -1 : 1
    for (let k = 0; k < a.key.length; k++) if (a.key[k] !== b.key[k]) return a.key[k] - b.key[k]
    return 0
  })
  let n = 0
  return chapters.map((c, i) => (keyed[i] ? sorted[n++].id : c.id))
}

interface EssayHost {
  sentences: any[]
  marks?: any[]
  rawEnglish: string
  exam?: ExamPaper
}
type Essay = NonNullable<ExamPaper['essays']>[number]

/** 范文列表。老数据只有一篇、直接放在 passage 里，这里补成列表 */
export function essaysOf(exam: ExamPaper): Essay[] {
  if (exam.essays?.length) return exam.essays
  return exam.passage.trim() ? [{ label: exam.passageTitle || '范文', text: exam.passage }] : []
}

function loadEssay<T extends EssayHost>(art: T, list: Essay[], i: number): T {
  const exam = art.exam!
  if (!list.length) {
    return { ...art, sentences: [], marks: [], rawEnglish: '', exam: { ...exam, essays: [], essayIndex: 0, passage: '', passageTitle: '' } }
  }
  const at = Math.max(0, Math.min(list.length - 1, i))
  const t = list[at]
  return {
    ...art,
    sentences: (t.sentences as any[] | undefined) || passageSentences(t.text),
    marks: (t.marks as any[] | undefined) || [],
    rawEnglish: t.text,
    exam: { ...exam, essays: list, essayIndex: at, passage: t.text, passageTitle: t.label }
  }
}

/** 当前这篇的译文、划线存回列表 */
function stashEssay(art: EssayHost): { list: Essay[]; cur: number } {
  const list = essaysOf(art.exam!).map(e => ({ ...e }))
  const cur = Math.max(0, Math.min(list.length - 1, art.exam!.essayIndex || 0))
  if (list.length) list[cur] = { ...list[cur], sentences: art.sentences, marks: art.marks || [] }
  return { list, cur }
}

/** 切到第 i 篇范文 */
export function switchEssay<T extends EssayHost>(art: T, i: number): T {
  if (!art.exam) return art
  const { list } = stashEssay(art)
  return loadEssay(art, list, i)
}

/** 加一篇范文并切过去；同名的替换 */
export function addEssay<T extends EssayHost>(art: T, label: string, text: string): T {
  if (!art.exam) return art
  const body = text.split(/\n+/).map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n\n')
  const { list } = stashEssay(art)
  const name = label.trim() || `范文 ${list.length + 1}`
  let at = list.findIndex(e => e.label === name)
  if (at >= 0) list[at] = { label: name, text: body }
  else { list.push({ label: name, text: body }); at = list.length - 1 }
  return loadEssay(art, list, at)
}

/** 删掉第 i 篇范文 */
export function removeEssay<T extends EssayHost>(art: T, i: number): T {
  if (!art.exam) return art
  const { list, cur } = stashEssay(art)
  if (i < 0 || i >= list.length) return art
  list.splice(i, 1)
  return loadEssay(art, list, i < cur ? cur - 1 : Math.min(cur, list.length - 1))
}

/* ------------------------------------------------------------------ */
/* 贴进来的整段内容（Agent 的 pasteToChapter 用）：听力原文、题目、答案      */
/* ------------------------------------------------------------------ */

const CJK = /[\u4e00-\u9fff]/

/**
 * 刷题网站「精听」页整页复制下来的听力原文：
 *   前面一串「第 N 句 — 4.32s」和按钮文字，然后每句是「N:」、英文、空行、译文。
 *   第 1 句前面没有「1:」，紧跟在快捷键说明那一行后面。
 * 返回一句一条（带译文）；不是这个格式返回 null。
 */
export function parseDictation(text: string): { en: string; zh: string }[] | null {
  const lines = text.replace(/\r\n/g, '\n').split('\n').map(l => l.trim())
  const marks: number[] = []
  lines.forEach((l, i) => { if (/^\d{1,3}[:：]$/.test(l)) marks.push(i) })
  if (marks.length < 2) return null
  const NOISE = /^(第\s*\d+\s*句|句子列表|句子精听|全文精听|播放一次|速度\s*X|\d{1,2}:\d{2}\s*\/\s*\d{1,2}:\d{2}|显示\s*\/\s*隐藏|logo\b|精听听写|原文纠错|下载音频|结束训练)/
  // 第 1 句：第一个「N:」之前、最后一行界面文字之后
  let first = 0
  for (let i = 0; i < marks[0]; i++) if (NOISE.test(lines[i]) || /快捷键|重播/.test(lines[i])) first = i + 1
  const bounds = [first, ...marks.map(i => i + 1)]
  const ends = [...marks, lines.length]
  const out: { en: string; zh: string }[] = []
  bounds.forEach((from, k) => {
    const body = lines.slice(from, ends[k]).filter(l => l && !NOISE.test(l))
    const en = body.filter(l => !CJK.test(l)).join(' ').replace(/\s+/g, ' ').trim()
    const zh = body.filter(l => CJK.test(l)).join('').trim()
    if (en) out.push({ en, zh })
  })
  return out.length >= 3 ? out : null
}

/** 贴进来的是什么：听力原文、题目、还是答案 / 解析 */
export function supplementKind(text: string): 'transcript' | 'questions' | 'answers' {
  if (parseDictation(text)) return 'transcript'
  const hasInstr = /\b(Complete the|Choose (the correct|TWO|THREE)|Write (ONE|NO MORE THAN|TWO)|Do the following statements|Label the|Match each|Which paragraph)\b/.test(text)
  if (/Questions?\s+\d{1,2}/.test(text) && hasInstr) return 'questions'
  return 'answers'
}

/**
 * 「1 TRUE」「2. B」「第3题：library」这样一行一题的答案。带解析的长句子不在这里认（交给模型）。
 * 只收题号在 [from, to] 里的。
 */
export function parseAnswerLines(text: string, from: number, to: number): Record<number, string> {
  const out: Record<number, string> = {}
  for (const raw of text.replace(/\r\n/g, '\n').split('\n')) {
    const m = /^\s*(?:Q|第)?\s*(\d{1,2})\s*(?:题)?\s*(?:[.、:：)\]]\s*|\s+)(\S.{0,58})$/.exec(raw.replace(/\t/g, ' '))
    if (!m) continue
    const n = Number(m[1])
    const v = m[2].replace(/^(答案|Answer)\s*[:：]?\s*/i, '').trim()
    if (n < from || n > to || !v || CJK.test(v) || out[n]) continue
    out[n] = v
  }
  return out
}

/* ------------------------------------------------------------------ */
/* AI 整理                                                              */
/* ------------------------------------------------------------------ */

export const TIDY_SYSTEM = '你是雅思试题排版助手。把从 PDF 提取的一段试题整理成结构化 JSON。只输出 JSON，不要解释，不要代码块标记。'

/**
 * 整理一个模块的题目（阅读连同文章）。
 * 文字里的宽空格是原书的分栏或表格列。
 */
export function tidyPrompt(p: BookPart, exam: ExamPaper): string {
  const [from, to] = partRange(p)
  const text = p.lines.map(l => l.replace(/\t/g, '    ')).join('\n').replace(/\n{3,}/g, '\n\n')
  const wantPassage = p.kind === 'reading'
  return `下面是一本雅思真题里「${partTitle(p)}」的原始文字，由 PDF 按版面提取，可能有：断行、表格和分栏被压成一行（宽空格处是列的分界）、OCR 错字、页眉页码残留。题号范围 ${from || '?'}–${to || '?'}。

整理成这个 JSON：
{
  ${wantPassage ? `"passageTitle": "文章标题",
  "passage": ["自然段1", "自然段2"],
  ` : ''}"groups": [
    {
      "title": "Questions 1-5",
      "from": 1, "to": 5,
      "kind": "choice | tfng | ynng | fill | match | other",
      "instructions": ["答题说明，一句一条，原文"],
      "choices": [{"key": "A", "text": "……"}],
      "notesTitle": "表格/笔记/摘要的标题",
      "notes": ["Name: Mary {{6}}", "表格一行写成：列1 | 列2 {{7}} | 列3"],
      "items": [{"no": 1, "text": "题干", "options": [{"key": "A", "text": "……"}]}],
      "figure": false
    }
  ]
}

规则：
1. 所有英文照抄原文，不改写、不翻译、不补充；只修正明显的 OCR 错字和被断开的单词。
2. kind：单选/多选 choice；TRUE/FALSE/NOT GIVEN 用 tfng；YES/NO/NOT GIVEN 用 ynng；笔记、表格、摘要、句子、流程图填空用 fill；配对（段落标题、人名、分类）用 match；其它 other。
3. fill：整段笔记放进 notes，一行一条，空位写成 {{题号}}（原文里的 (6) ……、6 ____ 都换成 {{6}}）；这时 items 留空数组。有选词框的把词放进 choices。
4. choice：每道题一个 item（题号放 no，题干放 text，不带题号），该题自己的 A–D 选项放进这道题的 options；不要把题干写进 instructions，也不要把几道题的选项合成一张 choices。只有「Choose TWO letters」这种几个题号共用一张选项表、没有逐题题干的，选项才放进 choices、items 留空。
5. tfng / ynng / match：每道题一个 item，只有题干；match 的选项表放进 choices。
6. Example 示例保留在 instructions 里，写成「Example: …… Answer: ……」。
7. 题目依赖原书图片（图片选项、地图、图表、流程图）的题组 "figure": true。
8. 没有的字段省略。每个题号只出现一次，${from || 1} 到 ${to || '最后一题'} 都要有。${wantPassage ? `
9. passage 是文章正文，按原书自然段切开；有段落字母（A、B、C）的，字母写在该段开头，如 "A  ……"。不要把题目混进正文。` : ''}

原始文字：
${text}`
}

interface TidyGroup {
  title?: string; from?: number; to?: number; kind?: string
  instructions?: string[]; choices?: { key: string; text: string }[]
  notesTitle?: string; notes?: string[]
  items?: { no: number; text?: string; options?: { key: string; text: string }[] }[]
  figure?: boolean
}

function noteSegs(line: string): NoteSeg[] {
  const out: NoteSeg[] = []
  let last = 0
  for (const m of line.matchAll(/\{\{\s*(\d{1,2})\s*\}\}/g)) {
    if (m.index! > last) out.push({ text: line.slice(last, m.index) })
    out.push({ blank: Number(m[1]) })
    last = m.index! + m[0].length
  }
  if (last < line.length) out.push({ text: line.slice(last) })
  return out
}

const wordBag = (s: string) => (s.toLowerCase().match(/[a-z]{3,}/g) || [])

/** b 的词有多少比例出现在 a 里（粗略衡量「是不是同一段文字」） */
export function wordCoverage(a: string, b: string): number {
  const bag = new Map<string, number>()
  for (const w of wordBag(a)) bag.set(w, (bag.get(w) || 0) + 1)
  const ws = wordBag(b)
  if (!ws.length) return 0
  let hit = 0
  for (const w of ws) { const n = bag.get(w) || 0; if (n > 0) { hit++; bag.set(w, n - 1) } }
  return hit / ws.length
}

export interface TidyResult {
  exam: ExamPaper
  /** 没被采用的原因（题号缺失、正文差太多） */
  rejected: string[]
  /** 需要原书配图的题组 */
  figure: boolean
}

/**
 * 模型返回的结果并进试题。
 * 题组：题号必须落在范围内、覆盖到九成以上才采用，否则保留规则解析的。
 * 正文：和规则提取的比，词的重合度不到九成（被改写、漏段）就不采用。
 * 听力原文不经过模型，这里不动。
 */
export function applyTidy(exam: ExamPaper, p: BookPart, reply: string): TidyResult {
  const rejected: string[] = []
  let data: any
  try {
    const s = reply.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim()
    data = JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1))
  } catch {
    return { exam, rejected: ['返回的不是 JSON'], figure: false }
  }
  const [from, to] = partRange(p)
  const next: ExamPaper = { ...exam }
  let figure = false

  const KINDS: QuestionKind[] = ['tfng', 'ynng', 'choice', 'fill', 'other']
  const groups: ExamGroup[] = []
  const seen = new Set<number>()
  for (const g of (Array.isArray(data.groups) ? data.groups : []) as TidyGroup[]) {
    const gf = Number(g.from)
    const gt = Number(g.to ?? g.from)
    if (!gf || gt < gf || (from && (gf < from || gt > to))) continue
    const kind = (g.kind === 'match' ? 'other' : KINDS.includes(g.kind as QuestionKind) ? g.kind : 'other') as QuestionKind
    const out: ExamGroup = {
      title: String(g.title || `Questions ${gf}-${gt}`).trim(),
      from: gf, to: gt, kind,
      instructions: (g.instructions || []).map(x => String(x).trim()).filter(Boolean),
      items: []
    }
    if (kind === 'tfng') out.judge = [{ key: 'TRUE', desc: 'if the statement agrees with the information' }, { key: 'FALSE', desc: 'if the statement contradicts the information' }, { key: 'NOT GIVEN', desc: 'if there is no information on this' }]
    if (kind === 'ynng') out.judge = [{ key: 'YES', desc: 'if the statement agrees with the claims of the writer' }, { key: 'NO', desc: 'if the statement contradicts the claims of the writer' }, { key: 'NOT GIVEN', desc: 'if it is impossible to say what the writer thinks about this' }]
    const choices = (g.choices || []).filter(c => c && c.key && c.text).map(c => ({ key: String(c.key).trim(), text: String(c.text).trim() }))
    if (choices.length) out.choices = choices
    const notes = (g.notes || []).map(x => String(x)).filter(x => x.trim())
    if (kind === 'fill' && notes.length) {
      out.notes = notes.map(noteSegs)
      if (g.notesTitle) out.notesTitle = String(g.notesTitle).trim()
      for (const line of out.notes) for (const s of line) if ('blank' in s) seen.add(s.blank)
    }
    for (const it of g.items || []) {
      const no = Number(it?.no)
      if (!no || no < gf || no > gt || seen.has(no)) continue
      seen.add(no)
      const item: ExamGroup['items'][number] = { no, text: String(it.text || '').trim() }
      const opts = (it.options || []).filter(o => o && o.key).map(o => ({ key: String(o.key).trim(), text: String(o.text || '').trim() }))
      if (opts.length) item.options = opts
      out.items.push(item)
    }
    // 模型把「27What point…」这种题干放进了说明、选项全挤进一张表:就地拆回一题一块
    const fixed = repairGroup(out)
    if (fixed !== out) for (const it of fixed.items) seen.add(it.no)
    // 多选、图片题：没有逐题内容时整组算已覆盖
    if (!fixed.items.length && !fixed.notes?.length) for (let n = gf; n <= gt; n++) seen.add(n)
    if (g.figure) figure = true
    groups.push(fixed)
  }
  const total = from ? to - from + 1 : seen.size
  const covered = from ? [...seen].filter(n => n >= from && n <= to).length : seen.size
  if (groups.length && covered >= total * 0.9) {
    groups.sort((a, b) => a.from - b.from)
    if (p.kind === 'listening') groups[0].section = p.label
    next.groups = groups
  } else {
    rejected.push(`题号 ${covered}/${total}`)
  }

  if (p.kind === 'reading' && Array.isArray(data.passage) && data.passage.length) {
    const text = data.passage.map((x: unknown) => String(x).trim()).filter(Boolean).join('\n\n')
    const source = p.lines.join(' ')
    // 模型给的正文必须都来自原文，并且不能比规则提取的短太多
    const fromSource = wordCoverage(source, text)
    const keeps = exam.passage ? wordBag(text).length / Math.max(1, wordBag(exam.passage).length) : 1
    if (fromSource >= 0.9 && keeps >= 0.85 && keeps <= 1.2) {
      next.passage = text
      if (data.passageTitle) next.passageTitle = String(data.passageTitle).trim()
    } else {
      rejected.push(`正文 ${Math.round(fromSource * 100)}% / ${Math.round(keeps * 100)}%`)
    }
  }
  return { exam: next, rejected, figure }
}

/** 对答案：大小写、空格、可选括号、多个可接受答案（//、/）都算 */
export function answerMatches(mine: string, key: string): boolean {
  const clean = (s: string) => s.toLowerCase().replace(/[“”"'’‘.,;:!?£$]/g, '').replace(/\s+/g, ' ').trim()
  const a = clean(mine)
  if (!a) return false
  // 多选：字母集合相同
  if (/^[a-l](\s*[,/&]?\s*[a-l])+$/.test(a) && /^[A-L](\s*[,/&]?\s*(and\s+)?[A-L])+/.test(key.trim())) {
    const set = (s: string) => (s.toUpperCase().match(/\b[A-L]\b/g) || []).sort().join('')
    return set(mine) === set(key)
  }
  const note = key.replace(/\((?:must|accept|not|do not|in (?:any|either) order)[^)]*\)/gi, '')
  for (const alt of note.split(/\s*\/\/\s*|\s+OR\s+/)) {
    const variants = new Set<string>()
    // 括号里的词可有可无
    variants.add(clean(alt.replace(/\([^)]*\)/g, ' ')))
    variants.add(clean(alt.replace(/[()]/g, '')))
    // 单个 / 分开的同位词：roads/road system
    for (const v of [...variants]) if (v.includes('/')) for (const x of v.split('/')) variants.add(clean(x))
    if (variants.has(a)) return true
  }
  return false
}

import { defineStore } from 'pinia'
import { ref, watch } from 'vue'
import { askAiWithTools, AiError, type AiTool } from '@/shared/core/aiClient'
import { isAiConfigured } from '@/shared/core/aiSettings'
import { addTodo } from '@/shared/core/studyTodos'
import { extractWidgets, TOOL_PROMPT, type WidgetSpec } from '@/shared/core/agentTools'
import { extractActions, ACTION_PROMPT, describeAction, needsConfirm, isReadOnly, isFreeTool, getMemory, ACTION_TOOL_NAMES, type ActionSpec } from '@/shared/core/agentActions'

export interface ChatMessage {
  role: 'user' | 'assistant'
  content: string
  /** 助手回答里嵌的交互部件（词汇宇宙小窗、单词卡、小测验…） */
  widgets?: WidgetSpec[]
  /** 待执行 / 待确认的操作（队列里的第一个）。用户点了「执行」才真的动数据 */
  pendingAction?: ActionSpec
  /** 同一条回答里排在后面的操作：按顺序接着做；要确认的和 pendingAction 一起在一张确认条上确认 */
  batch?: ActionSpec[]
  /** Agent 用原生工具调用直接做的操作，只是一条记录：不占「最近几条回答」的名额 */
  log?: boolean
  /** 这个操作的人话描述，显示在确认条上 */
  actionText?: string
  /** 执行完的结果，执行后替换掉确认条 */
  actionResult?: string
  /**
   * 只给模型看、不显示给用户的消息（比如"刚才那个操作的执行结果"）。
   * 渲染时要跳过，否则用户会看到一条自己没说过的话。
   */
  hidden?: boolean
  /** 这一步是计划里第一个改数据的操作，等用户同意整个计划（不是单步确认） */
  awaitPlan?: boolean
}

/* ---------- 聊天记录持久化 ---------- */

/**
 * 原来聊天记录只在内存里：面板一关、软件一重启就全没了，
 * 「你刚才说的那篇」「我上面贴的题目」它都不知道。存进 localStorage，留最近 150 条。
 */
const CHAT_KEY = 'lb-agent-chat'
function loadChat(): ChatMessage[] {
  try {
    const raw = JSON.parse(localStorage.getItem(CHAT_KEY) || '[]')
    return Array.isArray(raw) ? raw.filter(m => m && (m.role === 'user' || m.role === 'assistant')) : []
  } catch { return [] }
}
let saveTimer: ReturnType<typeof setTimeout> | null = null
function saveChatSoon(list: ChatMessage[]) {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    try { localStorage.setItem(CHAT_KEY, JSON.stringify(list.slice(-150))) } catch { /* 太大存不下就只留在本次 */ }
  }, 400)
}

/** 「好」「可以」「按这个做」「你继续吧」这类：同意了上面说的计划 */
export function isAffirm(text: string): boolean {
  const t = text.trim().replace(/[\s！!。.,，~～]+$/g, '')
  if (!t || t.length > 16 || /[?？吗呢]/.test(t)) return false
  // 同意词后面只能是结尾、标点或「你 / 就 / 吧 / 按…」这类接着说的话：「是不是有问题」「好像不对」「行不行」都不算
  return /^(好的|好啊|好吧|好|可以的|可以|行吧|行|嗯嗯|嗯|是的|对的|对|确认|同意|执行|开始吧|开始|继续吧|继续|你继续吧|你继续|没问题|ok|okay|yes|go|做吧|就这样|就这么做|按这个做|按你说的做|照做|去吧|搞吧|弄吧)(?=$|[，,、。.!！\s]|你|就|吧|啊|呀|了|按|继续|开始|照|去|做)/i.test(t)
}

/** 「继续」「接着做」「请继续」：不是新任务，是接着上一个 */
function isContinue(text: string): boolean {
  return isAffirm(text) || /^(请|你)?(继续|接着(做|来|弄)?|往下(做|查)?|go on|continue)[\s。.!！吧啊]*$/i.test(text.trim())
}

const clip = (t: string, n: number) => (t.length > n ? t.slice(0, n) + '…' : t)
const firstLine = (t: string) => String(t || '').split('\n')[0]

/**
 * 发给模型的对话记录。
 *
 * 原来是「用户 12 条、助手 10 条、系统回填 6 条」：一个任务做几十步时，助手的 10 个名额全被工具结果占满，
 * 用户最初的要求和前面做过的事都被挤出去 —— 于是它会问「要不要顺手把开头清掉」（其实早就清过了），
 * 或者把整本书当成只有 12 篇。现在：
 *  - 当前任务（最近一条不是「好 / 继续」的用户原话）固定放在最前面
 *  - 这个任务里做过的每一步都留一行（结果只取第一行），不再只留最近 20 条
 *  - 工具记录（log）不占助手回答的名额
 */
function buildHistory(list: ChatMessage[]): string {
  let taskAt = -1
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i]
    if (m.role === 'user' && !m.hidden && !isContinue(m.content || '')) { taskAt = i; break }
  }
  const keep = new Set<number>()
  let u = 0, a = 0, sys = 0
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i]
    if (m.role === 'user' && !m.hidden && u < 12) { keep.add(i); u++ }
    else if (m.role === 'user' && m.hidden && sys < 4) { keep.add(i); sys++ }
    else if (m.role === 'assistant' && !m.log && (m.content || m.actionResult) && a < 8) { keep.add(i); a++ }
  }
  const lines: string[] = []
  const earlier = list.filter((m, i) => i < taskAt && m.actionResult).slice(-30)
  if (earlier.length) lines.push('更早做过的事：\n' + earlier.map(m => `- ${m.actionText || ''}：${clip(firstLine(m.actionResult!), 120)}`).join('\n'))
  if (taskAt >= 0) {
    const t = list[taskAt].content || ''
    lines.push(`【当前任务（用户原话）】${clip(t, 1200)}`)
    const done = list.filter((m, i) => i > taskAt && m.actionResult)
    if (done.length) {
      lines.push('【这个任务里已经做过的（按顺序，以这里为准，做过的不要再做、不要再问）】\n' +
        done.map((m, k) => `${k + 1}. ${m.actionText || ''}：${clip(firstLine(m.actionResult!), 160)}`).join('\n'))
    }
  }
  lines.push('【最近的对话】')
  list.forEach((m, i) => {
    if (!keep.has(i)) return
    let c = m.content || ''
    if (m.role === 'user' && !m.hidden && c.length > 600 && (c.match(/\n/g) || []).length >= 5) {
      c = `（贴了一大段，共 ${c.split('\n').length} 行，开头：${c.slice(0, 300).replace(/\n/g, ' / ')} …；原文 pasteToChapter 能直接用）`
    } else if (c.length > 1500) c = c.slice(0, 1500) + '…'
    const who = m.role === 'user' ? (m.hidden ? '系统' : '用户') : 'AI'
    lines.push(`${who}：${c}${m.actionResult ? `\n（操作：${clip(m.actionResult, 2500)}）` : ''}`)
  })
  return lines.join('\n')
}

/**
 * 当前页面上有什么。页面自己往这里写，聊天时带给模型 ——
 * 这样用户说「讲讲屏幕上这几个词的关系」它才知道指的是谁。
 */
export const pageContext = ref('')
/** 这份页面内容是在哪一页写的：换了页面就不再用（离开的页面不一定会清，留下的是上一页的） */
let pageContextAt = ''
const here = () => (typeof window === 'undefined' ? '' : window.location.hash || window.location.pathname)
export function setPageContext(text: string) {
  pageContext.value = text
  pageContextAt = text ? here() : ''
}
/**
 * 发给模型的「当前页面」：页面自己报的（还在报的那一页才算）；
 * 没报的页面（或报的是上一页的），取主内容区看得见的字 —— 助手在哪一页都能看到眼前的东西。
 */
export function currentPageContext(): string {
  if (pageContext.value && pageContextAt === here()) return pageContext.value
  if (typeof document === 'undefined') return ''
  const el = document.querySelector('.app-main') as HTMLElement | null
  const text = (el?.innerText || '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim().slice(0, 6000)
  return text ? `（这一页没有单独报内容，下面是页面上看得见的文字）${document.title}\n${text}` : ''
}

const TOOLS: AiTool[] = [
  {
    name: 'add_todo',
    description: '在用户的学习待办列表里新建一条一次性待办事项，用户提到"记得""待办"、或者明确说了要做什么事和哪天做时调用。"每隔多少分钟提醒我"这种周期提醒不要用它，用 lb-action 的 setReminder。',
    parameters: {
      type: 'object',
      properties: {
        text: { type: 'string', description: '待办内容，简洁描述要做的事' },
        due: { type: 'string', description: '截止日期，格式 YYYY-MM-DD；如果用户没提到具体时间就留空字符串' }
      },
      required: ['text']
    }
  }
]

/**
 * 模型把 lb-action 的工具（listArticles、mergeParts…）当成原生函数来调。
 * 原来这里只认 add_todo，其它一律回「未知工具」—— 模型换着法子重试，
 * 3 轮用完就是那句「工具调用轮数太多，没能给出最终总结」，事情一件没做。
 * 现在直接转给 runAction 执行；要用户确认的（删除）不在这里执行，让它改用代码块走确认条。
 */
let bridge: ((name: string, input: any) => Promise<string>) | null = null

async function executeAddTodo(name: string, input: any): Promise<string> {
  if (name !== 'add_todo') {
    if (bridge && ACTION_TOOL_NAMES.has(name)) return bridge(name, input)
    return `未知工具：${name}。操作软件请在回答里输出 lb-action 代码块`
  }
  const text = String(input?.text || '').trim()
  // 原来模型找不到合适的工具时会拿 add_todo 凑数，建了一串「占位」空待办
  if (text.length < 2 || /^(占位|placeholder|test|测试|todo|待办|空|无)$/i.test(text)) return '失败：待办内容不能是空话。要改文章、记任务进度请用 lb-action（任务进度用 remember）'
  const due = String(input?.due || '').trim()
  await addTodo(text, due)
  return due ? `已添加待办"${text}"，截止 ${due}` : `已添加待办"${text}"`
}

function todayContext(): string {
  const d = new Date()
  const weekday = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'][d.getDay()]
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return `今天是 ${iso}，${weekday}。用户提到"明天""周五""下周三"这类相对日期时，据此换算成 YYYY-MM-DD 再调用工具，不要把相对日期原样传给工具参数。`
}

export const useAgentChatStore = defineStore('agentChat', () => {
  const chatHistory = ref<ChatMessage[]>(loadChat())
  watch(chatHistory, v => saveChatSoon(v), { deep: true })
  const chatSending = ref(false)

  /**
   * 先确认再动手（默认开）：
   * 模型第一次要改数据时先停下，把它的计划给用户看；用户点「同意，开始做」或回一句「好 / 可以」之后，
   * 这一轮剩下的步骤连续做完，不再一步一问。用户换了个新要求，就要重新确认。
   */
  const confirmFirst = ref(localStorage.getItem('lb-agent-confirm-first') !== '0')
  watch(confirmFirst, v => localStorage.setItem('lb-agent-confirm-first', v ? '1' : '0'))
  const planApproved = ref(false)
  const lastToolCallAt = ref(0)

  /**
   * 执行操作要用的 store、router。AgentPanel 挂载时喂进来；
   * 有了它，不需要确认的操作就直接执行，结果回填后模型接着下一步。
   */
  let actionDeps: any = null
  function setActionDeps(deps: any) { actionDeps = deps }
  /**
   * 一轮最多问模型几次、最多执行几个操作。原来 15 步就停下来要用户说「继续」，
   * 清 40 多篇文章的开头要说七八次。现在放宽，另外靠「同一个操作重复 3 次」「连续失败 3 次」判断卡住了才停。
   */
  const MAX_TURNS = 40
  const MAX_ACTIONS = 80
  /** 这一个任务里，用户已经点过一次删除确认：后面的删除不再一个个问 */
  const confirmApproved = ref(false)

  /** 从 from 往前取用户自己说的话（不含系统回填），新的在前，最多 6 条 */
  function recentUserTexts(from: number): string[] {
    const out: string[] = []
    for (let i = Math.min(from, chatHistory.value.length - 1); i >= 0 && out.length < 6; i--) {
      const m = chatHistory.value[i] as any
      if (m?.role === 'user' && !m.hidden && typeof m.content === 'string') out.push(m.content)
    }
    return out
  }

  /** 用户最近有没有在说待办、提醒：没有就不把 add_todo 给模型，免得它拿来凑数 */
  function wantsTodo(): boolean {
    return recentUserTexts(chatHistory.value.length - 1).slice(0, 3).some(t => /待办|记得|记一下|别忘|todo|提醒|日程|安排|计划/i.test(t))
  }

  bridge = async (name: string, input: any) => {
    if (!actionDeps) return '现在执行不了操作（页面还没准备好），请用 lb-action 代码块'
    const spec: ActionSpec = { tool: name, args: input && typeof input === 'object' ? input : {} }
    if (needsConfirm(name) && !confirmApproved.value) return `「${describeAction(spec)}」需要用户确认，请改用 lb-action 代码块输出（要删几篇就在同一条回答里一起列出，用户确认一次）`
    if (confirmFirst.value && !planApproved.value && !isFreeTool(name)) {
      return '没有执行：用户还没同意计划。先用一两句话说清楚你打算怎么做（改哪几篇、怎么改），问用户行不行，等用户同意再做'
    }
    const { runAction } = await import('@/shared/core/agentActions')
    const recent = recentUserTexts(chatHistory.value.length - 1)
    const res = await runAction(spec, { ...actionDeps, lastUserText: recent[0] || '', recentUserTexts: recent })
    // 用户也要看得到做了什么
    chatHistory.value.push({ role: 'assistant', content: '', log: true, actionText: describeAction(spec), actionResult: (res.ok ? '✓ ' : '✗ ') + res.summary })
    return `${res.ok ? '成功' : '失败'}：${res.summary}`
  }

  async function sendChat(text: string, context?: string) {
    const trimmed = text.trim()
    if (!trimmed || !isAiConfigured()) return
    chatHistory.value.push({ role: 'user', content: trimmed })
    // 回一句「好 / 可以 / 继续」= 同意上面的计划；说了别的就是新要求，要重新确认
    const agree = isContinue(trimmed)
    planApproved.value = agree
    if (!agree) confirmApproved.value = false
    // 有等着同意的操作、用户回了「好」：直接执行，不用模型再说一遍
    if (agree && actionDeps) {
      for (let i = chatHistory.value.length - 2; i >= 0; i--) {
        const m = chatHistory.value[i]
        if (m.role === 'user' && !m.hidden) break
        if (m.pendingAction) { await confirmAction(i, actionDeps); break }
      }
    }
    chatSending.value = true
    try {
      await runTurns(context)
    } finally {
      chatSending.value = false
    }
  }

  /** 用户在确认条上点了「执行」之后，让模型接着做 */
  async function continueChat() {
    if (chatSending.value || !isAiConfigured()) return
    chatSending.value = true
    try { await runTurns() } finally { chatSending.value = false }
  }

  /** 这条消息上排着的操作：第一个 + 后面的 */
  const queueOf = (m: ChatMessage): ActionSpec[] => (m.pendingAction ? [m.pendingAction, ...(m.batch || [])] : [])
  function describeQueue(q: ActionSpec[]): string {
    if (q.length <= 1) return q[0] ? describeAction(q[0]) + (isReadOnly(q[0].tool) ? '（只是查询，不改数据）' : '') : ''
    const dels = q.filter(x => x.tool === 'deleteArticle')
    if (dels.length === q.length) return `删除 ${q.length} 篇：${q.map(x => `《${x.args?.title}》`).join('、')}`
    return `${q.length} 个操作：${q.map(describeAction).join('；')}`
  }
  function setQueue(m: ChatMessage, q: ActionSpec[]) {
    m.pendingAction = q[0]
    m.batch = q.length > 1 ? q.slice(1) : undefined
    m.actionText = q.length ? describeQueue(q) : m.actionText
  }

  /**
   * 把一条消息上排着的操作按顺序做掉。
   * 碰到要用户点头的（删除；或者计划还没同意时的第一个改数据的操作）就停下，把剩下的全部挂在一张确认条上，
   * 用户点一次「执行」= 这一批全部同意（approve）。
   * 返回 'wait'（等用户）或执行了几个、失败几个。
   */
  async function runQueue(idx: number, approve = false): Promise<'wait' | { ran: number; failed: number; sigs: string[] }> {
    const msg = chatHistory.value[idx]
    const out = { ran: 0, failed: 0, sigs: [] as string[] }
    if (!msg || !actionDeps) return out
    if (approve) {
      planApproved.value = true
      if (queueOf(msg).some(x => needsConfirm(x.tool))) confirmApproved.value = true
      msg.awaitPlan = false
    }
    const results: string[] = msg.actionResult ? [msg.actionResult] : []
    let q = queueOf(msg)
    const { runAction } = await import('@/shared/core/agentActions')
    while (q.length) {
      const spec = q[0]
      if (needsConfirm(spec.tool) && !confirmApproved.value) { setQueue(msg, q); return 'wait' }
      if (confirmFirst.value && !planApproved.value && !isFreeTool(spec.tool)) {
        setQueue(msg, q)
        msg.awaitPlan = true
        if (!msg.content) msg.content = '我打算这样做，你看行不行：'
        return 'wait'
      }
      const recent = recentUserTexts(idx - 1)
      const res = await runAction(spec, { ...actionDeps, lastUserText: recent[0] || '', recentUserTexts: recent })
      results.push(`${res.ok ? '✓' : '✗'} ${describeAction(spec)}：${res.summary}`)
      out.ran++
      if (!res.ok) out.failed++
      out.sigs.push(JSON.stringify(spec))
      q = q.slice(1)
      // 一边做一边显示
      msg.actionResult = results.join('\n')
      setQueue(msg, q)
    }
    msg.pendingAction = undefined
    msg.batch = undefined
    if (out.ran > 1) msg.actionText = `${out.ran} 个操作`
    // 回填给模型：它下一轮看得到这一批实际发生了什么
    chatHistory.value.push({
      role: 'user',
      content: `［系统］刚才的操作执行结果：\n${results.join('\n')}\n请据此接着做；全部做完了就简短说明改了什么。不要假设别的结果。`,
      hidden: true
    })
    return out
  }

  async function runTurns(context?: string) {
    const seen = new Map<string, number>()
    let actions = 0
    let failStreak = 0
    for (let turn = 0; turn < MAX_TURNS; turn++) {
      const r = await askOnce(turn === 0 ? context : undefined)
      if (!r) return
      const msg = chatHistory.value[r.idx]
      if (!msg?.pendingAction) {
        // 原生工具轮数用完、还没说完：自己接着问，不让用户说「继续」
        if (r.exhausted) continue
        return
      }
      if (!actionDeps) return
      const done = await runQueue(r.idx)
      if (done === 'wait') return
      actions += done.ran
      failStreak = done.failed === done.ran ? failStreak + done.failed : 0
      for (const sig of done.sigs) seen.set(sig, (seen.get(sig) || 0) + 1)
      if ([...seen.values()].some(n => n >= 3)) {
        chatHistory.value.push({ role: 'assistant', content: '同一个操作已经做了三遍，像是卡住了，先停下。你看一下上面的结果，告诉我接下来怎么做。' })
        return
      }
      if (failStreak >= 3) {
        chatHistory.value.push({ role: 'assistant', content: '连着失败了三次，先停下。失败原因在上面，看一下要怎么处理。' })
        return
      }
      if (actions >= MAX_ACTIONS) break
    }
    chatHistory.value.push({ role: 'assistant', content: `这一轮已经做了 ${actions} 个操作，先停一下。要接着做就说「继续」，我从停下的地方往下做。` })
  }

  /** 问模型一次，把回答（和其中的操作）挂进历史。返回这条消息的下标；出错返回 null */
  async function askOnce(context?: string): Promise<{ idx: number; exhausted: boolean } | null> {
    try {
      const historyText = buildHistory(chatHistory.value)
      const mem = getMemory()
      const memLine = mem.length ? `\n\n你的长期备忘（之前记下的，跨对话有效）：\n${mem.map(m => `- ${m.text}`).join('\n')}` : ''
      const confirmLine = confirmFirst.value
        ? '\n\n【先确认再动手】要改数据时：先用只读工具（listArticles、readArticle）把情况查清楚，然后用一两句话说明打算怎么做——改哪几篇、每一步做什么——问用户行不行，这一条回答里不要带改数据的 lb-action。用户同意后再连续做完，中间不用每步再问。只是查询、或者用户明确说了「直接做」时不用问。'
        : ''
      const pageRule = '\n\n【当前页面】用户说「这篇」「当前」「这里」或者没说是哪一篇时，指的就是下面「当前页面」里的那一篇，title 写「当前」即可；不确定内容时先 readArticle {"title":"当前"} 看一眼再说。'
      const taskRule = '\n\n【做长任务】对话记录最前面的「当前任务」「这个任务里已经做过的」是准的：做过的不要重做、不要再问用户要不要做；没做完就接着做，做完了说清楚改了哪些。'
      const contextLine = context ? `用户在阅读时选中了这段原文："${context}"，接下来的问题是针对这段原文问的。\n\n` : ''
      const ctx = currentPageContext()
      const pageLine = ctx ? `\n\n${ctx}` : ''
      const system =
        `你是一个耐心的英语学习助手，也是这个软件的管理员：用户让你整理、修改资料时，自己查清楚、一步步动手做完，细节有问题就自己补救。${todayContext()}${pageLine ? '\n\n当前页面：' + pageLine.trim() : '\n\n当前页面：（没有打开文章）'}${pageRule}${taskRule}${confirmLine}${memLine}\n\n${TOOL_PROMPT}\n\n${ACTION_PROMPT}`
      const result = await askAiWithTools(
        `${contextLine}以下是对话上下文：\n${historyText}\n\n请针对用户最后的要求给出简洁、有帮助的中文回答。上一条如果是「［系统］」执行结果，就据此接着做下一步；事情做完了就简短说明改了什么。如果用户是在要求你记住某件事，调用 add_todo 工具去真的建一条待办；要每隔一段时间提醒用 setReminder，问有哪些提醒用 listReminders，取消用 cancelReminder。不要只是嘴上说"好的我记住了"。`,
        wantsTodo() ? TOOLS : [],
        executeAddTodo,
        system,
        // 原来默认 1000：写一段整理好的题目、一段译文的 lb-action 会被截断，JSON 不完整就不执行
        4000
      )
      const parsed = extractWidgets(result.text || '')
      const acted = extractActions(parsed.text)
      const q = acted.actions
      // 工具轮数用完、什么都没说：不留一条空消息
      if (result.exhausted && !acted.text && !q.length && !parsed.widgets.length) {
        if (result.toolCalls.length) lastToolCallAt.value = Date.now()
        return { idx: -1, exhausted: true }
      }
      const msg: ChatMessage = {
        role: 'assistant',
        content: acted.text || (parsed.widgets.length || q.length ? '' : '好的'),
        widgets: parsed.widgets.length ? parsed.widgets : undefined
      }
      if (q.length) setQueue(msg, q)
      chatHistory.value.push(msg)
      if (result.toolCalls.length) lastToolCallAt.value = Date.now()
      return { idx: chatHistory.value.length - 1, exhausted: !!result.exhausted }
    } catch (e) {
      chatHistory.value.push({
        role: 'assistant',
        content: e instanceof AiError ? e.message : '出错了，请稍后重试'
      })
      return null
    }
  }

  function pushAssistantMessage(content: string) {
    chatHistory.value.push({ role: 'assistant', content })
  }

  function pushUserMessage(content: string) {
    chatHistory.value.push({ role: 'user', content })
  }

  function clearChat() {
    chatHistory.value = []
    planApproved.value = false
    confirmApproved.value = false
  }

  /**
   * 用户点了「执行」：这条确认条上排着的操作全部执行（删 5 篇就是确认一次删 5 篇）。
   * 同一个任务里后面再有删除也不再问。结果回填给模型（runQueue 里），下一轮它知道实际发生了什么。
   */
  async function confirmAction(msgIndex: number, deps: any) {
    if (deps) actionDeps = deps
    const msg = chatHistory.value[msgIndex]
    if (!msg?.pendingAction) return
    await runQueue(msgIndex, true)
  }

  /** 用户点了「不用」：这一批都不做 */
  function rejectAction(msgIndex: number) {
    const msg = chatHistory.value[msgIndex]
    if (!msg) return
    const n = queueOf(msg).length
    msg.pendingAction = undefined
    msg.batch = undefined
    msg.awaitPlan = false
    planApproved.value = false
    confirmApproved.value = false
    msg.actionResult = (msg.actionResult ? msg.actionResult + '\n' : '') + (n > 1 ? `已取消这 ${n} 个操作，没有改动` : '已取消，没有改动任何数据')
  }

  return {
    chatHistory,
    chatSending,
    lastToolCallAt,
    sendChat,
    pushAssistantMessage,
    pushUserMessage,
    clearChat,
    confirmAction,
    rejectAction,
    setActionDeps,
    continueChat,
    confirmFirst,
    planApproved,
    setPageContext
  }
})

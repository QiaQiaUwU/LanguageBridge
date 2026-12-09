const mem: Record<string,string> = {}
;(globalThis as any).localStorage = { getItem: (k: string) => mem[k] ?? null, setItem: (k: string, v: string) => { mem[k] = v }, removeItem: (k: string) => { delete mem[k] } }
import { useAgentChatStore } from '@/shared/stores/agentChatStore'
import { replies, calls } from 'ai-stub'
import { todos } from 'todo-stub'
let fail = 0
const ok = (c: unknown, m: string) => { if (!c) { fail++; console.log('✗', m) } else console.log('✓', m) }
const NOTICE = '本平台将于 2026 年 11 月 30 日停止登录，后续练习及模考请前往新东方在线雅思站ielts.koolearn.com。本平台内的学习数据和模考记录不会同步，如需留存，请提前导出。'
const articles: any[] = [
  { id: 'art-1', title: 'A1', sentences: [{ en: 'x', zh: '' }] },
  { id: 'art-2', title: 'A2', sentences: [{ en: 'x', zh: '' }] },
  { id: 'art-3', title: 'A3', sentences: [{ en: 'x', zh: '' }] },
  { id: 'art-4', title: ' 剑雅20Test 2-Passage 3', partOfBook: 'bk-1', sentences: [{ en: `${NOTICE} 剑雅20Test 2-Passage 3 Read the text below and answer questions 27-40 Robots A few years ago, a man did it.`, zh: '' }, { en: 'Second one here.', zh: '第二句。' }, { en: 'Third one.', zh: '' }], exam: { intro: '', passageTitle: 'Robots', groups: [] } },
  { id: 'bk-1', title: '剑桥雅思真题', isBook: true, chapterIds: ['art-4'], sentences: [] }
]
const readerStore = {
  articles,
  async saveArticle(a: any) { const i = articles.findIndex(x => x.id === a.id); if (i >= 0) articles[i] = a; else articles.push(a) },
  async deleteArticle(id: string) { const i = articles.findIndex(x => x.id === id); articles.splice(i, 1) }
}
const store = useAgentChatStore()
store.setActionDeps({ wordStore: {}, readerStore, recentLookups: () => [] })
const block = (o: any) => '```lb-action\n' + JSON.stringify(o) + '\n```'

// 1. 一次删三篇：一张确认条
replies.push({ text: '这三篇删掉：\n' + block({ tool: 'deleteArticle', args: { title: 'A1' } }) + block({ tool: 'deleteArticle', args: { title: 'A2' } }) + block({ tool: 'deleteArticle', args: { title: 'A3' } }), toolCalls: [] })
await store.sendChat('把 A1 A2 A3 删掉')
const h = store.chatHistory.value
const bar = h[h.length - 1]
ok(bar.pendingAction && bar.batch?.length === 2, '三个删除挂在一张确认条上')
ok(/删除 3 篇/.test(bar.actionText || ''), '确认条文字：' + bar.actionText)
ok(articles.length === 5, '确认前没删')
ok(calls[0].tools.length === 0, '没提待办时不给模型 add_todo')
replies.push({ text: '删好了。', toolCalls: [] })
await store.confirmAction(h.length - 1, null)
await store.continueChat()
ok(!articles.some(a => /^A\d$/.test(a.title)), '点一次执行，三篇全删：' + articles.map(a => a.title).join(','))
ok(/✓ 删除《A1》[\s\S]*✓ 删除《A3》/.test(bar.actionResult || ''), '三个结果都显示')

// 2. 同一任务里再删：不再问
articles.push({ id: 'art-9', title: 'A9', sentences: [] })
replies.push({ text: block({ tool: 'deleteArticle', args: { title: 'A9' } }), toolCalls: [] }, { text: '好了', toolCalls: [] })
await store.continueChat()
ok(!articles.some(a => a.title === 'A9'), '同一任务里确认过一次，后面的删除不再问')

// 3. 新任务：长任务 + 原生工具轮数用完自动接着问 + 上下文里固定当前任务和做过的事
replies.push({ text: '先看看：' + block({ tool: 'listArticles', args: { query: '剑桥雅思真题' } }), toolCalls: [] })
await store.sendChat('把剑桥雅思真题里所有开头带公告的都清掉')
const lastPrompt = calls[calls.length - 1].prompt
ok(/【当前任务（用户原话）】把剑桥雅思真题/.test(lastPrompt), '当前任务固定在上下文最前')
const listed = store.chatHistory.value.filter(m => /listArticles|查看文章列表/.test(m.actionText || '')).pop()
ok(/共 1 篇/.test(listed?.actionResult || '') || /剑雅20Test 2-Passage 3/.test(JSON.stringify(store.chatHistory.value)), '按书名能列出书里的章')
// 计划没同意，改数据的操作停下等同意
replies.push({ text: '我打算用 tidyImported 一次清掉。' + block({ tool: 'tidyImported', args: { query: '剑桥雅思真题' } }), toolCalls: [] })
await store.continueChat()
const plan = store.chatHistory.value[store.chatHistory.value.length - 1]
ok(plan.awaitPlan && plan.pendingAction?.tool === 'tidyImported', '先确认计划')
replies.push(
  { text: '', toolCalls: [{ name: 'readArticle', input: {}, result: '' }], exhausted: true },
  { text: '清好了：剑雅20Test 2-Passage 3 开头去掉了公告。', toolCalls: [] }
)
await store.sendChat('好')
const art4 = articles.find(a => a.id === 'art-4')
ok(art4.title === '剑雅20Test 2-Passage 3' && art4.sentences[0].en === 'A few years ago, a man did it.', '回「好」就执行：' + art4.sentences[0].en)
ok(/清好了/.test(store.chatHistory.value[store.chatHistory.value.length - 1].content), '工具轮数用完后自己接着问，拿到了总结')
const p2 = calls[calls.length - 1].prompt
ok(/【这个任务里已经做过的[\s\S]*整理标题含「剑桥雅思真题」/.test(p2), '做过的事列在上下文里')

// 4. setSentence：译文洗干净；和相邻句一样的拒绝
replies.push({ text: block({ tool: 'setSentence', args: { title: 'id:art-4', index: 3, zh: '第二句。' } }) + block({ tool: 'setSentence', args: { title: 'id:art-4', index: 3, zh: '"第三句。" Good.' } }), toolCalls: [] }, { text: '好了', toolCalls: [] })
await store.sendChat('补第 3 句译文，直接做')
await store.sendChat('继续')
ok(articles.find(a => a.id === 'art-4').sentences[2].zh === '第三句。', '译文洗掉引号和 Good：' + articles.find(a => a.id === 'art-4').sentences[2].zh)
ok(/和第 2 句的一模一样/.test(JSON.stringify(store.chatHistory.value)), '和上一句一样的译文被拒')

// 5. 待办：占位被拒、能删
replies.push((exec: any) => exec('add_todo', { text: '占位' }).then((r: string) => ({ text: r, toolCalls: [] })))
await store.sendChat('帮我记个待办')
ok(calls[calls.length - 1].tools.length === 1, '提到待办才给 add_todo')
ok(!todos.some(t => t.id > 2 && t.text === '占位'), '「占位」待办建不进去')
replies.push({ text: block({ tool: 'removeTodo', args: { text: '占位' } }), toolCalls: [] }, { text: '删了', toolCalls: [] })
await store.sendChat('把占位的待办删了，直接做')
await store.sendChat('好')
ok(!todos.some(t => t.text === '占位') && todos.some(t => t.text === '背单词'), '误建的待办能删')

// 6. 同一个操作重复三次就停
let n = 0
for (let i = 0; i < 6; i++) replies.push({ text: block({ tool: 'listArticles', args: { query: 'zzz' } }), toolCalls: [] })
await store.sendChat('随便查查')
ok(/做了三遍，像是卡住了/.test(store.chatHistory.value[store.chatHistory.value.length - 1].content), '重复操作三次就停')
replies.length = 0
if (fail) { console.log(`\n${fail} 项失败`); process.exit(1) } else console.log('\n全部通过')

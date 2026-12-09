/** 笔记粘贴：纯文本表格、Markdown。运行 npm run test:notes */
import { textToNoteHtml, inlineMd } from '../shared/core/notePaste.ts'
import { isBasicWord } from '../shared/core/basicWords.ts'
import { isAutoMark } from '../shared/core/markStyle.ts'
let fail = 0
const ok = (c: unknown, m: string) => { if (!c) { fail++; console.log('✗', m) } else console.log('✓', m) }
const tsv = '题\t题干词（卷面）\t原文 / 音频表达\t释义\t其它替换\nQ1\tPrices range from $105 to $___ per room per month\tstarts at $105 and **goes up to $239** ／ the monthly price per room\t价格上限\tup to / as much as\nQ2\tThe furniture is very ___\tmore modern\t最新款\tup-to-date'
const h = textToNoteHtml(tsv) || ''
ok(h.startsWith('<div class="note-table"><table><thead><tr><th>题</th>'), '制表符分隔 → 表格，第一行表头')
ok((h.match(/<tr>/g) || []).length === 3, '三行')
ok(h.includes('<strong>goes up to $239</strong>'), '**粗体** 变粗体')
ok(h.includes('$___ per room'), '下划线原样')
const md = textToNoteHtml('| a | b |\n|---|---|\n| 1 | 2 |\n说明 **重点**')
ok(md?.includes('<th>a</th>') && md.includes('<td>2</td>') && md.includes('<p>说明 <strong>重点</strong></p>'), 'Markdown 表格和后面的段落')
ok(textToNoteHtml('just a plain sentence') === null, '普通一句话交给浏览器默认粘贴')
ok(inlineMd('<b>') === '&lt;b&gt;', '先转义')
for (const w of ['to', 'and', 'you', 'MAN', 'walk', 'walked', 'too']) ok(isBasicWord(w), `基础词：${w}`)
for (const w of ['vegetarian', 'discount', 'stall', 'insurance', 'take out']) ok(!isBasicWord(w), `不是基础词：${w}`)
ok(isAutoMark({ id: `mk-${Date.now().toString(36)}-3-a1b` }) && !isAutoMark({ id: `mk-${Date.now()}-a1b2` }) && !isAutoMark({ id: `mk-${Date.now().toString(36)}` }), '认得出以前自动划的线')
console.log(fail ? `\n${fail} 项失败` : '\n全部通过')
process.exit(fail ? 1 : 0)

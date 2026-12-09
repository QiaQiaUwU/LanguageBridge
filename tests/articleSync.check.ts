/** 文章两份合并（浏览器 IndexedDB ↔ 本机后端）。运行 npm run test:sync */
import { mergeRecords } from '../shared/core/articleSync.ts'
let fail = 0
const ok = (c: unknown, m: string) => { if (!c) { fail++; console.log('✗', m) } else console.log('✓', m) }
const R = [{ id: 'a', updatedAt: '2026-12-01' }, { id: 'b', updatedAt: '2026-12-02' }, { id: 'd', updatedAt: '2026-11-01' }, { id: 'e', updatedAt: '2026-12-01' }]
const L = [{ id: 'a', updatedAt: '2026-12-03' }, { id: 'b', updatedAt: '2026-12-01' }, { id: 'c', updatedAt: '2026-12-01' }, { id: 'e', updatedAt: '2026-12-01' }]
const m = mergeRecords(R, L, { d: Date.now() }, new Set(['e']))
const ids = (xs: { id: string }[]) => xs.map(x => x.id).sort().join('')
ok(ids(m.list) === 'abce', '并集，删过的 d 不回来')
ok(m.list.find(x => x.id === 'a')!.updatedAt === '2026-12-03', '本地更新的取本地')
ok(m.list.find(x => x.id === 'b')!.updatedAt === '2026-12-02', '后端更新的取后端')
ok(ids(m.toRemote) === 'ace', '本地独有、本地更新、存后端失败过的补传')
ok(ids(m.toLocal) === 'b', '后端更新的写回本地')
const empty = mergeRecords([], L)
ok(empty.list.length === 4 && empty.toRemote.length === 4, '后端是空的（换了数据目录、文件丢了）：本地的全补传，不清空界面')
if (fail) { console.log(`\n${fail} 项失败`); process.exit(1) }
console.log('\n全部通过')

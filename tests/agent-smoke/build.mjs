/**
 * Agent 对话流程冒烟测试（一次确认多个删除、同任务不再问、计划确认、工具轮数用完自动接着问、
 * 上下文固定当前任务、译文清洗、待办把关、重复操作停下）。vue / pinia / AI / 待办库都换成替身。
 * 运行：node tests/agent-smoke/build.mjs   （esbuild 不在 node_modules 时：ESBUILD=路径/esbuild/lib/main.js）
 */
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../..')
const esbuild = await import(process.env.ESBUILD ? pathToFileURL(process.env.ESBUILD).href : 'esbuild')
await esbuild.build({
  entryPoints: [here + '/entry.ts'], bundle: true, platform: 'node', format: 'esm', outfile: here + '/out.mjs', logLevel: 'error',
  plugins: [{ name: 'stubs', setup(b) {
    b.onResolve({ filter: /^(idb|ts-fsrs|mammoth|pdfjs-dist.*)$|\?url$/ }, () => ({ path: here + '/any.js' }))
    b.onResolve({ filter: /^vue$/ }, () => ({ path: here + '/stubs.js' }))
    b.onResolve({ filter: /^pinia$/ }, () => ({ path: here + '/pinia.js' }))
    b.onResolve({ filter: /^ai-stub$|aiClient$|aiSettings$/ }, () => ({ path: here + '/ai.js' }))
    b.onResolve({ filter: /^todo-stub$|studyTodos$/ }, () => ({ path: here + '/todos.js' }))
    b.onResolve({ filter: /^@\// }, a => ({ path: root + '/' + a.path.slice(2) + (/\.(ts|js|vue)$/.test(a.path) ? '' : '.ts') }))
  } }]
})
execFileSync(process.execPath, [here + '/out.mjs'], { stdio: 'inherit' })

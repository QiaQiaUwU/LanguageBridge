/**
 * 桌面版打包，带进度条。
 *
 * electron-builder 本身只在下载运行时的时候有进度条，真正的打包阶段
 * （拷贝 → 生成 asar → 压缩成 portable exe）几分钟里一行输出都没有，
 * 看着像卡死。第一次跑的人多半会 Ctrl+C，然后从头再来一次。
 *
 * 这里的办法是**按产物体积估进度**：打包过程就是往 dist-desktop 里写文件，
 * 每秒扫一次目录大小，跟上一次打包记下来的最终体积一比就是百分比。
 * 第一次跑没有参考值，用 electron 31 win-x64 的经验值 260MB 兜底，
 * 跑完把真实值记进 .lb-pack-size，第二次开始就准了。
 *
 * 这不是精确进度 —— 压缩阶段体积增长不是线性的。但它回答了唯一要紧的问题：
 * 「它还在动吗，大概还要多久」。
 */

import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync, statSync, readdirSync, mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const OUT = join(ROOT, 'dist-desktop')
const SIZE_FILE = join(ROOT, '.lb-pack-size')

/** 上次打包的最终体积，第一次跑用经验值 */
const FALLBACK_BYTES = 260 * 1024 * 1024
function expectedBytes() {
  try {
    const n = Number(readFileSync(SIZE_FILE, 'utf8').trim())
    if (Number.isFinite(n) && n > 10 * 1024 * 1024) return n
  } catch { /* 没有就用兜底 */ }
  return FALLBACK_BYTES
}

function dirSize(dir) {
  let total = 0
  let stack = [dir]
  while (stack.length) {
    const d = stack.pop()
    let entries
    try { entries = readdirSync(d, { withFileTypes: true }) } catch { continue }
    for (const e of entries) {
      const p = join(d, e.name)
      if (e.isDirectory()) stack.push(p)
      else {
        try { total += statSync(p).size } catch { /* 正在写的文件可能读不到 */ }
      }
    }
  }
  return total
}

const BAR_WIDTH = 34
function drawBar(ratio, elapsedSec, note) {
  const r = Math.max(0, Math.min(1, ratio))
  const filled = Math.round(r * BAR_WIDTH)
  const bar = '█'.repeat(filled) + '░'.repeat(BAR_WIDTH - filled)
  const pct = String(Math.round(r * 100)).padStart(3)
  const mm = String(Math.floor(elapsedSec / 60)).padStart(2, '0')
  const ss = String(elapsedSec % 60).padStart(2, '0')

  // 估剩余时间：进度太小时估不准，就不显示
  let eta = ''
  if (r > 0.08 && r < 0.995) {
    const total = elapsedSec / r
    const left = Math.max(0, Math.round(total - elapsedSec))
    eta = ` · 约剩 ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`
  }

  // \r 回到行首原地刷新，不刷屏
  process.stdout.write(`\r  ${bar} ${pct}%  已用 ${mm}:${ss}${eta}  ${note}   `)
}

/**
 * 打包前的体检。以前打出来「打不开」的几个真实原因，在这里提前拦住：
 *  - dist/index.html 是占位文件（仓库里曾经提交过一个内容为 dummy 的 index.html），
 *    打进去以后窗口就是一片白
 *  - 没构建过就打包
 *  - resources/ 不存在时 extraResources 报错
 */
const PKG_CMD = process.platform === 'win32' ? 'npm.cmd' : 'npm'
if (process.argv.includes('--prebuild')) {
  console.log('  先构建前端（vite build）…')
  const r = spawnSync(PKG_CMD, ['run', 'build:app'], { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' })
  if (r.status !== 0) { console.error('  前端构建失败，停止打包。'); process.exit(r.status || 1) }
}
/**
 * 产物完整性：index.html 和每个 JS 里引用到的 assets/xxx 都得真实存在。
 * 2026-09-24 的包就是这样坏的：index.js 在，UniversePage-xxx.css 不在 → 「Unable to preload CSS」；
 * 更严重时 index.html 本身不在 → 整窗 Not found。
 */
function missingAssets(dir) {
  const idx = join(dir, 'index.html')
  if (!existsSync(idx) || statSync(idx).size < 200 || !/<script[^>]+src=/.test(readFileSync(idx, 'utf8'))) return ['index.html']
  const miss = new Set()
  const files = [idx]
  const assets = join(dir, 'assets')
  if (existsSync(assets)) for (const f of readdirSync(assets)) if (/\.(js|mjs|css|html)$/.test(f)) files.push(join(assets, f))
  for (const f of files) {
    for (const m of readFileSync(f, 'utf8').matchAll(/assets\/([\w.\-]+\.(?:js|mjs|css|wasm|woff2?|png|svg))/g)) {
      if (!existsSync(join(assets, m[1]))) miss.add('assets/' + m[1])
    }
  }
  return [...miss]
}
const APP_DIST = join(ROOT, 'dist-app')
const miss0 = missingAssets(APP_DIST)
if (miss0.length) {
  console.error('')
  console.error('  dist-app/ 不完整，缺：' + miss0.slice(0, 8).join('、') + (miss0.length > 8 ? ` 等 ${miss0.length} 个` : ''))
  console.error('  用 npm run build:exe（会先单独构建 dist-app）。浏览器版开着也没关系，它用的是 dist/。')
  process.exit(1)
}
mkdirSync(join(ROOT, 'resources'), { recursive: true })

const started = Date.now()
const expect = expectedBytes()
const firstRun = expect === FALLBACK_BYTES

console.log('')
console.log('  正在打包桌面版 EXE')
console.log(firstRun
  ? '  第一次打包没有参考体积，进度是估的；跑完会记下来，下次就准了。'
  : `  参考上次的产物体积 ${(expect / 1024 / 1024).toFixed(0)}MB 估算进度。`)
console.log('')

/**
 * electron-builder 的输出照常透传。
 *
 * 它自己那些行（下载运行时的进度、packaging 提示）是有用的，
 * 不能吞掉；只是在没有输出的那几分钟里由进度条顶上。
 * 每次它打印一行，就先把进度条那行擦掉，免得两边打架。
 */
const child = spawn(
  process.platform === 'win32' ? 'npx.cmd' : 'npx',
  ['electron-builder', '--win', '--x64'],
  { cwd: ROOT, shell: process.platform === 'win32' }
)

let lastNote = '准备中'
const clearLine = () => process.stdout.write('\r' + ' '.repeat(90) + '\r')

function onOutput(buf) {
  const text = String(buf)
  clearLine()
  process.stdout.write(text)
  // 从它的输出里认出当前阶段，显示在进度条右边
  if (/packaging/i.test(text)) lastNote = '打包中'
  else if (/downloading/i.test(text)) lastNote = '下载运行时'
  else if (/building.*portable|portable/i.test(text)) lastNote = '压缩成 exe'
  else if (/signing|winCodeSign/i.test(text)) lastNote = '处理签名工具'
}
child.stdout.on('data', onOutput)
child.stderr.on('data', onOutput)

const timer = setInterval(() => {
  if (!existsSync(OUT)) return
  const now = dirSize(OUT)
  const elapsed = Math.round((Date.now() - started) / 1000)
  drawBar(now / expect, elapsed, lastNote)
}, 1000)

child.on('close', code => {
  clearInterval(timer)
  clearLine()

  const elapsed = Math.round((Date.now() - started) / 1000)
  const mm = Math.floor(elapsed / 60)
  const ss = elapsed % 60

  if (code !== 0) {
    console.log('')
    console.log(`  打包失败（用时 ${mm}:${String(ss).padStart(2, '0')}），往上翻看报错。`)
    process.exit(code || 1)
  }

  // 记下这次的真实体积，下次估得准
  try {
    const finalSize = dirSize(OUT)
    if (finalSize > 10 * 1024 * 1024) writeFileSync(SIZE_FILE, String(finalSize))
  } catch { /* 记不下就下次还用兜底 */ }

  // 装进包里的那一份再查一遍
  const packed = join(OUT, 'win-unpacked', 'resources', 'app', 'dist-app')
  if (existsSync(packed)) {
    const miss1 = missingAssets(packed)
    if (miss1.length) {
      console.error('  包里的前端文件不完整，缺：' + miss1.slice(0, 8).join('、') + '。不要分发这次的产物。')
      process.exit(1)
    }
  }
  console.log('')
  console.log(`  打包完成，用时 ${mm}:${String(ss).padStart(2, '0')}`)
  for (const f of readdirSync(OUT)) {
    if (!f.endsWith('.exe')) continue
    const kind = f.includes('安装') ? '安装版（推荐：装完桌面和开始菜单都有图标，启动快）'
      : f.includes('免安装') ? '免安装版（单文件，每次启动要先解压，第一次打开会慢十几秒）' : ''
    console.log(`  产物：dist-desktop\\${f}（${(statSync(join(OUT, f)).size / 1024 / 1024).toFixed(0)}MB）${kind ? '  ' + kind : ''}`)
  }
  console.log('')
})

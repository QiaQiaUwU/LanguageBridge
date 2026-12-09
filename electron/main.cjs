/**
 * Electron 主进程。
 *
 * 扩展名必须是 .cjs：package.json 里写了 "type": "module"，
 * 叫 main.js 的话 Node 会按 ESM 解析，require 一上来就报
 * "require is not defined in ES module scope"。
 *
 * 做两件事：
 *  1. 起一个正常的应用窗口，装的还是原来那个网页（前端代码一行没改）
 *  2. 再起一个无边框、置顶、透明的小窗口当桌面悬浮球 —— 这是浏览器做不到的部分
 *
 * 服务端仍然是 scripts/server.mjs 那一套，这里只负责把它拉起来并读 port.txt。
 * 所以「浏览器里跑」和「装成桌面应用」共用同一套后端和数据，不会分叉。
 */
const { app, BrowserWindow, ipcMain, screen, shell, Tray, Menu, nativeImage } = require('electron')
const { spawn } = require('node:child_process')
const { existsSync, readFileSync, writeFileSync, mkdirSync, createWriteStream, appendFileSync, statSync } = require('node:fs')
const { join } = require('node:path')
const http = require('node:http')

/**
 * 程序目录和数据目录要分开。
 *
 * 打包后 __dirname 在 resources/app 里（只读，portable 版还是临时解压出来的），
 * 往那儿写 port.txt、data/、resources/ 要么失败要么下次就没了。
 * 数据一律放 userData（%APPDATA%/LanguageBridge）。
 */
const ROOT = app.isPackaged ? join(process.resourcesPath, 'app') : join(__dirname, '..')
/**
 * 数据目录。
 *
 * 默认 %APPDATA%\LanguageBridge（安装目录只读、免安装版每次解压到临时目录）。
 * 托盘菜单「数据目录…」可以改指到别处 —— 比如直接用源码版项目文件夹，
 * 桌面版和浏览器版就是同一份词库和文章。选择记在 userData/data-root.txt 里。
 */
const DATA_ROOT_FILE = join(app.getPath('userData'), 'data-root.txt')
/** 托盘里选过的数据目录（不管现在在不在）；没选过是空 */
function chosenDataRootPath() {
  try { return readFileSync(DATA_ROOT_FILE, 'utf-8').trim() } catch { return '' }
}
/**
 * 开机自启：系统登录项带着这个参数启动（托盘「开机启动」设的）。
 * 这时不弹主窗口，只出悬浮球和托盘；服务等得更久（开机时磁盘、杀毒都在忙）。
 */
const AUTOSTART = process.argv.includes('--autostart')
/**
 * 数据目录。启动时定（见 resolveDataRoot），之后不变。
 * 2026-12-02：原来模块一加载就定 —— 选的目录在 F 盘这种开机时还没挂上的盘上，existsSync 一失败就悄悄退回
 * %APPDATA%，开机自启起来的是一个空库（或者干脆起不来）。现在先等那个盘一会儿，等不到就明说，不悄悄换目录。
 */
let DATA_ROOT = app.isPackaged ? app.getPath('userData') : ROOT
let PORT_FILE = join(DATA_ROOT, 'port.txt')
let LOG_DIR = join(DATA_ROOT, 'logs')
let LOG_FILE = join(LOG_DIR, 'server.log')
function setDataRoot(dir) {
  DATA_ROOT = dir
  PORT_FILE = join(DATA_ROOT, 'port.txt')
  LOG_DIR = join(DATA_ROOT, 'logs')
  LOG_FILE = join(LOG_DIR, 'server.log')
}
async function resolveDataRoot() {
  if (!app.isPackaged) return true
  const chosen = chosenDataRootPath()
  if (!chosen) return true
  // 开机时盘可能还没挂上（移动硬盘、BitLocker、网络盘）：最多等 90 秒
  const deadline = Date.now() + (AUTOSTART ? 90000 : 8000)
  while (!existsSync(chosen) && Date.now() < deadline) {
    bootLog(`等数据目录 ${chosen}`)
    await new Promise(r => setTimeout(r, 3000))
  }
  if (existsSync(chosen)) { setDataRoot(chosen); return true }
  bootLog(`数据目录不在：${chosen}`)
  const { dialog } = require('electron')
  const r = await dialog.showMessageBox({
    type: 'warning', buttons: ['重试', '用默认目录', '退出'], defaultId: 0, cancelId: 2,
    message: '数据目录不在', detail: chosen
  })
  if (r.response === 0) return resolveDataRoot()
  if (r.response === 2) return false
  return true
}

/**
 * 壳自己的启动日志，放在 userData（数据目录可能就是起不来的原因，不能写在那儿）。
 * 开机自启失败时没有窗口可看，靠它查。只留最近 200 行。
 */
const BOOT_LOG = join(app.getPath('userData'), 'boot.log')
function bootLog(msg) {
  try {
    mkdirSync(app.getPath('userData'), { recursive: true })
    let old = ''
    try { old = readFileSync(BOOT_LOG, 'utf-8') } catch { /* 第一次 */ }
    const lines = (old + `[${new Date().toISOString()}]${AUTOSTART ? ' [自启]' : ''} ${msg}\n`).split('\n').slice(-200)
    writeFileSync(BOOT_LOG, lines.join('\n'))
  } catch { /* 写不了日志不影响启动 */ }
}
/** 每天几点之后提醒复习 */
const REMIND_HOUR = 9
/**
 * 桌面版用自己的端口，不跟「启动LanguageBridge.bat」那个浏览器版抢 58712。
 * 原来两边默认端口一样：浏览器版开着时，桌面版的服务发现端口上已经是 LanguageBridge，
 * 就直接退出「让给它」，而桌面版的数据目录里又没有 port.txt，壳干等 60 秒报启动失败。
 */
const DESKTOP_PORT = 58722

let mainWin = null
let ballWin = null
let serverProc = null
let lastServerError = ''
let serverFailed = false
let tray = null
/** 真的要退出（托盘/球菜单点了「退出」）。否则关主窗口只是收起到悬浮球 */
let quitting = false
/** 用户在托盘里关掉了悬浮球 */
let ballDisabled = false
const ICON = join(__dirname, '..', app.isPackaged ? 'dist-app' : 'public', 'icon.ico')

/** 端口上跑的是不是本程序的服务，并且已经能响应 */
function healthy(port) {
  return new Promise(resolve => {
    const req = http.get({ host: '127.0.0.1', port, path: '/api/health', timeout: 800 }, res => {
      let body = ''
      res.on('data', c => { body += c })
      res.on('end', () => {
        try { resolve(res.statusCode === 200 && !!JSON.parse(body).ok) } catch { resolve(false) }
      })
    })
    req.on('timeout', () => { req.destroy(); resolve(false) })
    req.on('error', () => resolve(false))
  })
}

/**
 * 等服务真正能用。
 *
 * 原来只要 port.txt 存在就认为服务起来了 —— 但 port.txt 是上次运行留下的，
 * 第二次打开时壳立刻去连一个还没监听的端口，窗口里就是「无法访问此页面」，
 * 看起来就是「点不开」。现在读到端口后还要 /api/health 回 ok 才算数。
 * 服务进程非正常退出就立刻报错，不再干等 60 秒。
 */
/**
 * 2026-12-02：原来固定等 90 秒。源码版（npx electron）的服务在监听端口之前要先检查依赖、
 * 源码一变就整个 vite build；开机时磁盘和杀毒都在忙，这一步常常超过 90 秒 —— 壳就报「启动失败」并退出，
 * 后面服务其实起来了也没人用。现在：服务日志还在往下写（在装依赖、在构建）就接着等，
 * 日志一分钟没动静、或者总共过了 10 分钟才算失败。
 */
function waitForPort(idleMs = 60000, maxMs = 600000) {
  return new Promise((resolve, reject) => {
    const started = Date.now()
    let lastSize = -1
    let lastGrow = Date.now()
    const tick = async () => {
      if (serverFailed) return reject(new Error(lastServerError || '服务启动失败'))
      const candidates = new Set([DESKTOP_PORT])
      if (existsSync(PORT_FILE)) {
        const n = parseInt(readFileSync(PORT_FILE, 'utf-8').trim(), 10)
        if (n > 0) candidates.add(n)
      }
      for (const p of candidates) if (await healthy(p)) return resolve(p)
      let size = 0
      try { size = statSync(LOG_FILE).size } catch { /* 还没有日志 */ }
      if (size !== lastSize) { lastSize = size; lastGrow = Date.now() }
      const waited = Math.round((Date.now() - started) / 1000)
      if (Date.now() - lastGrow > idleMs) return reject(new Error(`服务 ${waited} 秒没有起来，日志一分钟没有更新`))
      if (Date.now() - started > maxMs) return reject(new Error(`服务 ${waited} 秒没有起来`))
      setTimeout(tick, 500)
    }
    tick()
  })
}

/** 日志最后几行，放进报错对话框里 */
function logTail(n = 12) {
  try {
    return readFileSync(LOG_FILE, 'utf-8').trim().split('\n').slice(-n).join('\n')
  } catch { return '' }
}

function startServer() {
  // 用 Electron 自带的 Node 跑 server.mjs，用户机器上不用另外装 Node
  const entry = join(ROOT, 'scripts', 'server.mjs')
  if (!existsSync(entry)) {
    // 打包漏了 scripts/，或者 asar 没关掉 —— 直接说清楚，别让窗口一直白着
    lastServerError = `找不到服务入口：${entry}`
    return
  }
  // 服务的输出写进日志文件：打包版没有命令行窗口，出错时只能靠它
  let log = null
  try {
    mkdirSync(LOG_DIR, { recursive: true })
    log = createWriteStream(LOG_FILE, { flags: 'w' })
    log.write(`[${new Date().toISOString()}] 启动服务 ${entry}\n数据目录 ${DATA_ROOT}\n`)
  } catch { /* 写不了日志也照样启动 */ }
  const args = app.isPackaged ? [entry, `--port=${DESKTOP_PORT}`] : [entry]
  serverProc = spawn(process.execPath, args, {
    cwd: DATA_ROOT,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      LB_NO_OPEN_BROWSER: '1',
      // 开机自启：上次的构建产物还在就先用它，不在开机时装依赖、重新构建（下次手动打开再更新）
      ...(AUTOSTART ? { LB_FAST_START: '1' } : {}),
      LB_DATA_ROOT: DATA_ROOT,
      ...(app.isPackaged ? { LB_DIST: join(ROOT, 'dist-app') } : {}),
      LB_SEED_RESOURCES: app.isPackaged ? join(process.resourcesPath, 'resources') : '',
      LB_PACKAGED: app.isPackaged ? '1' : '0'
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  })
  for (const stream of [serverProc.stdout, serverProc.stderr]) {
    stream.on('data', chunk => {
      process.stdout.write(chunk)
      if (log) log.write(chunk)
    })
  }
  serverProc.on('error', err => {
    lastServerError = '服务启动失败：' + err.message
    serverFailed = true
  })
  serverProc.on('exit', code => {
    // 退出码 0：端口上已经有一个本程序的服务（重复打开），让给它，waitForPort 会连过去
    if (code && code !== 0) {
      lastServerError = `服务退出，退出码 ${code}`
      serverFailed = true
      console.error(lastServerError)
    }
  })
}

function createMain(port, hidden = false) {
  mainWin = new BrowserWindow({
    show: !hidden,
    width: 1360,
    height: 900,
    minWidth: 900,
    minHeight: 600,
    title: 'LanguageBridge',
    backgroundColor: '#ffffff',
    autoHideMenuBar: true,
    icon: ICON,          // 窗口左上角和任务栏用 LanguageBridge 的图标，不是 Electron 默认图标
    webPreferences: { contextIsolation: true }
  })
  mainWin.loadURL(`http://127.0.0.1:${port}/`)
  // 服务偶尔在健康检查通过后还要一会儿才能出页面（首次复制资源、导入词库），加载失败就隔一秒再试，最多 10 次
  let retries = 0
  mainWin.webContents.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
    if (!isMainFrame || !mainWin || retries >= 10) return
    retries++
    setTimeout(() => { if (mainWin) mainWin.loadURL(`http://127.0.0.1:${port}/`) }, 1000)
  })
  /**
   * 点右上角 × 只是把窗口收起来，不销毁。
   *
   * 原来是真关：页面一销毁，悬浮球要问的「待复习几个词」「有没有在放音频」
   * 全都没人回答，球上的播放键也就成了摆设 —— 悬浮球的构想本身就是
   * 「窗口不在眼前时还能控制播客、收提醒」，所以窗口得活着。
   * 真正退出走托盘菜单或球的右键菜单。
   */
  mainWin.on('close', e => {
    if (quitting || ballDisabled) return
    e.preventDefault()
    mainWin.hide()
  })
  mainWin.on('closed', () => { mainWin = null; syncBall() })

  /**
   * 悬浮球只在主窗口不可见时出现。
   * 窗口开着的时候界面里已经有 FloatingAgentButton 了，再浮一个在桌面上就是重复。
   */
  mainWin.on('minimize', syncBall)
  mainWin.on('restore', syncBall)
  mainWin.on('show', syncBall)
  mainWin.on('hide', syncBall)
  mainWin.on('focus', syncBall)
  mainWin.on('blur', syncBallSoon)

  // 外部链接走系统浏览器，不要在应用里打开
  mainWin.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })
}

/**
 * 桌面悬浮球。
 *
 * frame:false + transparent + alwaysOnTop 是浮在桌面上的三件套；
 * setIgnoreMouseEvents(true, { forward: true }) 让球以外的透明区域点击穿透，
 * 否则这个窗口会挡住底下的东西。球本身要能点，所以渲染进程在鼠标移到球上时
 * 通过 IPC 把穿透临时关掉。
 */
/** 主窗口看不见时才显示球 */
function syncBall() {
  if (!ballWin || ballWin.isDestroyed()) return
  if (ballDisabled) { ballWin.hide(); return }
  /**
   * 主窗口在前台（有焦点）时藏起来，页面里已经有 FloatingAgentButton 了；
   * 最小化、收起、或者你切到别的软件去了，球就出来。
   * 原来只在最小化时出现 —— 切到 Word 查资料时窗口还开在后面，球却不见了，
   * 这恰恰是最需要它的时候。blur 之后稍等一下再判断，避免点球本身引起闪烁。
   */
  const hidden = !mainWin || mainWin.isDestroyed() || mainWin.isMinimized() || !mainWin.isVisible() || !mainWin.isFocused()
  if (hidden) { if (!ballWin.isVisible()) ballWin.showInactive() }
  else ballWin.hide()
}
const syncBallSoon = () => setTimeout(syncBall, 120)

/** 球的位置记在数据目录里，拖到哪下次就在哪 */
/** 数据目录启动时才定下来，位置文件跟着它现算 */
const ballPosFile = () => join(DATA_ROOT, 'ball-pos.json')
function loadBallPos(w, h) {
  const area = screen.getPrimaryDisplay().workArea
  const def = { x: area.x + area.width - w - 20, y: area.y + area.height - h - 20 }
  try {
    const p = JSON.parse(readFileSync(ballPosFile(), 'utf-8'))
    // 显示器换了、分辨率变了，保存的位置可能在屏幕外 —— 那就回默认位置
    const on = screen.getAllDisplays().some(d =>
      p.right - 40 >= d.workArea.x && p.right <= d.workArea.x + d.workArea.width + 40 &&
      p.bottom - 40 >= d.workArea.y && p.bottom <= d.workArea.y + d.workArea.height + 40)
    if (on) return { x: Math.round(p.right - w), y: Math.round(p.bottom - h) }
  } catch { /* 没存过 */ }
  return def
}
function saveBallPos() {
  if (!ballWin || ballWin.isDestroyed()) return
  const b = ballWin.getBounds()
  try { writeFileSync(ballPosFile(), JSON.stringify({ right: b.x + b.width, bottom: b.y + b.height })) } catch { /* 存不下就算了 */ }
}

function createBall(port) {
  const W0 = 260, H0 = 120
  const pos = loadBallPos(W0, H0)
  ballWin = new BrowserWindow({
    width: W0,
    height: H0,
    x: pos.x,
    y: pos.y,
    frame: false,
    transparent: true,
    resizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    focusable: false,
    show: false,
    webPreferences: {
      contextIsolation: true,
      preload: join(__dirname, 'preload.cjs')
    }
  })
  ballWin.setAlwaysOnTop(true, 'screen-saver')
  ballWin.setVisibleOnAllWorkspaces?.(true)
  ballWin.loadFile(join(__dirname, 'ball.html'))
  // 默认穿透，鼠标压到球上时渲染进程会喊停
  ballWin.setIgnoreMouseEvents(true, { forward: true })
  ballWin.on('closed', () => { ballWin = null })

  ipcMain.on('ball:mouse', (_e, overBall) => {
    if (!ballWin) return
    ballWin.setIgnoreMouseEvents(!overBall, { forward: true })
  })

  /** 长按球 → 打开对话窗口（主窗口并跳到助手） */
  ipcMain.on('ball:open-chat', () => {
    if (mainWin && !mainWin.isDestroyed()) {
      if (mainWin.isMinimized()) mainWin.restore()
      mainWin.show()
      mainWin.focus()
      mainWin.webContents.executeJavaScript('window.__lbOpenAgent && window.__lbOpenAgent()').catch(() => {})
    } else {
      createMain(port)
      mainWin.webContents.once('did-finish-load', () => {
        mainWin.webContents.executeJavaScript('window.__lbOpenAgent && window.__lbOpenAgent()').catch(() => {})
      })
    }
  })

  /** 球上的播放控制转发给主窗口里的页面 */
  ipcMain.on('ball:media', (_e, action) => {
    if (mainWin && !mainWin.isDestroyed()) {
      mainWin.webContents
        .executeJavaScript(`window.__lbMedia && window.__lbMedia(${JSON.stringify(action)})`)
        .catch(() => {})
    }
  })

  /**
   * 每天提醒一次。
   *
   * 不用系统通知，就在球上点一个数字角标 —— 通知弹一下就没了，
   * 角标一直在那儿，反而更管用。每天只在第一次到点时弹一次面板，
   * 之后只留角标。
   */
  let lastRemindDay = ''

  async function pollDue() {
    if (!mainWin || mainWin.isDestroyed()) return
    try {
      const n = await mainWin.webContents.executeJavaScript(
        'window.__lbDueCount ? window.__lbDueCount() : 0'
      )
      if (!ballWin || ballWin.isDestroyed()) return
      ballWin.webContents.send('ball:due', n)

      const today = new Date().toISOString().slice(0, 10)
      const hour = new Date().getHours()
      // 每天固定时间之后提醒一次，太早不打扰
      if (n > 0 && hour >= REMIND_HOUR && lastRemindDay !== today) {
        lastRemindDay = today
        ballWin.showInactive()
        ballWin.webContents.send('ball:remind', n)
      }
    } catch {
      /* 页面还没加载好，下一轮再问 */
    }
  }

  setInterval(pollDue, 5 * 60 * 1000)
  setTimeout(pollDue, 8000)

  /**
   * 自定义定时提醒（"每 30 分钟提醒我喝水"这类）。
   *
   * 跟上面那个每日复习提醒分开：那个一天一次、按到期词数；
   * 这个是用户自己设的间隔，到点就推。页面侧 dueReminders() 取出的同时
   * 会把下一次时间往后推，所以这里不需要自己记状态。
   */
  async function pollReminders() {
    if (!mainWin || mainWin.isDestroyed()) return
    try {
      const list = await mainWin.webContents.executeJavaScript(
        'window.__lbDueReminders ? window.__lbDueReminders() : []'
      )
      if (!Array.isArray(list) || !list.length) return
      if (!ballWin || ballWin.isDestroyed()) return
      ballWin.showInactive()
      ballWin.webContents.send('ball:reminders', list)
    } catch {
      /* 页面还没就绪，下一轮再问 */
    }
  }
  setInterval(pollReminders, 60 * 1000)

  /**
   * 有没有音频在播 —— 决定长按能不能调出操作台。
   * 播客在后台放着的时候才需要那个面板，闲着的时候给个空面板没意义。
   */
  async function pollAudio() {
    if (!mainWin || mainWin.isDestroyed() || !ballWin || ballWin.isDestroyed()) return
    try {
      const info = await mainWin.webContents.executeJavaScript(
        'window.__lbNowPlaying ? window.__lbNowPlaying() : { playing: false }'
      )
      ballWin.webContents.send('ball:audio', info)
    } catch {
      /* 页面还没就绪，下一轮再问 */
    }
  }
  setInterval(pollAudio, 2000)

  ipcMain.on('ball:open-app', () => showMain(port))

  /**
   * 改尺寸时以右下角为锚点。
   *
   * 球画在窗口右下角，原来直接 setSize —— 左上角不动、窗口往右下长，
   * 结果每展开一次面板，球就在屏幕上跳一下，还可能跳出屏幕。
   */
  ipcMain.on('ball:resize', (_e, w, h) => {
    if (!ballWin || ballWin.isDestroyed()) return
    const b = ballWin.getBounds()
    const nw = Math.round(w), nh = Math.round(h)
    ballWin.setBounds({ x: b.x + b.width - nw, y: b.y + b.height - nh, width: nw, height: nh })
  })

  /** 拖动：渲染进程报告指针在屏幕上移动了多少，这里挪窗口 */
  let dragOrigin = null
  ipcMain.on('ball:drag-start', () => {
    if (!ballWin || ballWin.isDestroyed()) return
    dragOrigin = { win: ballWin.getBounds(), cursor: screen.getCursorScreenPoint() }
  })
  ipcMain.on('ball:drag-move', () => {
    if (!dragOrigin || !ballWin || ballWin.isDestroyed()) return
    const c = screen.getCursorScreenPoint()
    ballWin.setBounds({
      ...dragOrigin.win,
      x: dragOrigin.win.x + c.x - dragOrigin.cursor.x,
      y: dragOrigin.win.y + c.y - dragOrigin.cursor.y
    })
  })
  ipcMain.on('ball:drag-end', () => {
    if (!dragOrigin) return
    dragOrigin = null
    // 松手后贴边：离屏幕左右边缘 60px 以内就吸过去，跟手机悬浮球一个手感
    const b = ballWin.getBounds()
    const d = screen.getDisplayMatching(b).workArea
    let x = b.x
    const ballRight = b.x + b.width - 20
    if (d.x + d.width - ballRight < 60) x = d.x + d.width - b.width
    const y = Math.min(Math.max(b.y, d.y - b.height + 90), d.y + d.height - b.height)
    ballWin.setBounds({ ...b, x, y })
    saveBallPos()
  })

  /** 右键球：一个小菜单，至少得有「退出」—— 原来关了主窗口就没有办法退出程序 */
  ipcMain.on('ball:menu', () => {
    Menu.buildFromTemplate(trayMenuTemplate(port)).popup({ window: ballWin })
  })
}

function showMain(port) {
  if (mainWin && !mainWin.isDestroyed()) {
    if (mainWin.isMinimized()) mainWin.restore()
    mainWin.show()
    mainWin.focus()
  } else {
    createMain(port)
  }
}

function trayMenuTemplate(port) {
  return [
    { label: '打开 LanguageBridge', click: () => showMain(port) },
    {
      label: '显示桌面悬浮球',
      type: 'checkbox',
      checked: !ballDisabled,
      click: item => { ballDisabled = !item.checked; syncBall(); refreshTray(port) }
    },
    { label: '在浏览器里打开', click: () => shell.openExternal(`http://127.0.0.1:${port}/`) },
    { label: '打开数据目录', click: () => shell.openPath(DATA_ROOT) },
    { label: '数据目录…', click: () => pickDataRoot() },
    { label: '开机启动', type: 'checkbox', checked: loginItem().openAtLogin, click: item => { setLoginItem(item.checked); refreshTray(port) } },
    { type: 'separator' },
    { label: '退出', click: () => { quitting = true; app.quit() } }
  ]
}

/**
 * 换数据目录：选一个文件夹（通常是源码版的项目文件夹，里面有 data/ resources/），重启生效。
 * 浏览器版正开着同一个目录时拒绝 —— 两个服务同时写一份数据会互相覆盖。
 */
async function pickDataRoot() {
  const { dialog } = require('electron')
  const r = await dialog.showOpenDialog({ title: '选择数据目录', defaultPath: DATA_ROOT, properties: ['openDirectory'] })
  if (r.canceled || !r.filePaths[0]) return
  const dir = r.filePaths[0]
  if (!existsSync(join(dir, 'data')) && !existsSync(join(dir, 'resources'))) {
    const c = await dialog.showMessageBox({ type: 'question', buttons: ['仍然使用', '取消'], defaultId: 1,
      message: '这个文件夹里没有 data 或 resources', detail: dir })
    if (c.response !== 0) return
  }
  try {
    const port = parseInt(readFileSync(join(dir, 'port.txt'), 'utf-8').trim(), 10)
    if (port && port !== DESKTOP_PORT && await healthy(port)) {
      await dialog.showMessageBox({ type: 'warning', message: '浏览器版正在使用这个目录', detail: '先用「停止LanguageBridge.bat」停掉它，再来切换。' })
      return
    }
  } catch { /* 没有 port.txt */ }
  writeFileSync(DATA_ROOT_FILE, dir)
  quitting = true
  app.relaunch()
  app.exit(0)
}

/**
 * 开机启动（系统登录项）。
 * 免安装版的 process.execPath 是每次解压出来的临时目录，开机时那个 exe 已经不在了 ——
 * 要登记 electron-builder 给的 PORTABLE_EXECUTABLE_FILE（免安装版 exe 本身）。
 * 源码版（npx electron）登记 electron.exe + main.cjs 的路径。
 */
function loginTarget() {
  if (process.env.PORTABLE_EXECUTABLE_FILE) return { path: process.env.PORTABLE_EXECUTABLE_FILE, args: ['--autostart'] }
  if (app.isPackaged) return { path: process.execPath, args: ['--autostart'] }
  return { path: process.execPath, args: [join(__dirname, 'main.cjs'), '--autostart'] }
}
function loginItem() {
  try { return app.getLoginItemSettings(loginTarget()) } catch { return { openAtLogin: false } }
}
function setLoginItem(on) {
  const t = loginTarget()
  app.setLoginItemSettings({ openAtLogin: on, path: t.path, args: t.args })
  bootLog(`开机启动 ${on ? '打开' : '关闭'}：${t.path} ${t.args.join(' ')}`)
}

function refreshTray(port) {
  if (tray) tray.setContextMenu(Menu.buildFromTemplate(trayMenuTemplate(port)))
}

/** 托盘图标：窗口收起后找回来的正规入口，也是退出的地方 */
function createTray(port) {
  try {
    const img = existsSync(ICON) ? nativeImage.createFromPath(ICON) : nativeImage.createEmpty()
    tray = new Tray(img)
    tray.setToolTip('LanguageBridge')
    tray.on('click', () => showMain(port))
    refreshTray(port)
  } catch (e) {
    console.error('托盘创建失败（不影响使用）：', e.message)
  }
}

/**
 * 只开一个。再双击 exe 时把已经开着的窗口叫到前面，
 * 而不是再起一套服务、两份进程抢同一个数据目录。
 */
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => {
    // 窗口被收起到悬浮球/托盘时，再双击图标应该把它叫回来
    if (!mainWin || mainWin.isDestroyed()) return
    if (mainWin.isMinimized()) mainWin.restore()
    mainWin.show()
    mainWin.focus()
  })

  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null)   // 去掉 File / Edit / View 菜单栏
    bootLog(`启动 ${process.execPath} ${process.argv.slice(1).join(' ')}`)
    if (!(await resolveDataRoot())) { app.quit(); return }
    bootLog(`数据目录 ${DATA_ROOT}`)
    // 开机时显卡驱动、桌面还没就绪，透明置顶的小窗偶尔建不出来：晚几秒再起
    if (AUTOSTART) await new Promise(r => setTimeout(r, 5000))
    const boot = async () => {
      serverFailed = false
      lastServerError = ''
      startServer()
      try {
        const port = await waitForPort()
        bootLog(`服务就绪，端口 ${port}`)
        createMain(port, AUTOSTART)
        createBall(port)
        createTray(port)
        syncBall()
      } catch (e) {
        bootLog(`启动失败：${e.message} ${lastServerError}`)
        if (serverProc && !serverProc.killed) serverProc.kill()
        const { dialog } = require('electron')
        const r = await dialog.showMessageBox({
          type: 'error', buttons: ['重试', '退出'], defaultId: 0, cancelId: 1,
          message: '启动失败',
          detail: [
            e.message,
            lastServerError !== e.message ? lastServerError : '',
            logTail() ? '—— 服务日志 ——\n' + logTail() : '',
            LOG_FILE,
            BOOT_LOG
          ].filter(Boolean).join('\n\n')
        })
        if (r.response === 0) return boot()
        app.quit()
      }
    }
    await boot()
  })
}

app.on('window-all-closed', () => {
  // 悬浮球关掉主窗口后还留着，所以这里不自动退出（macOS 习惯也是如此）
  if (process.platform !== 'darwin' && !ballWin) app.quit()
})

app.on('before-quit', () => {
  quitting = true
  saveBallPos()
  if (serverProc && !serverProc.killed) serverProc.kill()
})

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { resolve } from 'path'

function aiProxyPlugin() {
  return {
    name: 'ai-proxy',
    configureServer(server: any) {
      server.middlewares.use('/__ai_proxy', (req: any, res: any) => {
        if (req.method !== 'POST') {
          res.statusCode = 405
          res.end()
          return
        }
        const chunks: Buffer[] = []
        req.on('data', (chunk: any) => { chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)) })
        req.on('end', async () => {
          const ac = new AbortController()
          req.on('aborted', () => ac.abort())
          res.on('close', () => { if (!res.writableEnded) ac.abort() })
          try {
            const body = Buffer.concat(chunks).toString('utf8')
            const { url, method, headers, payload } = JSON.parse(body)
            const reqMethod = method === 'GET' ? 'GET' : 'POST'
            const upstream = await fetch(url, {
              method: reqMethod,
              headers: headers || {},
              body: reqMethod === 'GET' ? undefined : JSON.stringify(payload),
              signal: ac.signal
            })
            const text = await upstream.text()
            if (res.writableEnded) return
            res.statusCode = upstream.status
            res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json; charset=utf-8')
            res.end(text)
          } catch (e) {
            if (ac.signal.aborted || res.writableEnded) return
            res.statusCode = 200
            res.setHeader('Content-Type', 'application/json; charset=utf-8')
            res.end(JSON.stringify({ __proxyError: e instanceof Error ? e.message : String(e) }))
          }
        })
      })
      server.middlewares.use('/__serverinfo', async (req: any, res: any) => {
        const os = await import('node:os')
        const nets = os.networkInterfaces()
        let ip = '127.0.0.1'
        for (const name of Object.keys(nets)) {
          if (/^(vEthernet|VMware|VirtualBox|Loopback|docker|veth)/i.test(name)) continue
          for (const net of nets[name] || []) {
            if (net.family === 'IPv4' && !net.internal) { ip = net.address; break }
          }
          if (ip !== '127.0.0.1') break
        }
        const port = server.config.server.port || 3000
        res.setHeader('Content-Type', 'application/json; charset=utf-8')
        res.end(JSON.stringify({ lan_url: `http://${ip}:${port}/`, ip, port }))
      })
    }
  }
}

export default defineConfig({
  server: {
    port: 3000,
    host: true, // 监听 0.0.0.0，允许局域网内其它设备（手机/平板）访问
  },

  /**
   * 必须是绝对路径 '/'。
   *
   * 原来是 './'：页面在 /dictation/article/12 这种两级路由上刷新时，
   * index.html 里的 ./assets/xxx.js 会被解析成 /dictation/article/assets/xxx.js，
   * 服务端找不到返回 404，整页空白。手机上从书签、分享链接、刷新进来都会中招。
   * 桌面版也是通过 http://127.0.0.1 加载，不需要相对路径。
   */
  base: '/',

  plugins: [
    vue(),
    aiProxyPlugin()
  ],

  resolve: {
    dedupe: ['three'],
    alias: [
      { find: '@', replacement: resolve(__dirname, '.') },
      { find: '@shared', replacement: resolve(__dirname, './shared') },
      { find: '@apps', replacement: resolve(__dirname, './apps') },
      { find: '@src', replacement: resolve(__dirname, './src') }
    ]
  },

  build: {
    /**
     * 目标浏览器放低到 2020 年前后的手机。
     *
     * es2020 会原样保留 class 私有字段、static 块、逻辑赋值（||= ??=）这类语法，
     * 旧一点的 iOS Safari / 安卓 WebView / 微信内置浏览器解析到就整包报语法错，
     * 连 Vue 都起不来 —— 这正是「手机扫码一片空白」的典型成因。
     * 下面这组目标会让 esbuild 把这些语法降级掉；运行时 API 缺失另由 main.ts 兜底提示。
     */
    target: ['es2019', 'chrome79', 'safari13', 'firefox78', 'edge88'],
    cssTarget: ['chrome79', 'safari13'],
    emptyOutDir: true,
    sourcemap: false,

    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
          graph: ['3d-force-graph'],
          vue: ['vue', 'vue-router', 'pinia'],
          pdf: ['pdfjs-dist'],
          docx: ['mammoth']
        }
      },
      maxParallelFileOps: 2
    },

    /**
     * 关掉"大于 500kB 就警告"那条提示。
     *
     * 大块已经按库拆开了（three / 3d-force-graph / pdfjs / mammoth 各自成块），
     * 剩下的确实就是那么大 —— 三维图和 PDF 解析本来就是几百 kB 起。
     * 这是本地跑的桌面应用，不是要抢首屏的网页，
     * 每次构建都刷一屏黄字只会淹掉真正的报错。
     */
    chunkSizeWarningLimit: 1200
  },

  optimizeDeps: {
    include: ['vue', 'vue-router', 'pinia']
  }
})

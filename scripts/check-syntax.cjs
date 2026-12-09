const { stripTypeScriptTypes } = require('node:module')
const fs = require('fs'), vm = require('vm')
for (const f of process.argv.slice(2)) {
  let s = fs.readFileSync(f, 'utf8')
  if (f.endsWith('.vue')) { const m = /<script setup lang="ts">([\s\S]*?)<\/script>/.exec(s); s = m ? m[1] : '' }
  try {
    const js = stripTypeScriptTypes(s, { mode: 'transform' })
    // 只做语法检查：包成模块交给 V8 解析
    require('child_process').execFileSync(process.execPath, ['--input-type=module', '--check'], { input: js })
    console.log('ok  ', f)
  } catch (e) { console.log('FAIL', f, String(e.stderr || e.message).split('\n').slice(0, 6).join('\n')) }
}

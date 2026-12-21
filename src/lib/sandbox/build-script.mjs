/**
 * 在沙箱工作区里执行的真实构建脚本（由平台注入，模型不可修改）。
 * 平台把项目文件物化到磁盘后，用 `node .platform/build.mjs` 触发本脚本，
 * 产物写入 dist/，失败时把结构化错误打到 stderr，供 Engineer 回灌修复。
 */
import fs from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import * as esbuild from 'esbuild'

const ENTRY = 'src/main.tsx'
const DATA_MANIFEST = 'src/aiea-data.json'
const UNAVAILABLE_STORAGE = ['localStorage', 'sessionStorage', 'indexedDB']
const ALLOWED_PACKAGES = ['react', 'react-dom']
const root = process.cwd()

const ERROR_MARK = '##ATOMS_ERRORS##'
const OK_MARK = '##ATOMS_OK##'

function listFiles(dir, acc = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) listFiles(full, acc)
    else acc.push(full)
  }
  return acc
}

function escapeForInline(code, tag) {
  return code.replace(new RegExp(`</${tag}`, 'gi'), `<\\/${tag}`)
}

const ERROR_CAPTURE = `(function () {
  function send(payload) { try { parent.postMessage(payload, '*') } catch (e) {} }
  window.addEventListener('error', function (e) {
    send({ type: 'preview:error', message: String((e && e.message) || '脚本执行出错'), line: e && e.lineno })
  })
  window.addEventListener('unhandledrejection', function (e) {
    send({ type: 'preview:error', message: 'Promise 未捕获：' + String(e.reason) })
  })
  window.addEventListener('load', function () { send({ type: 'preview:ready' }) })
})();`

function renderHtml({ title, css, js }) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${String(title).replace(/[<>&]/g, '')}</title>
<style>${escapeForInline(css, 'style')}</style>
</head>
<body>
<div id="root"></div>
<script>${ERROR_CAPTURE}</script>
<script>${escapeForInline(js, 'script')}</script>
</body>
</html>`
}

/** 白名单依赖与 node_modules 内部解析：模型只能引用 react/react-dom 及其传递依赖 */
const guardPlugin = {
  name: 'dependency-guard',
  setup(build) {
    build.onResolve({ filter: /^[^./]/ }, (args) => {
      if (args.importer.includes('node_modules')) return undefined
      const pkg = args.path.startsWith('@')
        ? args.path.split('/').slice(0, 2).join('/')
        : args.path.split('/')[0]
      if (!ALLOWED_PACKAGES.includes(pkg)) {
        return { errors: [{ text: `依赖 ${args.path} 不在白名单内（仅允许 react / react-dom）` }] }
      }
      return undefined
    })
  },
}

function fail(errors) {
  process.stderr.write(`${ERROR_MARK}${JSON.stringify(errors)}\n`)
  process.exit(1)
}

async function checkStorage(js) {
  // Let esbuild match global references. A string explaining the sandbox is not an API call.
  const define = {
    aieaData: '__AIEA_DATA_SDK_REFERENCE__',
    'globalThis.aieaData': '__AIEA_DATA_SDK_REFERENCE__',
  }
  for (const name of UNAVAILABLE_STORAGE) {
    const reference = `__AIEA_UNAVAILABLE_${name}__`
    define[name] = reference
    for (const host of ['window', 'globalThis', 'self']) define[`${host}.${name}`] = reference
  }
  const { code } = await esbuild.transform(js, { define, logLevel: 'silent' })
  for (const name of UNAVAILABLE_STORAGE) {
    if (code.includes(`__AIEA_UNAVAILABLE_${name}__`)) {
      fail([{ file: ENTRY, line: null, message: `应用脚本使用了沙箱中不可用的 ${name}。持久化请通过 aieaData.call 使用应用 SQLite 数据契约。` }])
    }
  }

  // Existing apps may first alias globalThis and then read the SDK property from the alias.
  const usesSDK = code.includes('__AIEA_DATA_SDK_REFERENCE__') || /\.aieaData\b|\[['"]aieaData['"]\]/.test(js)
  const hasManifest = fs.existsSync(path.join(root, DATA_MANIFEST))
  if (usesSDK !== hasManifest) {
    fail([{
      file: DATA_MANIFEST, line: null,
      message: hasManifest
        ? '应用保留了数据契约，但运行时代码未接入 aieaData。请保留 SQLite 读取和写入。'
        : '应用调用了 aieaData，请提供 src/aiea-data.json 数据契约。',
    }])
  }
}

async function main() {
  if (!fs.existsSync(path.join(root, ENTRY))) {
    fail([{ file: ENTRY, line: null, message: '缺少入口文件 src/main.tsx' }])
  }

  const outdir = path.join(root, 'dist')
  fs.mkdirSync(outdir, { recursive: true })

  let result
  try {
    result = await esbuild.build({
      entryPoints: [ENTRY],
      absWorkingDir: root,
      bundle: true,
      write: false,
      outdir: 'dist',
      format: 'iife',
      platform: 'browser',
      target: ['es2020'],
      jsx: 'automatic',
      minify: true,
      legalComments: 'none',
      logLevel: 'silent',
      define: { 'process.env.NODE_ENV': '"production"' },
      plugins: [guardPlugin],
    })
  } catch (err) {
    const errors = (err && err.errors) || []
    if (errors.length === 0) {
      fail([{ file: null, line: null, message: String(err && err.message ? err.message : err) }])
    }
    fail(
      errors.slice(0, 8).map((e) => ({
        file: e.location ? e.location.file : null,
        line: e.location ? e.location.line : null,
        message: e.text,
      })),
    )
  }

  const outputs = result.outputFiles || []
  const js = (outputs.find((f) => f.path.endsWith('.js')) || {}).text || ''
  const css = (outputs.find((f) => f.path.endsWith('.css')) || {}).text || ''
  if (!js) fail([{ file: ENTRY, line: null, message: '构建没有产出 JS 文件' }])

  await checkStorage(js)

  const title = process.env.APP_TITLE || '应用'
  const html = renderHtml({ title, css, js })
  fs.writeFileSync(path.join(outdir, 'index.html'), html)
  fs.writeFileSync(path.join(outdir, 'bundle.js'), js)
  fs.writeFileSync(path.join(outdir, 'bundle.css'), css)

  const files = listFiles(path.join(root, 'src')).map((f) => path.relative(root, f))
  process.stdout.write(
    `${OK_MARK}${JSON.stringify({
      bytes: Buffer.byteLength(html, 'utf8'),
      files,
      warnings: [],
    })}\n`,
  )
}

main().catch((err) => {
  fail([{ file: null, line: null, message: String((err && err.message) || err) }])
})

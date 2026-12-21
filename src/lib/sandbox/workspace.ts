import fs from 'node:fs'
import path from 'node:path'
import { getDataDir } from '../db/client'
import { APP_DATA_MANIFEST } from '../app-data/manifest'

/** 沙箱工作区：把版本快照物化到磁盘，交给真实命令去读写 */
export function workspacesRoot(): string {
  const dir = path.join(getDataDir(), 'workspaces')
  fs.mkdirSync(dir, { recursive: true })
  return dir
}

function assertSafeName(name: string) {
  if (!/^[a-zA-Z0-9._-]+$/.test(name)) {
    throw new Error(`非法的工作区名：${name}`)
  }
}

function packageJson(appName: string): string {
  return `${JSON.stringify(
    {
      name: 'atoms-app',
      private: true,
      version: '0.0.0',
      description: appName,
      scripts: {
        build: 'node .platform/build.mjs',
        typecheck: 'tsc --noEmit -p tsconfig.json',
      },
    },
    null,
    2,
  )}\n`
}

const TSCONFIG = `${JSON.stringify(
  {
    compilerOptions: {
      target: 'ES2020',
      lib: ['DOM', 'DOM.Iterable', 'ES2020'],
      jsx: 'react-jsx',
      module: 'ESNext',
      moduleResolution: 'bundler',
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      esModuleInterop: true,
      forceConsistentCasingInFileNames: true,
      types: [],
    },
    include: ['src', '.platform/types.d.ts'],
  },
  null,
  2,
)}\n`

/** 让 tsc 认识 CSS 副作用 import，避免每轮都报一个假错 */
const AMBIENT_TYPES = `declare module '*.css'
declare module '*.svg'
`

const APP_DATA_TYPES = `declare const aieaData: {
  call<T = unknown>(operation: string, args?: readonly (string | number | null)[]): Promise<T>
}
`

function buildScriptSource(): string {
  return fs.readFileSync(path.join(process.cwd(), 'src', 'lib', 'sandbox', 'build-script.mjs'), 'utf8')
}

/**
 * 物化：清空目录后完整写入文件树，并补齐平台侧的脚手架
 * （package.json / tsconfig.json / 构建脚本 / node_modules 软链）。
 * 生成代码可以读 node_modules，但依赖白名单由构建脚本把关。
 */
export function materialize(name: string, files: Record<string, string>, appName: string): string {
  assertSafeName(name)
  const dir = path.join(workspacesRoot(), name)
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(path.join(dir, 'src'), { recursive: true })

  for (const [filePath, content] of Object.entries(files)) {
    const safe = filePath.replace(/^\/+/, '')
    if (safe.split('/').some((segment) => segment === '..' || segment === '')) continue
    const full = path.join(dir, safe)
    if (!full.startsWith(dir + path.sep)) continue
    fs.mkdirSync(path.dirname(full), { recursive: true })
    fs.writeFileSync(full, content)
  }

  fs.writeFileSync(path.join(dir, 'package.json'), packageJson(appName))
  fs.writeFileSync(path.join(dir, 'tsconfig.json'), TSCONFIG)
  fs.mkdirSync(path.join(dir, '.platform'), { recursive: true })
  fs.writeFileSync(path.join(dir, '.platform', 'build.mjs'), buildScriptSource())
  fs.writeFileSync(path.join(dir, '.platform', 'types.d.ts'), AMBIENT_TYPES + (Object.hasOwn(files, APP_DATA_MANIFEST) ? APP_DATA_TYPES : ''))

  for (const dirName of ['.home', '.tmp', '.npm-cache']) {
    fs.mkdirSync(path.join(dir, dirName), { recursive: true })
  }

  const link = path.join(dir, 'node_modules')
  try {
    fs.rmSync(link, { force: true })
    fs.symlinkSync(path.join(process.cwd(), 'node_modules'), link, 'dir')
  } catch {
    // 软链失败时退化为无 node_modules（构建会如实报错，不会静默通过）
  }

  return dir
}

export function readDist(dir: string): string | null {
  const htmlPath = path.join(dir, 'dist', 'index.html')
  try {
    return fs.readFileSync(htmlPath, 'utf8')
  } catch {
    return null
  }
}

export function removeWorkspace(name: string) {
  assertSafeName(name)
  fs.rmSync(path.join(workspacesRoot(), name), { recursive: true, force: true })
}


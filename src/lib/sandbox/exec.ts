import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

/**
 * 沙箱执行层。
 *
 * 三层后端，按可用性自动降级，并在界面上如实显示当前生效的是哪一层：
 *   seatbelt（macOS sandbox-exec）：内核级，禁网、只允许写工作区
 *   bwrap（Linux bubblewrap）：内核级，unshare 网络+挂载命名空间
 *   jail（兜底）：目录 + 环境变量 + 超时 + 进程组清理，但没有内核级隔离
 *
 * 命令不经过 shell（直接 execFile 语义），因此管道/重定向/命令替换不可用，
 * 也就不存在 shell 注入面。是否允许某条命令由二进制白名单决定。
 */

export type SandboxKind = 'seatbelt' | 'bwrap' | 'jail'

export type SandboxInfo = {
  kind: SandboxKind
  label: string
  /** 是否具备内核级文件系统与网络隔离 */
  kernelIsolated: boolean
  notes: string
}

const ALLOWED_BINARIES = new Set([
  'node',
  'npm',
  'pnpm',
  'npx',
  'tsc',
  'eslint',
  'ls',
  'cat',
  'head',
  'tail',
  'wc',
  'grep',
  'find',
  'du',
  'df',
  'pwd',
  'echo',
  'tree',
  'mkdir',
  'cp',
  'mv',
  'rm',
  'sed',
])

const SHELL_META = /[|;&<>`$(){}[\]\\\n\r]/

export type RunResult = {
  ok: boolean
  command: string
  exitCode: number | null
  stdout: string
  stderr: string
  durationMs: number
  timedOut: boolean
  sandbox: SandboxKind
  rejected: boolean
}

const sandboxRuntime = globalThis as typeof globalThis & { __atomsSandboxProbe?: Promise<SandboxInfo> }

function nodeDir(): string {
  return path.dirname(process.execPath)
}

function appRoot(): string {
  return process.cwd()
}

function seatbeltProfile(workspace: string): string {
  const readRoots = [
    workspace,
    path.join(appRoot(), 'node_modules'),
    nodeDir(),
    '/usr',
    '/bin',
    '/sbin',
    '/System',
    '/Library',
    '/opt/homebrew',
    '/private/etc',
    '/private/var/db/dyld',
  ]
  const readRules = readRoots.map((p) => `(subpath "${p}")`).join(' ')
  return `(version 1)
(deny default)
(allow process*)
(allow process-exec)
(allow sysctl-read)
(allow mach-lookup)
(allow file-read* ${readRules} (literal "/dev/null") (literal "/dev/urandom") (literal "/dev/random"))
(allow file-write* (subpath "${workspace}"))
(allow file-write-data (literal "/dev/null"))
`
}

function commandArgs(kind: SandboxKind, workspace: string, bin: string, args: string[]): { file: string; argv: string[] } {
  if (kind === 'seatbelt') {
    const profilePath = path.join(workspace, '.platform', 'profile.sb')
    fs.mkdirSync(path.dirname(profilePath), { recursive: true })
    fs.writeFileSync(profilePath, seatbeltProfile(workspace))
    return { file: '/usr/bin/sandbox-exec', argv: ['-f', profilePath, bin, ...args] }
  }
  if (kind === 'bwrap') {
    const argv = [
      '--unshare-all',
      '--die-with-parent',
      '--new-session',
      '--chdir',
      workspace,
      '--ro-bind',
      '/usr',
      '/usr',
      '--ro-bind',
      '/bin',
      '/bin',
      '--ro-bind-try',
      '/lib',
      '/lib',
      '--ro-bind-try',
      '/lib64',
      '/lib64',
      '--ro-bind-try',
      '/etc',
      '/etc',
      '--ro-bind',
      path.join(appRoot(), 'node_modules'),
      path.join(appRoot(), 'node_modules'),
      '--ro-bind',
      nodeDir(),
      nodeDir(),
      '--bind',
      workspace,
      workspace,
      '--proc',
      '/proc',
      '--dev',
      '/dev',
      '--tmpfs',
      '/tmp',
      '--',
      bin,
      ...args,
    ]
    return { file: 'bwrap', argv }
  }
  return { file: bin, argv: args }
}

function sandboxEnv(workspace: string, extra?: Record<string, string>): Record<string, string> {
  return {
    PATH: [
      path.join(workspace, 'node_modules', '.bin'),
      nodeDir(),
      '/usr/local/bin',
      '/opt/homebrew/bin',
      '/usr/bin',
      '/bin',
      '/usr/sbin',
      '/sbin',
    ].join(':'),
    HOME: path.join(workspace, '.home'),
    TMPDIR: path.join(workspace, '.tmp'),
    LANG: 'en_US.UTF-8',
    LC_ALL: 'en_US.UTF-8',
    CI: '1',
    NO_COLOR: '1',
    NODE_ENV: 'production',
    npm_config_cache: path.join(workspace, '.npm-cache'),
    npm_config_offline: 'true',
    npm_config_audit: 'false',
    npm_config_fund: 'false',
    ...extra,
  }
}

async function quickRun(kind: SandboxKind, workspace: string): Promise<boolean> {
  try {
    const { file, argv } = commandArgs(kind, workspace, path.join(nodeDir(), 'node'), ['-e', 'process.exit(0)'])
    const child: ChildProcess = spawn(/*turbopackIgnore: true*/ file, argv, {
      cwd: workspace,
      env: sandboxEnv(workspace) as NodeJS.ProcessEnv,
      stdio: 'ignore',
    })
    child.unref()
    return await new Promise<boolean>((resolve) => {
      const finish = (passed: boolean) => {
        clearTimeout(timer)
        resolve(passed)
      }
      const timer = setTimeout(() => {
        finish(false)
        child.kill('SIGKILL')
      }, 2500)
      child.once('error', () => finish(false))
      child.once('exit', (code) => finish(code === 0))
    })
  } catch {
    return false
  }
}

/** 共享探测结果，避免并发页面请求重复启动子进程。 */
export function sandboxInfo(): Promise<SandboxInfo> {
  return (sandboxRuntime.__atomsSandboxProbe ??= detectSandbox())
}

async function detectSandbox(): Promise<SandboxInfo> {
  const forced = process.env.SANDBOX_MODE?.trim() || 'auto'
  const fallback: SandboxInfo = {
    kind: 'jail',
    kernelIsolated: false,
    label: forced === 'jail' ? '受限子进程（手动指定）' : '受限子进程（降级）',
    notes: '未启用内核级隔离，仅运行平台预置的类型检查和构建',
  }
  if (forced === 'jail') return fallback

  const probeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'atoms-probe-'))
  try {
    for (const dir of ['.platform', '.home', '.tmp']) {
      fs.mkdirSync(path.join(/* turbopackIgnore: true */ probeDir, dir), { recursive: true })
    }
    if (
      (forced === 'auto' || forced === 'seatbelt') &&
      process.platform === 'darwin' &&
      fs.existsSync('/usr/bin/sandbox-exec') &&
      await quickRun('seatbelt', probeDir)
    ) {
      return {
        kind: 'seatbelt',
        label: 'macOS seatbelt（sandbox-exec）',
        kernelIsolated: true,
        notes: '内核级：禁止网络、只允许写工作区目录',
      }
    }
    if ((forced === 'auto' || forced === 'bwrap') && process.platform === 'linux' && await quickRun('bwrap', probeDir)) {
      return {
        kind: 'bwrap',
        label: 'bubblewrap（unshare 命名空间）',
        kernelIsolated: true,
        notes: '内核级：独立网络与挂载命名空间，工作区 bind 挂载',
      }
    }
    return fallback
  } finally {
    fs.rmSync(probeDir, { recursive: true, force: true })
  }
}

function tokenize(command: string): { ok: true; bin: string; args: string[] } | { ok: false; reason: string } {
  if (!command.trim()) return { ok: false, reason: '命令为空' }
  if (SHELL_META.test(command)) {
    return {
      ok: false,
      reason: '不支持 shell 元字符（管道 / 重定向 / 命令替换 / 子 shell），请拆成多条独立命令',
    }
  }
  const tokens: string[] = []
  let current = ''
  let quote: '"' | "'" | null = null
  for (const ch of command) {
    if (quote) {
      if (ch === quote) quote = null
      else current += ch
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch as '"' | "'"
      continue
    }
    if (ch === ' ' || ch === '\t') {
      if (current) tokens.push(current)
      current = ''
      continue
    }
    current += ch
  }
  if (current) tokens.push(current)
  if (tokens.length === 0) return { ok: false, reason: '命令为空' }
  const [bin, ...args] = tokens
  if (!ALLOWED_BINARIES.has(bin)) {
    return { ok: false, reason: `命令 ${bin} 不在白名单内（允许：${[...ALLOWED_BINARIES].join(' ')}）` }
  }
  return { ok: true, bin, args }
}

export type RunOptions = {
  workspace: string
  command: string
  timeoutMs?: number
  env?: Record<string, string>
}

/** 执行一条命令。命令在沙箱内以工作区为 cwd 运行，环境变量完全由平台构造。 */
export async function runInSandbox(options: RunOptions): Promise<RunResult> {
  const info = await sandboxInfo()
  const parsed = tokenize(options.command)
  const started = Date.now()

  if (!parsed.ok) {
    return {
      ok: false,
      command: options.command,
      exitCode: null,
      stdout: '',
      stderr: parsed.reason,
      durationMs: 0,
      timedOut: false,
      sandbox: info.kind,
      rejected: true,
    }
  }

  // TODO(limits): 交付前加上单条命令的输出上限与总执行时长预算
  const timeoutMs = options.timeoutMs ?? 30_000
  const { file, argv } = commandArgs(info.kind, options.workspace, parsed.bin, parsed.args)
  const env = sandboxEnv(options.workspace, options.env)

  return new Promise<RunResult>((resolve) => {
    const child: ChildProcess = spawn(/*turbopackIgnore: true*/ file, argv, {
      cwd: options.workspace,
      env: env as NodeJS.ProcessEnv,
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })

    let stdout = ''
    let stderr = ''
    let timedOut = false

    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8')
    })
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8')
    })

    const timer = setTimeout(() => {
      timedOut = true
      try {
        process.kill(-child.pid!, 'SIGKILL')
      } catch {
        child.kill('SIGKILL')
      }
      child.stdout?.destroy()
      child.stderr?.destroy()
      child.unref()
      resolve({
        ok: false,
        command: options.command,
        exitCode: null,
        stdout,
        stderr: `${stderr}\n命令超时（${timeoutMs}ms），已发出终止信号`,
        durationMs: Date.now() - started,
        timedOut,
        sandbox: info.kind,
        rejected: false,
      })
    }, timeoutMs)

    child.on('error', (err) => {
      clearTimeout(timer)
      resolve({
        ok: false,
        command: options.command,
        exitCode: null,
        stdout,
        stderr: `${stderr}${err.message}`,
        durationMs: Date.now() - started,
        timedOut,
        sandbox: info.kind,
        rejected: false,
      })
    })

    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({
        ok: code === 0 && !timedOut,
        command: options.command,
        exitCode: code,
        stdout,
        stderr,
        durationMs: Date.now() - started,
        timedOut,
        sandbox: info.kind,
        rejected: false,
      })
    })
  })
}

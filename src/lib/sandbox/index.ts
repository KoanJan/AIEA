import fs from 'node:fs'
import path from 'node:path'
import { APP_DATA_MANIFEST, readAppDataManifest, type AppDataManifest } from '../app-data/manifest'
import { validateAppData } from '../app-data/worker'
import { materialize, readDist, removeWorkspace } from './workspace'
import { runInSandbox, sandboxInfo, type RunResult, type SandboxInfo } from './exec'
import { SandboxBackend } from '../event-types'

export const sandboxBackend = {
  seatbelt: SandboxBackend.Seatbelt, bwrap: SandboxBackend.Bubblewrap, jail: SandboxBackend.Restricted,
} as const

const ERROR_MARK = '##ATOMS_ERRORS##'
const OK_MARK = '##ATOMS_OK##'

export type BuildError = { file: string | null; line: number | null; message: string }

export type BuildOutcome =
  | { ok: true; html: string; bytes: number; log: string; sandbox: SandboxInfo }
  | { ok: false; errors: BuildError[]; failureSummary: string; log: string; sandbox: SandboxInfo }

/** 在已物化的工作区里执行平台构建脚本（模型无法修改这个脚本） */
export async function buildInWorkspace(dir: string, appName: string, dataCheck?: {
  baseline?: AppDataManifest
  probe: (manifest: AppDataManifest) => Promise<void>
}): Promise<BuildOutcome> {
  const info = await sandboxInfo()
  const result = await runInSandbox({
    workspace: dir,
    command: 'node .platform/build.mjs',
    timeoutMs: 60_000,
    env: { APP_TITLE: appName },
  })

  const log = [result.stdout, result.stderr].filter(Boolean).join('\n').trim()

  if (result.ok) {
    const dataFile = path.join(dir, APP_DATA_MANIFEST)
    try {
      let content: string | undefined
      if (fs.existsSync(dataFile)) {
        if (fs.statSync(dataFile).size > 96 * 1024) throw new Error('数据契约超过大小限制')
        content = fs.readFileSync(dataFile, 'utf8')
      }
      const manifest = readAppDataManifest(content)
      const previous = dataCheck?.baseline
      if (previous && !manifest) throw new Error('基准版本已使用 SQLite，请保留应用数据契约')
      if (previous && manifest && previous.migrations.some((step, index) =>
        JSON.stringify(step) !== JSON.stringify(manifest.migrations[index]))) {
        throw new Error('已交付的迁移批次需要保留原文，请在末尾追加新的迁移')
      }
      if (manifest) {
        await validateAppData(manifest, previous)
        await dataCheck?.probe(manifest)
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : '数据契约无效'
      return {
        ok: false,
        errors: [{ file: APP_DATA_MANIFEST, line: null, message }],
        failureSummary: '应用数据契约校验失败。',
        log: [log, message].filter(Boolean).join('\n'),
        sandbox: info,
      }
    }
    const html = readDist(dir)
    if (!html) {
      return {
        ok: false,
        errors: [{ file: null, line: null, message: '构建命令返回成功，但没有产出 dist/index.html' }],
        failureSummary: '构建未生成可预览的 HTML。',
        log,
        sandbox: info,
      }
    }
    let bytes = Buffer.byteLength(html, 'utf8')
    const okLine = result.stdout.split('\n').find((line) => line.startsWith(OK_MARK))
    if (okLine) {
      try {
        const parsed = JSON.parse(okLine.slice(OK_MARK.length)) as { bytes?: number }
        if (typeof parsed.bytes === 'number') bytes = parsed.bytes
      } catch {
        // 元信息解析失败不影响产物
      }
    }
    return { ok: true, html, bytes, log, sandbox: info }
  }

  const errorLine = result.stderr.split('\n').find((line) => line.startsWith(ERROR_MARK))
  let errors: BuildError[] = []
  if (errorLine) {
    try {
      const parsed: unknown = JSON.parse(errorLine.slice(ERROR_MARK.length))
      if (Array.isArray(parsed)) {
        errors = parsed.filter((item): item is BuildError => item !== null && typeof item === 'object'
          && (item.file === null || typeof item.file === 'string')
          && (item.line === null || Number.isInteger(item.line))
          && typeof item.message === 'string')
      }
    } catch {
      errors = []
    }
  }
  if (errors.length === 0) {
    errors = [
      {
        file: null,
        line: null,
        message: result.timedOut
          ? '构建超时被终止'
          : `构建命令失败（exit ${result.exitCode}）：${result.stderr.split('\n').slice(-3).join(' ').slice(0, 400)}`,
      },
    ]
  }
  const failureSummary = result.timedOut ? '构建超时。'
    : result.exitCode === null ? '构建进程未正常结束。' : `构建进程退出码为 ${result.exitCode}。`
  return { ok: false, errors, failureSummary, log, sandbox: info }
}

/** 一次性构建：物化 → 构建 → 读产物 → 清理 */
export async function buildFiles(projectId: string, files: Record<string, string>, appName: string): Promise<BuildOutcome> {
  const name = `build-${projectId}-${crypto.randomUUID()}`
  const dir = materialize(name, files, appName)
  try {
    return await buildInWorkspace(dir, appName)
  } finally {
    removeWorkspace(name)
  }
}

/** 在任务工作区执行工程师自查命令。 */
export async function execInWorkspace(dir: string, command: string): Promise<RunResult> {
  if (!(await sandboxInfo()).kernelIsolated && !['npm run typecheck', 'npm run build'].includes(command)) {
    return {
      ok: false, command, exitCode: null, stdout: '', stderr: '当前环境只允许执行平台的类型检查和构建',
      durationMs: 0, timedOut: false, sandbox: 'jail', rejected: true,
    }
  }
  return runInSandbox({ workspace: dir, command, timeoutMs: 30_000 })
}

export { materialize, readDist, removeWorkspace, sandboxInfo, runInSandbox }
export type { RunResult, SandboxInfo }

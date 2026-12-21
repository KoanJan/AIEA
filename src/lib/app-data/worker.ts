import { spawn } from 'node:child_process'
import path from 'node:path'
import type { AppDataManifest } from './manifest'

type Job = {
  filename: string
  metadata: string
  manifest: AppDataManifest
  apply: boolean
  probe?: boolean
  previous?: AppDataManifest
  operation?: AppDataManifest['operations'][string]
  args?: (string | number | null)[]
}

export class AppDataWorkerError extends Error {}

const runtime = globalThis as typeof globalThis & { __aieaDataWorkers?: number }

export async function runDataWorker(job: Job): Promise<unknown> {
  const active = runtime.__aieaDataWorkers ?? 0
  if (active >= 8) throw new AppDataWorkerError('应用数据服务繁忙，请稍后重试')
  runtime.__aieaDataWorkers = active + 1
  try {
    return await spawnDataWorker(job)
  } finally {
    runtime.__aieaDataWorkers = (runtime.__aieaDataWorkers ?? 1) - 1
  }
}

function spawnDataWorker(job: Job): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const script = path.join(process.cwd(), 'src/lib/app-data/sqlite-worker.mjs')
    const child = spawn(process.execPath, ['--max-old-space-size=64', script], {
      env: { NODE_ENV: 'production' },
      stdio: ['pipe', 'pipe', 'ignore'],
    })
    const timeout = setTimeout(() => child.kill('SIGKILL'), 3000)
    const chunks: Buffer[] = []
    let bytes = 0
    child.stdout.on('data', (chunk: Buffer) => {
      bytes += chunk.length
      if (bytes > 256 * 1024) child.kill('SIGKILL')
      else chunks.push(chunk)
    })
    child.stdin.on('error', () => {})
    child.on('error', (error) => { clearTimeout(timeout); reject(error) })
    child.on('close', (code) => {
      clearTimeout(timeout)
      if (code !== 0) {
        reject(new AppDataWorkerError('数据操作超时或超过资源限制'))
        return
      }
      try {
        const response = JSON.parse(Buffer.concat(chunks).toString()) as { ok: boolean; result: unknown; error?: string }
        if (!response.ok) throw new AppDataWorkerError(response.error || '数据操作失败')
        resolve(response.result)
      } catch (error) {
        reject(error)
      }
    })
    child.stdin.end(JSON.stringify(job))
  })
}

export async function validateAppData(manifest: AppDataManifest, baseline?: AppDataManifest) {
  await runDataWorker({ filename: ':memory:', metadata: ':memory:', manifest, apply: true, previous: baseline })
}

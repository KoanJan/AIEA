import fs from 'node:fs'
import path from 'node:path'
import { getDataDir, tx } from '../db/client'
import { getProject, getVersion, getVersionFiles } from '../db/repo'
import { buildFiles, sandboxInfo, type BuildOutcome } from '../sandbox'
import { withProjectWork } from '../projects/work'

/**
 * 版本产物缓存：构建发生在沙箱里（真实子进程），产物落盘后按 versionId 命中。
 * TODO(limits): 交付前给磁盘缓存加容量上限与 LRU 淘汰
 */
const runtime = globalThis as typeof globalThis & {
  __atomsBuildCache?: { memory: Map<string, string>; inflight: Map<string, Promise<BuildOutcome | null>> }
}
const { memory, inflight } = (runtime.__atomsBuildCache ??= { memory: new Map(), inflight: new Map() })

function cachePath(versionId: string): string {
  if (!/^[a-zA-Z0-9_-]+$/.test(versionId)) throw new Error('非法的版本标识')
  return path.join(getDataDir(), 'builds', `${versionId}.html`)
}

function readCachedHtml(versionId: string): string | null {
  const hit = memory.get(versionId)
  if (hit) return hit
  try {
    const html = fs.readFileSync(cachePath(versionId), 'utf8')
    memory.set(versionId, html)
    return html
  } catch {
    return null
  }
}

function writeCachedHtml(versionId: string, html: string) {
  memory.set(versionId, html)
  const file = cachePath(versionId)
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, html)
  } catch (error) {
    console.warn('构建缓存写入失败，可从版本快照重建', error)
  }
}

export function rememberBuiltVersion(projectId: string, versionId: string, html: string) {
  tx(() => {
    if (getVersion(projectId, versionId)) writeCachedHtml(versionId, html)
  })
}

export function removeBuiltVersions(versionIds: string[]) {
  for (const id of versionIds) {
    fs.rmSync(cachePath(id), { force: true })
    memory.delete(id)
  }
}

export async function getBuiltVersion(projectId: string, versionId: string): Promise<BuildOutcome | null> {
  const version = getVersion(projectId, versionId)
  if (!version) return null

  const cached = readCachedHtml(versionId)
  if (cached) {
    const sandbox = await sandboxInfo()
    if (!getVersion(projectId, versionId)) return null
    return {
      ok: true,
      html: cached,
      bytes: Buffer.byteLength(cached, 'utf8'),
      log: '（命中产物缓存，未重新构建）',
      sandbox,
    }
  }

  const running = inflight.get(versionId)
  if (running) return running

  const project = getProject(projectId)
  const promise = withProjectWork(projectId, async () => {
    const outcome = await buildFiles(projectId, getVersionFiles(projectId, versionId), project?.name ?? '应用')
    if (!getVersion(projectId, versionId)) return null
    if (outcome.ok) rememberBuiltVersion(projectId, versionId, outcome.html)
    return outcome
  }).finally(() => inflight.delete(versionId))

  inflight.set(versionId, promise)
  return promise
}

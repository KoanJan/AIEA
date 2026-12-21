import fs from 'node:fs'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { getDataDir, getDb, now, tx, uuid } from '../db/client'
import { getProject, getVersionFile } from '../db/repo'
import { withProjectWork } from '../projects/work'
import { APP_DATA_MANIFEST, readAppDataManifest, type AppDataManifest } from './manifest'
import { AppDataWorkerError, runDataWorker } from './worker'

export enum AppDataEnvironment {
  Preview = 1,
  Published = 2,
}

export function getAppDataManifest(projectId: string, versionId: string) {
  return readAppDataManifest(getVersionFile(projectId, versionId, APP_DATA_MANIFEST))
}

export function appDataGeneration(projectId: string): string {
  const row = getDb().prepare('select generation from app_data_generations where project_id = ?')
    .get(projectId) as { generation: string } | undefined
  return row?.generation ?? 'initial'
}

function projectDirectory(projectId: string) {
  if (!/^[a-zA-Z0-9_-]+$/.test(projectId)) throw new Error('无效的应用 ID')
  return path.join(getDataDir(), 'app-data', projectId)
}

function dataFiles(projectId: string, environment: AppDataEnvironment, generation: string) {
  const dir = path.join(projectDirectory(projectId), generation)
  const basename = environment === AppDataEnvironment.Published ? 'data' : 'preview'
  return { dir, filename: path.join(dir, basename + '.db'), metadata: path.join(dir, basename + '-meta.db') }
}

const runtime = globalThis as typeof globalThis & {
  __aieaAppDataQueue?: { pending: Map<string, Promise<void>>; depth: Map<string, number> }
}
const { pending, depth: queueDepth } = (runtime.__aieaAppDataQueue ??= { pending: new Map(), depth: new Map() })

export class AppDataBusyError extends Error {}

export function hasAppDataLease(projectId: string): boolean {
  return Boolean(getDb().prepare('select 1 from app_data_leases where project_id = ? and expires_at > ?')
    .get(projectId, now()))
}

async function withDataLease<T>(projectId: string, work: () => Promise<T>): Promise<T> {
  const owner = uuid()
  const acquire = getDb().prepare(`insert into app_data_leases (project_id, owner, expires_at)
    select ?, ?, ? from projects where id = ?
    on conflict(project_id) do update set owner = excluded.owner, expires_at = excluded.expires_at
      where app_data_leases.expires_at <= ?`)
  const deadline = now() + 4500
  while (now() < deadline) {
    const timestamp = now()
    if (acquire.run(projectId, owner, timestamp + 18_000, projectId, timestamp).changes === 1) {
      try {
        return await work()
      } finally {
        getDb().prepare('delete from app_data_leases where project_id = ? and owner = ?').run(projectId, owner)
      }
    }
    if (!getProject(projectId)) return work()
    await delay(60)
  }
  throw new AppDataBusyError('应用数据正在处理，请稍后重试')
}

export async function withAppData<T>(projectId: string, work: () => Promise<T>): Promise<T> {
  const depth = queueDepth.get(projectId) ?? 0
  if (depth >= 12) throw new AppDataBusyError('应用数据请求较多，请稍后重试')
  queueDepth.set(projectId, depth + 1)
  const previous = pending.get(projectId) ?? Promise.resolve()
  const result = withProjectWork(projectId, async () => {
    await previous
    return withDataLease(projectId, work)
  })
  const tail = result.then(() => {}, () => {})
  pending.set(projectId, tail)
  try {
    return await result
  } finally {
    const remaining = (queueDepth.get(projectId) ?? 1) - 1
    if (remaining) queueDepth.set(projectId, remaining)
    else queueDepth.delete(projectId)
    if (pending.get(projectId) === tail) pending.delete(projectId)
  }
}

export async function prepareAppData(
  projectId: string, environment: AppDataEnvironment, manifest: AppDataManifest,
  options: { previous?: AppDataManifest; existingOnly?: boolean } = {},
) {
  const files = dataFiles(projectId, environment, appDataGeneration(projectId))
  const exists = fs.existsSync(/* turbopackIgnore: true */ files.filename)
  if (options.existingOnly && !exists) return
  fs.mkdirSync(/* turbopackIgnore: true */ files.dir, { recursive: true })
  await runDataWorker({ ...files, manifest, apply: true, probe: options.existingOnly, previous: exists ? options.previous : undefined })
}

export async function executeAppData(input: {
  projectId: string; environment: AppDataEnvironment; generation: string; manifest: AppDataManifest
  operation: AppDataManifest['operations'][string]; args: (string | number | null)[]; apply: boolean
}) {
  const files = dataFiles(input.projectId, input.environment, input.generation)
  if (!input.apply && !fs.existsSync(/* turbopackIgnore: true */ files.filename)) throw new AppDataWorkerError('请先打开当前版本以初始化预览数据')
  fs.mkdirSync(/* turbopackIgnore: true */ files.dir, { recursive: true })
  return runDataWorker({ ...files, manifest: input.manifest, operation: input.operation, args: input.args, apply: input.apply })
}

export function resetAppData(projectId: string) {
  withAppDataDirectoryRemoval(projectId, () => {
    getDb().prepare(`insert into app_data_generations (project_id, generation) values (?, ?)
      on conflict(project_id) do update set generation = excluded.generation`).run(projectId, uuid())
    return true
  })
}

/** Swap the app directory out under the platform write lock, then destroy it after commit. */
export function withAppDataDirectoryRemoval<T>(projectId: string, update: () => T, shouldRemove = (_result: T) => true): T {
  const directory = projectDirectory(projectId)
  const detached = path.join(path.dirname(directory), '.deleted-' + uuid())
  let moved = false
  let result: T
  try {
    result = tx(() => {
      const value = update()
      if (shouldRemove(value) && fs.existsSync(/* turbopackIgnore: true */ directory)) {
        fs.renameSync(directory, detached)
        moved = true
      }
      return value
    })
  } catch (error) {
    if (moved) fs.renameSync(detached, directory)
    throw error
  }
  if (moved) fs.rmSync(detached, { recursive: true, force: true })
  return result
}

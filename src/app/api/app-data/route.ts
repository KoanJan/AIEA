import { guard, notFound } from '@/lib/api'
import { appDataCallSchema, MAX_DATA_REQUEST_BYTES } from '@/lib/app-data/manifest'
import { AppDataBusyError, AppDataEnvironment, appDataGeneration, executeAppData, getAppDataManifest, withAppData } from '@/lib/app-data/store'
import { AppDataWorkerError } from '@/lib/app-data/worker'
import { readAppDataTicket } from '@/lib/app-data/ticket'
import { getProject } from '@/lib/db/repo'

export const runtime = 'nodejs'

async function readCall(req: Request) {
  if (!req.headers.get('content-type')?.toLowerCase().startsWith('application/json') || !req.body) return null
  const reader = req.body.getReader()
  const chunks: Uint8Array[] = []
  let bytes = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    bytes += value.length
    if (bytes > MAX_DATA_REQUEST_BYTES) {
      await reader.cancel()
      return null
    }
    chunks.push(value)
  }
  const parsed = appDataCallSchema.safeParse(JSON.parse(Buffer.concat(chunks).toString('utf8')))
  return parsed.success ? parsed.data : null
}

function error(message: string, status: number) {
  return Response.json({ error: { message } }, { status })
}

export async function POST(req: Request) {
  const call = await readCall(req).catch(() => null)
  if (!call) return error('数据请求无效', 400)
  const scope = readAppDataTicket(call.ticket)
  if (!scope) return error('数据会话已失效，请刷新应用', 401)
  if (scope.environment === AppDataEnvironment.Preview) {
    const denied = await guard()
    if (denied) return denied
  }

  try {
    return await withAppData(scope.projectId, async () => {
      const project = getProject(scope.projectId)
      if (!project) return notFound('应用不存在')
      const isPublished = scope.environment === AppDataEnvironment.Published
      if (isPublished && project.published_version_id !== scope.versionId) {
        return error('该发布版本已变更，请刷新应用', 409)
      }
      if (scope.generation !== appDataGeneration(scope.projectId)) {
        return error('应用数据已清空，请刷新应用', 409)
      }

      const manifest = getAppDataManifest(scope.projectId, scope.versionId)
      if (!manifest || !Object.hasOwn(manifest.operations, call.operation)) return notFound('数据操作不存在')
      const operation = manifest.operations[call.operation]
      const canWrite = isPublished || project.current_version_id === scope.versionId
      if (!canWrite && operation.mode === 2) return error('历史版本预览只读，请切换到当前版本', 409)

      const result = await executeAppData({ ...scope, manifest, operation, args: call.args, apply: canWrite })
      return Response.json({ result })
    })
  } catch (cause) {
    if (cause instanceof AppDataWorkerError || cause instanceof AppDataBusyError) {
      return error(cause.message, 409)
    }
    console.error('应用数据操作失败', cause)
    return error('数据操作失败，请刷新后重试', 500)
  }
}

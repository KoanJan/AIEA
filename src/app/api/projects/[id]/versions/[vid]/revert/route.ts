import { AppDataEnvironment, getAppDataManifest, prepareAppData, withAppData } from '@/lib/app-data/store'
import { guard, notFound } from '@/lib/api'
import { getBuiltVersion } from '@/lib/builder/cache'
import { tx } from '@/lib/db/client'
import { getProject, getVersion, listActiveTasks, setCurrentVersion } from '@/lib/db/repo'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(_req: Request, ctx: { params: Promise<{ id: string; vid: string }> }) {
  const denied = await guard()
  if (denied) return denied

  const { id, vid } = await ctx.params
  const project = getProject(id)
  if (!project) return notFound('项目不存在')

  const target = getVersion(id, vid)
  if (!target) return notFound('版本不存在')
  const result = { versionId: target.id, seq: target.seq }
  if (project.current_version_id === target.id) return Response.json(result)

  if (listActiveTasks(id).length > 0) {
    return Response.json({ error: { message: '项目有待处理的任务，请完成后再切换版本' } }, { status: 409 })
  }

  const built = await getBuiltVersion(id, target.id)
  if (!built) return notFound('版本不存在')
  if (!built.ok) {
    return Response.json({ error: { message: '所选版本构建失败，无法切换' } }, { status: 409 })
  }

  try {
    return await withAppData(id, async () => {
      const manifest = getAppDataManifest(id, target.id)
      if (manifest) {
        await prepareAppData(id, AppDataEnvironment.Preview, manifest, { existingOnly: true })
      }
      return tx(() => {
        const latest = getProject(id)
        if (!latest) return notFound('项目不存在')
        if (latest.current_version_id === target.id) return Response.json(result)
        if (listActiveTasks(id).length > 0 || latest.current_version_id !== project.current_version_id) {
          return Response.json({ error: { message: '项目有待处理的任务或当前版本已变化，请刷新后再切换' } }, { status: 409 })
        }
        setCurrentVersion(latest.id, target.id)
        return Response.json(result)
      })
    })
  } catch (cause) {
    const reason = cause instanceof Error ? cause.message : '数据结构检查失败'
    return Response.json({ error: { message: `所选版本无法使用当前预览数据库：${reason}` } }, { status: 409 })
  }
}

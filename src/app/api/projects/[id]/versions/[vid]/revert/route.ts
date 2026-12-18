import { guard, notFound } from '@/lib/api'
import { rememberBuiltVersion } from '@/lib/builder/cache'
import { tx } from '@/lib/db/client'
import { createVersion, getProject, getVersion, getVersionFiles, listActiveTasks, setCurrentVersion } from '@/lib/db/repo'
import { buildFiles } from '@/lib/sandbox'
import { withProjectWork } from '@/lib/projects/work'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * 回滚 = 以旧版本的文件为准创建一个新版本。
 * 不移动 current_version 指针，历史永远只增不改，回滚本身也可被回滚。
 */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string; vid: string }> }) {
  const denied = await guard()
  if (denied) return denied

  const { id, vid } = await ctx.params
  const project = getProject(id)
  if (!project) return notFound('项目不存在')

  const source = getVersion(project.id, vid)
  if (!source) return notFound('版本不存在')

  if (listActiveTasks(id).length > 0) {
    return Response.json({ error: { message: '项目有待处理的任务，请完成后再回滚' } }, { status: 409 })
  }
  const files = getVersionFiles(id, source.id)
  const built = await withProjectWork(id, () => buildFiles(id, files, project.name))
  if (!built.ok) return Response.json({ error: { message: '所选版本构建失败，无法回滚' } }, { status: 409 })

  const result = tx(() => {
    const latest = getProject(id)
    if (!latest) return notFound('项目不存在')
    if (listActiveTasks(id).length > 0 || latest.current_version_id !== project.current_version_id) {
      return Response.json({ error: { message: '项目有待处理的任务或当前版本已变化，请刷新后再回滚' } }, { status: 409 })
    }
    const version = createVersion({
      projectId: latest.id,
      files,
      label: `回滚自 v${source.seq}`,
      note: `以 v${source.seq}「${source.label}」的文件快照为基础创建的新版本`,
      parentVersionId: latest.current_version_id,
      sourceVersionId: source.id,
    })
    setCurrentVersion(latest.id, version.id)
    return version
  })
  if (result instanceof Response) return result
  rememberBuiltVersion(id, result.id, built.html)
  return Response.json({ versionId: result.id, seq: result.seq }, { status: 201 })
}

import { guard, notFound } from '@/lib/api'
import { getCurrentFiles, getProject, listTasks, listVersions } from '@/lib/db/repo'
import { listWorkspaceEvents } from '@/lib/db/events'
import { getProvider } from '@/lib/llm'
import { deleteProject } from '@/lib/projects/delete'
import { publishedAppUrl } from '@/lib/projects/publish-url'
import { sandboxInfo } from '@/lib/sandbox'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const denied = await guard()
  if (denied) return denied

  const { id } = await ctx.params
  const project = getProject(id)
  if (!project) return notFound('项目不存在')

  const versions = listVersions(project.id)
  const files = getCurrentFiles(project)
  const tasks = listTasks(project.id)
  const provider = getProvider()

  return Response.json({
    project,
    publishedUrl: project.published_version_id && project.slug ? publishedAppUrl(req, project.slug) : null,
    versions,
    files: Object.entries(files).map(([path, content]) => ({ path, content })),
    tasks,
    events: listWorkspaceEvents(project.id),
    provider: { kind: provider.kind, name: provider.name },
    sandbox: await sandboxInfo(),
  })
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const denied = await guard()
  if (denied) return denied

  const { id } = await ctx.params
  try {
    const result = deleteProject(id)
    if (result === 'missing') return notFound('项目不存在')
    if (result === 'busy') {
      return Response.json(
        { error: { code: 'project_busy', message: '应用还有任务或构建在运行，请稍后再删除' } },
        { status: 409 },
      )
    }
    return new Response(null, { status: 204 })
  } catch (error) {
    console.error('删除应用失败', error)
    return Response.json({ error: { code: 'deletion_failed', message: '应用清理失败，请重试' } }, { status: 500 })
  }
}

import { guard, notFound } from '@/lib/api'
import { getBuiltVersion } from '@/lib/builder/cache'
import { getProject, setPublished } from '@/lib/db/repo'
import { publishedAppUrl } from '@/lib/projects/publish-url'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const denied = await guard()
  if (denied) return denied

  const { id } = await ctx.params
  const project = getProject(id)
  if (!project) return notFound('项目不存在')
  if (!project.current_version_id) {
    return Response.json(
      { error: { code: 'no_version', message: '还没有可发布的版本，先生成一次' } },
      { status: 409 },
    )
  }
  if (!project.slug) return notFound('项目缺少发布路径')
  const url = publishedAppUrl(req, project.slug)
  if (!url) {
    return Response.json({
      error: { code: 'invalid_publish_host', message: '无法生成发布链接，请检查 PUBLISH_HOST 配置' },
    }, { status: 500 })
  }

  const built = await getBuiltVersion(project.id, project.current_version_id)
  if (!built?.ok) return Response.json({ error: { message: '当前版本构建失败，无法发布' } }, { status: 409 })
  if (getProject(id)?.current_version_id !== project.current_version_id) {
    return Response.json({ error: { message: '当前版本已变化，请刷新后再发布' } }, { status: 409 })
  }
  setPublished(project.id, project.current_version_id)
  return Response.json({ url })
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const denied = await guard()
  if (denied) return denied

  const { id } = await ctx.params
  const project = getProject(id)
  if (!project) return notFound('项目不存在')

  setPublished(project.id, null)
  return new Response(null, { status: 204 })
}

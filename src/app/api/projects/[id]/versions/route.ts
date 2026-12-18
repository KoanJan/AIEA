import { guard, notFound } from '@/lib/api'
import { getProject, listVersions } from '@/lib/db/repo'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const denied = await guard()
  if (denied) return denied

  const { id } = await ctx.params
  const project = getProject(id)
  if (!project) return notFound('项目不存在')

  return Response.json({
    currentVersionId: project.current_version_id,
    publishedVersionId: project.published_version_id,
    versions: listVersions(project.id),
  })
}

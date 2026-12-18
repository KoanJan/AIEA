import { badRequest, guard, notFound } from '@/lib/api'
import { enqueueMessage, getProject } from '@/lib/db/repo'
import { startTask } from '@/lib/orchestrator/runner'
import { isAgentRole, parseMention } from '@/lib/agents/team'
import { after } from 'next/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const denied = await guard()
  if (denied) return denied

  const { id } = await ctx.params
  const project = getProject(id)
  if (!project) return notFound('项目不存在')

  const body = ((await req.json().catch(() => null)) ?? {}) as { content?: unknown; addressee?: unknown }
  const content = typeof body.content === 'string' ? body.content.trim() : ''
  if (!content) return badRequest('需求不能为空')
  if (content.length > 6000) return badRequest('单条需求最多 6000 字')

  const addressee = parseMention(content) ?? (isAgentRole(body.addressee) ? body.addressee : null)

  const accepted = enqueueMessage(project, content, addressee)
  after(() => startTask(accepted.taskId))
  return Response.json(accepted, { status: 201 })
}

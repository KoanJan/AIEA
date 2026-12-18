import { badRequest, guard, notFound } from '@/lib/api'
import { listTaskMemberCommands } from '@/lib/db/events'
import { getTask } from '@/lib/db/repo'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const denied = await guard()
  if (denied) return denied

  const { id } = await ctx.params
  const taskId = new URL(req.url).searchParams.get('taskId')
  if (!taskId) return badRequest('请选择任务')

  const task = getTask(taskId)
  if (!task || task.project_id !== id) return notFound('任务不存在')

  return Response.json({ commands: listTaskMemberCommands(id, task.id) }, {
    headers: { 'Cache-Control': 'private, no-store' },
  })
}

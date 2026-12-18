import { guard, notFound } from '@/lib/api'
import { getTask, setTaskState } from '@/lib/db/repo'
import { appendEvent } from '@/lib/db/events'
import { Actor, EventType, TaskState, TERMINAL_STATES } from '@/lib/event-types'
import { tx } from '@/lib/db/client'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * 中断：只把状态置为 stopped 并写事件，运行中的循环在下一个步骤边界自己退出。
 * 不在模型调用中间强杀，否则会留下半个工具调用。
 */
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const denied = await guard()
  if (denied) return denied

  const { id } = await ctx.params
  const task = getTask(id)
  if (!task) return notFound('任务不存在')

  if (TERMINAL_STATES.includes(task.state)) {
    return new Response(null, { status: 204 })
  }

  tx(() => {
    if (!setTaskState(id, TaskState.Stopped)) return
    appendEvent({
      projectId: task.project_id,
      taskId: id,
      actor: Actor.Platform,
      type: EventType.TaskStopped,
      title: '任务已中断',
    })
  })
  return new Response(null, { status: 204 })
}

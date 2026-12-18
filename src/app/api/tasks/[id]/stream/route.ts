import { guard, notFound } from '@/lib/api'
import { getTask } from '@/lib/db/repo'
import { listWorkspaceEvents } from '@/lib/db/events'
import { TaskState, TERMINAL_STATES } from '@/lib/event-types'
import { startTask } from '@/lib/orchestrator/runner'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * 事件流用「轮询数据库」而不是进程内事件总线：
 * 进程重启、任务被其他请求推进时都不会丢事件，内存里不需要持有会话态。
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const denied = await guard()
  if (denied) return denied

  const { id } = await ctx.params
  const task = getTask(id)
  if (!task) return notFound('任务不存在')

  const url = new URL(req.url)
  const cursor = Number(req.headers.get('last-event-id') ?? url.searchParams.get('after') ?? '0')
  let lastId = Number.isSafeInteger(cursor) && cursor >= 0 ? cursor : 0
  const encoder = new TextEncoder()

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let timer: ReturnType<typeof setInterval> | null = null
      let closed = false
      let beat = 0
      let lastState: TaskState | undefined

      const close = () => {
        if (closed) return
        closed = true
        if (timer) clearInterval(timer)
        req.signal.removeEventListener('abort', close)
        try {
          controller.close()
        } catch {
          // 已经关闭
        }
      }

      const send = (event: string, data: unknown, id?: number) => {
        if (closed) return
        try {
          const eventId = id === undefined ? '' : `id: ${id}\n`
          controller.enqueue(encoder.encode(`${eventId}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`))
        } catch {
          close()
        }
      }

      const tick = () => {
        if (closed) return
        try {
          const current = getTask(id)
          if (!current) {
            send('error', { message: '任务不存在' })
            close()
            return
          }
          if (current.state === TaskState.Queued) void startTask(id)

          const events = listWorkspaceEvents(current.project_id, { taskId: id, after: lastId, limit: 500 })
          for (const event of events) {
            lastId = event.id
            send('event', event, event.id)
          }

          const after = getTask(id)
          if (after && after.state !== lastState) {
            lastState = after.state
            send('state', { state: after.state })
          }
          if (after && TERMINAL_STATES.includes(after.state) && events.length < 500) {
            send('end', { state: after.state })
            close()
            return
          }

          beat += 1
          if (beat % 20 === 0) controller.enqueue(encoder.encode(': ping\n\n'))
        } catch (err) {
          send('stream-error', { message: err instanceof Error ? err.message : String(err) })
          close()
        }
      }

      timer = setInterval(tick, 500)
      req.signal.addEventListener('abort', close)
      if (req.signal.aborted) close()
      else tick()
    },
  })

  return new Response(stream, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    },
  })
}

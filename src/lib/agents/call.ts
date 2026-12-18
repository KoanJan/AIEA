import { getProvider } from '../llm'
import type { AgentRole } from '../llm/types'
import { extractJson } from './contract'
import { z } from 'zod'
import { historyPage, type ConversationContext } from './conversation'
import { HistoryScope } from '../event-types'

const lookup = z.object({
  historyLookup: z.object({
    scope: z.enum(HistoryScope).optional(),
    before: z.number().int().min(1).max(Number.MAX_SAFE_INTEGER).optional(),
    query: z.string().trim().min(1).max(200).optional(),
  }).refine(({ scope, before, query }) => scope !== undefined || before !== undefined || query !== undefined),
}).strict()

export type AgentCallMeta = {
  model: string
  durationMs: number
  attempts: number
}

/**
 * 统一的「要一份 JSON」调用：解析失败重试 1 次（上限写死，不做"再试一次看看"的循环）。
 * 失败直接把错误抛给编排器，由编排器如实标记任务失败。
 */
export async function callJsonAgent<T>(input: {
  role: AgentRole
  system: string
  payload: Record<string, unknown>
  conversation: ConversationContext
  schema: z.ZodType<T>
  signal?: AbortSignal
}): Promise<{ value: T; meta: AgentCallMeta }> {
  const provider = getProvider()
  const started = Date.now()
  let lastError: Error | null = null
  let attempts = 0
  const recent = historyPage(input.conversation, input.role, 14_000)
  const replies = historyPage(input.conversation, input.role, 3000, { scope: HistoryScope.Conversation }, true).events
  const collaboration = historyPage(input.conversation, input.role, 6000, { scope: HistoryScope.Collaboration }, true)
  const personal = historyPage(input.conversation, input.role, 3000, { scope: HistoryScope.Personal }, true)
  const results: { request: z.infer<typeof lookup>['historyLookup']; page: ReturnType<typeof historyPage> }[] = []

  while (true) {
    const canLookup = results.length < 2
    const system = `${input.system}\n\nconversation 是同一应用的公开对话：currentMessage 是本轮用户原话，replies 是本轮已公开发表的回复，events 是往轮记录。collaboration 是你在本轮接收或发出的交接；personal 是你本轮自己的操作。工具权限和验收证据由相应任务资料给出。${canLookup
      ? '可以先只返回 {"historyLookup":{"scope":1,"query":"关键词"}} 或 {"historyLookup":{"scope":1,"before":事件ID}} 查找更多记录。scope 1 为公开对话，2 为你参与的交接，3 为你自己的操作。'
      : '请根据已提供的对话与任务资料返回本轮要求的 JSON。'}`
    const user = JSON.stringify({
      ...input.payload,
      conversation: { currentMessage: input.conversation.current, replies, ...recent },
      collaboration, personal, lookupResults: results,
      ...(lastError ? { correction: `上一次输出未通过校验（${lastError.message}）。请按契约只返回 JSON。` } : {}),
    })

    attempts++
    const result = await provider.complete({ role: input.role, system, user, signal: input.signal })
    try {
      const parsed = extractJson(result.text)
      const requested = canLookup ? lookup.safeParse(parsed) : null
      if (requested?.success) {
        const request = requested.data.historyLookup
        results.push({ request, page: historyPage(input.conversation, input.role, 10_000, request) })
        continue
      }
      const value = input.schema.parse(parsed)
      return { value, meta: { model: result.model, durationMs: Date.now() - started, attempts } }
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err))
      if (lastError) throw new Error(`模型输出不符合契约：${error.message}`)
      lastError = error
    }
  }
}

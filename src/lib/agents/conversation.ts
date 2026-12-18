import { listAgentEvents, type AgentEventBounds } from '../db/events'
import { HistoryScope, type AgentRole } from '../event-types'
import { actorName } from './team'

export type ConversationContext = AgentEventBounds & { current: string }
export type HistoryQuery = {
  scope?: HistoryScope
  before?: number
  query?: string
}

export function historyPage(
  conversation: ConversationContext,
  member: AgentRole,
  budget: number,
  { scope = HistoryScope.Conversation, before, query }: HistoryQuery = {},
  current = false,
) {
  const rows = listAgentEvents(conversation, member, { scope, before, query, current, limit: 41 })
  const events: {
    id: number; speaker: string; recipient?: string; type: number; content: string; excerpt?: true
  }[] = []

  for (const row of rows) {
    const text = [row.title, row.body, row.data_json].filter(Boolean).join('\n')
    const matchAt = query ? text.toLowerCase().indexOf(query.toLowerCase()) : 0
    const start = Math.max(matchAt - 750, 0)
    const length = Math.min(6000, budget)
    const event = {
      id: row.id,
      speaker: actorName(row.actor),
      ...(row.recipient ? { recipient: actorName(row.recipient) } : {}),
      type: row.type,
      content: text.slice(start, start + length),
      ...(start > 0 || text.length > length ? { excerpt: true as const } : {}),
    }
    const size = JSON.stringify(event).length
    if (events.length > 0 && (size > budget || events.length === 40)) {
      const olderBefore = events[events.length - 1].id
      return { events: events.reverse(), olderBefore }
    }
    events.push(event)
    budget -= size
  }
  return { events: events.reverse(), olderBefore: null }
}

import {
  AGENTS, Actor, BriefPurpose, EventStatus, EventType, HistoryScope, PERSONAL_EVENTS, TaskState, WORKSPACE_EVENTS,
  type AgentRole, type CommandDetails, type MemberCommandEntry, type TimelineEvent,
} from '../event-types'
import { getDb, now } from './client'

type EventInput = {
  projectId: string
  taskId?: string
  actor: Actor
  recipient?: AgentRole
  type: EventType
  title?: string
  body?: string
  data?: unknown
  status?: EventStatus
  durationMs?: number
}

export function appendEvent(event: EventInput): TimelineEvent {
  return getDb().prepare(
    `insert into events (project_id,task_id,actor,recipient,type,title,body,data_json,status,duration_ms,created_at)
     values (?,?,?,?,?,?,?,?,?,?,?) returning *`,
  ).get(event.projectId, event.taskId ?? null, event.actor, event.recipient ?? null, event.type,
    event.title ?? null, event.body ?? null, event.data === undefined ? null : JSON.stringify(event.data),
    event.status ?? EventStatus.Succeeded, event.durationMs ?? null, now()) as TimelineEvent
}

/** Public timeline shared by the project page and the task stream. */
export function listWorkspaceEvents(projectId: string, options: { taskId?: string; after?: number; limit?: number } = {}) {
  const { taskId, after = 0, limit = -1 } = options
  const scope = taskId === undefined ? '' : 'and task_id = ?'
  return getDb().prepare(
    `select * from events where project_id = ? and type in (${WORKSPACE_EVENTS.join(', ')})
     and id > ? ${scope} order by id limit ?`,
  ).all(projectId, after, ...(taskId === undefined ? [] : [taskId]), limit) as TimelineEvent[]
}

export function listTaskMemberCommands(projectId: string, taskId: string): MemberCommandEntry[] {
  return getDb().prepare(
    `select id, actor, title as command, status, duration_ms as durationMs,
       json_extract(data_json, '$.exitCode') as exitCode,
       json_extract(data_json, '$.stdout') as stdout,
       json_extract(data_json, '$.stderr') as stderr,
       json_extract(data_json, '$.sandbox') as sandbox
     from events where project_id = ? and task_id = ? and type = ?
       and actor in (${AGENTS.join(', ')}) and title is not null and json_valid(data_json)
     order by id`,
  ).all(projectId, taskId, EventType.MemberCommand) as MemberCommandEntry[]
}

export function recordCommand(event: {
  projectId: string
  taskId: string
  actor: AgentRole | Actor.Builder
  title: string
  details: CommandDetails
  durationMs: number
  status: EventStatus
}) {
  const type = event.actor === Actor.Builder ? EventType.BuildLog : EventType.MemberCommand
  return appendEvent({ ...event, type, data: event.details })
}

export type AgentEventBounds = { projectId: string; taskId: string; order: number; inputId: number }

export function getTaskInput(projectId: string, taskId: string): { id: number; body: string } | undefined {
  return getDb().prepare(
    'select id, body from events where project_id = ? and task_id = ? and type = ? and actor = ?',
  ).get(projectId, taskId, EventType.Message, Actor.User) as { id: number; body: string } | undefined
}

export function listPriorDesigns(projectId: string, beforeOrder: number, baseVersionId: string | null) {
  return getDb().prepare(
    `select e.id, e.data_json from events e join tasks t on t.project_id = e.project_id and t.id = e.task_id
     where e.project_id = ? and e.type = ? and t.state = ? and t.order_index < ? and t.base_version_id is ?
       and json_extract(e.data_json, '$.purpose') = ?
     order by e.id desc limit 3`,
  ).all(projectId, EventType.Brief, TaskState.Done, beforeOrder, baseVersionId, BriefPurpose.Design) as {
    id: number; data_json: string
  }[]
}

export function listAgentEvents(
  bounds: AgentEventBounds, member: AgentRole,
  { scope, current = false, before, query, limit }: {
    scope: HistoryScope; current?: boolean; before?: number; query?: string; limit: number
  },
): TimelineEvent[] {
  if (!AGENTS.some((role) => role === member)) return []
  const filter = scope === HistoryScope.Conversation
    ? current
      ? { condition: 'e.type = ? and e.actor <> ?', args: [EventType.Message, Actor.User] }
      : { condition: 'e.type = ?', args: [EventType.Message] }
    : scope === HistoryScope.Collaboration
      ? { condition: 'e.type = ? and (e.actor = ? or e.recipient = ?)', args: [EventType.Handoff, member, member] }
      : scope === HistoryScope.Personal
        ? { condition: `e.type in (${PERSONAL_EVENTS.join(', ')}) and e.actor = ?`, args: [member] }
        : null
  if (!filter) return []

  // A queued request can have an earlier event ID than the previous task's reply.
  const time = current
    ? 'e.task_id = ?'
    : scope === HistoryScope.Conversation
      ? '(t.order_index < ? or (e.task_id is null and e.id < ?))'
      : '(t.order_index <= ? or (e.task_id is null and e.id < ?))'
  const text = (query ?? '').toLowerCase()
  return getDb().prepare(
    `select e.* from events e left join tasks t on t.id = e.task_id and t.project_id = e.project_id
     where e.project_id = ? and (${filter.condition}) and ${time}
       and (? is null or e.id < ?)
       and (? = '' or instr(lower(coalesce(e.title, '') || char(10) || coalesce(e.body, '') ||
         char(10) || coalesce(e.data_json, '')), ?) > 0)
     order by e.id desc limit ?`,
  ).all(bounds.projectId, ...filter.args,
    ...(current ? [bounds.taskId] : [bounds.order, bounds.inputId]),
    before ?? null, before ?? null, text, text, limit) as TimelineEvent[]
}

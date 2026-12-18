import { EventType, ReviewStatus, TaskState, type Speaker, type TimelineEvent, type AgentRole } from '@/lib/event-types'
import type { ReviewOutput } from '@/lib/agents/contract'

export { TERMINAL_STATES as TERMINAL } from '@/lib/event-types'
export type EventItem = TimelineEvent

export type VersionItem = {
  id: string
  seq: number
  label: string
  note: string | null
  task_id: string | null
  created_at: number
}

export type FileItem = { path: string; content: string }

export type MessageItem = EventItem & { type: EventType.Message; actor: Speaker; body: string }

export function isMessage(event: EventItem): event is MessageItem {
  return event.type === EventType.Message && event.body !== null
}

export function eventDetails(event: EventItem): string | null {
  if (event.type !== EventType.Review || !event.data_json) return event.body
  const review = JSON.parse(event.data_json) as ReviewOutput
  return review.items.map(({ criterion, status, reason }) => {
    const label = status === ReviewStatus.Pass ? '通过' : status === ReviewStatus.Fail ? '未通过' : '待验证'
    return `• ${label}｜${criterion}：${reason}`
  }).join('\n')
}

export type TaskItem = {
  id: string
  state: TaskState
  addressee: AgentRole | null
  order_index: number
  created_at: number
}

export type SandboxInfo = {
  kind: 'seatbelt' | 'bwrap' | 'jail'
  label: string
  kernelIsolated: boolean
  notes: string
}

export type ProjectState = {
  project: {
    id: string
    name: string
    slug: string | null
    current_version_id: string | null
    published_version_id: string | null
    published_at: number | null
  }
  publishedUrl: string | null
  versions: VersionItem[]
  files: FileItem[]
  tasks: TaskItem[]
  events: EventItem[]
  provider: { kind: 'openai' | 'mock'; name: string }
  sandbox: SandboxInfo
}

export const STATE_LABEL: Record<TaskState, string> = {
  [TaskState.Queued]: '排队中',
  [TaskState.Planning]: '规划中',
  [TaskState.Engineering]: '写代码',
  [TaskState.Building]: '构建中',
  [TaskState.Reviewing]: '校验中',
  [TaskState.Repairing]: '修复中',
  [TaskState.Done]: '已完成',
  [TaskState.Failed]: '失败',
  [TaskState.Stopped]: '已中断',
}


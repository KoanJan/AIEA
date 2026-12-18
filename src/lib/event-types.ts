// Persisted values. New values can be appended without renumbering existing events.
export enum Actor {
  User = 1,
  Leader = 2,
  Planner = 3,
  Engineer = 4,
  Reviewer = 5,
  Platform = 6,
  Builder = 7,
}

export type AgentRole = Actor.Leader | Actor.Planner | Actor.Engineer | Actor.Reviewer
export type Speaker = Actor.User | AgentRole
export const AGENTS = [Actor.Leader, Actor.Planner, Actor.Engineer, Actor.Reviewer] as const

export enum TaskState {
  Queued = 1,
  Planning = 2,
  Engineering = 3,
  Building = 4,
  Reviewing = 5,
  Repairing = 6,
  Done = 7,
  Failed = 8,
  Stopped = 9,
}

export const RUNNING_STATES = [
  TaskState.Planning, TaskState.Engineering, TaskState.Building, TaskState.Reviewing, TaskState.Repairing,
] as const
export const TERMINAL_STATES: readonly TaskState[] = [TaskState.Done, TaskState.Failed, TaskState.Stopped]

export enum EventType {
  Message = 1,
  Handoff = 2,
  HandoffSummary = 3,
  MemberActivity = 4,
  MemberCommand = 5,
  UserCommand = 6, // Reserved for previously recorded manual commands.
  BuildLog = 7,
  Progress = 8,
  BuildResult = 9,
  Artifact = 10,
  VersionCreated = 11,
  TaskError = 12,
  TaskStopped = 13,
  Brief = 14,
  Review = 15,
}

export enum EventStatus {
  Running = 1,
  Succeeded = 2,
  Failed = 3,
}

export enum BriefPurpose {
  Design = 1,
  Implementation = 2,
}

export enum ReviewStatus {
  Pass = 1,
  Fail = 2,
  Unverified = 3,
}

export enum HistoryScope {
  Conversation = 1,
  Collaboration = 2,
  Personal = 3,
}

export enum SandboxBackend {
  Seatbelt = 1,
  Bubblewrap = 2,
  Restricted = 3,
}

export enum UsageScope {
  Session = 1,
  Ip = 2,
  Global = 3,
}

export const WORKSPACE_EVENTS = [
  EventType.Message, EventType.HandoffSummary, EventType.Progress, EventType.BuildResult,
  EventType.Artifact, EventType.VersionCreated, EventType.TaskError, EventType.TaskStopped, EventType.Review,
] as const
export const PERSONAL_EVENTS = [EventType.MemberActivity, EventType.MemberCommand] as const

export type TimelineEvent = {
  id: number
  project_id: string
  task_id: string | null
  actor: Actor
  recipient: AgentRole | null
  type: EventType
  title: string | null
  body: string | null
  data_json: string | null
  status: EventStatus
  duration_ms: number | null
  created_at: number
}

export type CommandDetails = {
  exitCode: number | null
  stdout: string
  stderr: string
  sandbox: SandboxBackend
}

export type MemberCommandEntry = CommandDetails & {
  id: number
  actor: AgentRole
  command: string
  status: EventStatus
  durationMs: number | null
}

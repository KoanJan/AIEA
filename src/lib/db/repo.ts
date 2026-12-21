import { getDb, now, tx, uuid } from './client'
import { Actor, EventType, RUNNING_STATES, TERMINAL_STATES, TaskState, type AgentRole, type UsageScope } from '../event-types'
import { appendEvent } from './events'

const runningStates = RUNNING_STATES.join(', ')

export type ProjectRow = {
  id: string
  name: string
  slug: string | null
  current_version_id: string | null
  published_version_id: string | null
  published_at: number | null
  created_at: number
}

export type VersionRow = {
  id: string
  project_id: string
  seq: number
  label: string
  parent_version_id: string | null
  source_version_id: string | null
  task_id: string | null
  note: string | null
  created_at: number
}

export type TaskRow = {
  id: string
  project_id: string
  state: TaskState
  addressee: AgentRole | null
  base_version_id: string | null
  order_index: number
  created_at: number
  started_at: number | null
  ended_at: number | null
}

// ---------- projects ----------

export function listProjects(): ProjectRow[] {
  return getDb().prepare('select * from projects order by created_at desc').all() as ProjectRow[]
}

export function getProject(id: string): ProjectRow | undefined {
  return getDb().prepare('select * from projects where id = ?').get(id) as ProjectRow | undefined
}

export function getProjectBySlug(slug: string): ProjectRow | undefined {
  return getDb().prepare('select * from projects where slug = ?').get(slug) as ProjectRow | undefined
}

export function createProject(name: string, slug: string | null): ProjectRow {
  const row: ProjectRow = {
    id: uuid(),
    name,
    slug,
    current_version_id: null,
    published_version_id: null,
    published_at: null,
    created_at: now(),
  }
  getDb()
    .prepare(
      'insert into projects (id, name, slug, current_version_id, published_version_id, published_at, created_at) values (?,?,?,?,?,?,?)',
    )
    .run(row.id, row.name, row.slug, null, null, null, row.created_at)
  return row
}

export function makeSlug(name: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 24)
  return `${base || 'app'}-${Math.random().toString(36).slice(2, 6)}`
}

export function deleteProjectRecord(id: string) {
  getDb().prepare('delete from projects where id = ?').run(id)
}

export function setCurrentVersion(projectId: string, versionId: string) {
  getDb().prepare('update projects set current_version_id = ? where id = ?').run(versionId, projectId)
}

export function setPublished(projectId: string, versionId: string | null) {
  getDb()
    .prepare('update projects set published_version_id = ?, published_at = ? where id = ?')
    .run(versionId, versionId ? now() : null, projectId)
}

export function renameProject(projectId: string, name: string) {
  getDb().prepare('update projects set name = ? where id = ?').run(name, projectId)
}

// ---------- versions & files ----------

export function listVersions(projectId: string): VersionRow[] {
  return getDb()
    .prepare('select * from versions where project_id = ? order by seq desc')
    .all(projectId) as VersionRow[]
}

/** version 必须属于该项目，跨项目查询直接返回空——数据层的作用域约束 */
export function getVersion(projectId: string, versionId: string): VersionRow | undefined {
  return getDb()
    .prepare('select * from versions where id = ? and project_id = ?')
    .get(versionId, projectId) as VersionRow | undefined
}

export function getVersionFiles(projectId: string, versionId: string): Record<string, string> {
  const rows = getDb().prepare(
    `select f.path, f.content from files f join versions v on v.id = f.version_id
     where v.id = ? and v.project_id = ? order by f.path`,
  ).all(versionId, projectId) as {
    path: string
    content: string
  }[]
  const map: Record<string, string> = {}
  for (const r of rows) map[r.path] = r.content
  return map
}

export function getVersionFile(projectId: string, versionId: string, filePath: string): string | undefined {
  const row = getDb().prepare(
    `select f.content from files f join versions v on v.id = f.version_id
     where v.project_id = ? and v.id = ? and f.path = ?`,
  ).get(projectId, versionId, filePath) as { content: string } | undefined
  return row?.content
}

export function createVersion(input: {
  projectId: string
  files: Record<string, string>
  label: string
  note: string | null
  parentVersionId?: string | null
  taskId?: string | null
}): VersionRow {
  const db = getDb()
  const { m } = db
    .prepare('select coalesce(max(seq), 0) as m from versions where project_id = ?')
    .get(input.projectId) as { m: number }
  const row: VersionRow = {
    id: uuid(),
    project_id: input.projectId,
    seq: m + 1,
    label: input.label,
    parent_version_id: input.parentVersionId ?? null,
    source_version_id: null,
    task_id: input.taskId ?? null,
    note: input.note,
    created_at: now(),
  }
  db.prepare(
    'insert into versions (id, project_id, seq, label, parent_version_id, source_version_id, task_id, note, created_at) values (?,?,?,?,?,?,?,?,?)',
  ).run(row.id, row.project_id, row.seq, row.label, row.parent_version_id, row.source_version_id,
    row.task_id, row.note, row.created_at)
  const stmt = db.prepare('insert into files (version_id, path, content) values (?,?,?)')
  for (const [p, content] of Object.entries(input.files)) stmt.run(row.id, p, content)
  return row
}

/** 项目当前选中的版本快照，无版本时为空 */
export function getCurrentFiles(project: ProjectRow): Record<string, string> {
  if (!project.current_version_id) return {}
  return getVersionFiles(project.id, project.current_version_id)
}

// ---------- tasks ----------

function createTask(projectId: string, addressee: AgentRole | null): TaskRow {
  return getDb().prepare(
    `insert into tasks (id, project_id, state, addressee, order_index, created_at)
     select ?, ?, ?, ?, coalesce(max(order_index), 0) + 1, ? from tasks where project_id = ?
     returning *`,
  ).get(uuid(), projectId, TaskState.Queued, addressee, now(), projectId) as TaskRow
}

export function getTask(id: string): TaskRow | undefined {
  return getDb().prepare('select * from tasks where id = ?').get(id) as TaskRow | undefined
}

export function listActiveTasks(projectId: string): TaskRow[] {
  return getDb()
    .prepare(
      `select * from tasks where project_id = ? and state in (${TaskState.Queued},${runningStates}) order by order_index asc`,
    )
    .all(projectId) as TaskRow[]
}

export function listTasks(projectId: string): TaskRow[] {
  return getDb().prepare('select * from tasks where project_id = ? order by order_index desc').all(projectId) as TaskRow[]
}

export function hasRunningTask(projectId: string): boolean {
  return !!getDb().prepare(`select 1 from tasks where project_id = ? and state in (${runningStates}) limit 1`).get(projectId)
}

export function claimTask(taskId: string): TaskRow | undefined {
  return getDb().prepare(
    `update tasks as next
       set state = ${TaskState.Planning}, started_at = ?,
           base_version_id = (select current_version_id from projects where id = next.project_id)
       where id = ? and state = ${TaskState.Queued} and not exists (
         select 1 from tasks as other where other.project_id = next.project_id and (
           other.state in (${runningStates}) or (
             other.state = ${TaskState.Queued} and other.order_index < next.order_index
           )
         )
       )
       returning *`,
  ).get(now(), taskId) as TaskRow | undefined
}

export function setTaskState(taskId: string, state: TaskState): boolean {
  const allowed = state === TaskState.Stopped ? `${TaskState.Queued},${runningStates}` : runningStates
  return getDb().prepare(
    `update tasks set state = ?, ended_at = ? where id = ? and state in (${allowed})`,
  ).run(state, TERMINAL_STATES.includes(state) ? now() : null, taskId).changes === 1
}

export function enqueueMessage(project: ProjectRow, content: string, addressee: AgentRole | null = null) {
  return tx(() => {
    const task = createTask(project.id, addressee)
    const message = appendEvent({ projectId: project.id, taskId: task.id, type: EventType.Message, actor: Actor.User, body: content })
    if (task.order_index === 1 && project.name === '未命名应用') {
      renameProject(project.id, content.slice(0, 20))
    }
    return { taskId: task.id, messageId: message.id }
  })
}

/** An interrupted or removed task must stop at the next execution boundary. */
export function isStopped(taskId: string): boolean {
  return !getDb().prepare(`select 1 from tasks where id = ? and state in (${runningStates})`).get(taskId)
}

export function getVersionBrief(version: VersionRow): unknown {
  const row = getDb().prepare(
    `with recursive sources(id, source_version_id, task_id) as (
       select id, source_version_id, task_id from versions where id = ? and project_id = ?
       union
       select v.id, v.source_version_id, v.task_id from versions v
       join sources s on v.id = s.source_version_id where v.project_id = ?
     )
     select e.data_json from sources s join events e on e.task_id = s.task_id
     where e.project_id = ? and e.type = ? order by e.id desc limit 1`,
  ).get(version.id, version.project_id, version.project_id, version.project_id, EventType.Brief) as { data_json: string } | undefined
  return row ? JSON.parse(row.data_json) : null
}

// ---------- usage counters ----------
export function bumpUsage(scope: UsageScope, key: string, delta = 1) {
  const day = new Date().toISOString().slice(0, 10)
  getDb()
    .prepare(
      `insert into usage_counters (scope, key, day, count, cost_micros) values (?,?,?,?,0)
       on conflict (scope, key, day) do update set count = count + excluded.count`,
    )
    .run(scope, key, day, delta)
}

export function getUsage(scope: UsageScope, key: string): number {
  const day = new Date().toISOString().slice(0, 10)
  const row = getDb()
    .prepare('select count from usage_counters where scope = ? and key = ? and day = ?')
    .get(scope, key, day) as { count: number } | undefined
  return row?.count ?? 0
}

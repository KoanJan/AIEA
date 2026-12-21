import { AGENTS, Actor, EventStatus, EventType, RUNNING_STATES, TaskState, TERMINAL_STATES, UsageScope } from '../event-types'

const members = AGENTS.join(', ')
const states = [TaskState.Queued, ...RUNNING_STATES, ...TERMINAL_STATES].join(', ')

export const SCHEMA_SQL = `
create table if not exists projects (
  id                   text primary key,
  name                 text not null,
  slug                 text unique,
  current_version_id   text,
  published_version_id text,
  published_at         integer,
  created_at           integer not null
);

create table if not exists app_data_generations (
  project_id text primary key references projects(id) on delete cascade,
  generation text not null
);

create table if not exists app_data_leases (
  project_id text primary key references projects(id) on delete cascade,
  owner text not null,
  expires_at integer not null
);

create table if not exists versions (
  id                text primary key,
  project_id        text not null references projects(id) on delete cascade,
  seq               integer not null,
  label             text not null,
  parent_version_id text,
  source_version_id text,
  task_id           text,
  note              text,
  created_at        integer not null,
  unique (project_id, seq)
);

create table if not exists files (
  version_id text not null references versions(id) on delete cascade,
  path       text not null,
  content    text not null,
  primary key (version_id, path)
);

create table if not exists tasks (
  id              text primary key,
  project_id      text not null references projects(id) on delete cascade,
  state           integer not null check (state in (${states})),
  addressee       integer check (addressee in (${members})),
  base_version_id text,
  order_index     integer not null,
  created_at      integer not null,
  started_at      integer,
  ended_at        integer,
  unique (project_id, id),
  unique (project_id, order_index)
);

create table if not exists events (
  id          integer primary key autoincrement,
  project_id  text not null references projects(id) on delete cascade,
  task_id     text,
  actor       integer not null check (actor in (${Actor.User}, ${members}, ${Actor.Platform}, ${Actor.Builder})),
  recipient   integer check (recipient in (${members})),
  type        integer not null check (type in (${Object.values(EventType).filter(value => typeof value === 'number').join(', ')})),
  title       text,
  body        text,
  data_json   text,
  status      integer not null check (status in (${EventStatus.Running}, ${EventStatus.Succeeded}, ${EventStatus.Failed})),
  duration_ms integer,
  created_at  integer not null,
  foreign key (project_id, task_id) references tasks(project_id, id) on delete cascade,
  check (case when type in (${EventType.Handoff}, ${EventType.HandoffSummary}) then
    actor in (${members}) and recipient is not null and actor <> recipient else recipient is null end),
  check (type not in (${EventType.HandoffSummary}, ${EventType.Progress}) or (body is null and data_json is null)),
  check (type <> ${EventType.Message} or (actor in (${Actor.User}, ${members}) and length(trim(coalesce(body, ''))) > 0)),
  check (type not in (${EventType.MemberActivity}, ${EventType.MemberCommand}) or actor in (${members})),
  check (type <> ${EventType.UserCommand} or actor = ${Actor.User}),
  check (type <> ${EventType.BuildLog} or actor = ${Actor.Builder}),
  check (type <> ${EventType.Brief} or (task_id is not null and actor = ${Actor.Platform} and data_json is not null)),
  check (type <> ${EventType.Review} or (task_id is not null and actor = ${Actor.Reviewer} and data_json is not null))
);

create table if not exists usage_counters (
  scope       integer not null check (scope in (${UsageScope.Session}, ${UsageScope.Ip}, ${UsageScope.Global})),
  key         text not null,
  day         text not null,
  count       integer not null default 0,
  cost_micros integer not null default 0,
  primary key (scope, key, day)
);

create index if not exists idx_events_project on events (project_id, id);
create index if not exists idx_events_task on events (task_id, id);
create unique index if not exists task_input_event
  on events (task_id) where type = ${EventType.Message} and actor = ${Actor.User} and task_id is not null;
create unique index if not exists one_running_task_per_project
  on tasks (project_id) where state in (${RUNNING_STATES.join(', ')});
`

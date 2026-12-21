import { APP_DATA_MANIFEST, readAppDataManifest, type AppDataManifest } from '../app-data/manifest'
import { AppDataEnvironment, prepareAppData, withAppData } from '../app-data/store'
import path from 'node:path'
import { extractTextCandidates, fileStats, staticScan } from '../builder/analyze'
import { rememberBuiltVersion } from '../builder/cache'
import { applyToolCalls } from '../agents/tools'
import { engineerContext, runEngineer } from '../agents/engineer'
import { runPlanner } from '../agents/planner'
import { consultMember, decideAfterReview, routeRequest, type Delegation, type ScopedDelegation, type VersionContext } from '../agents/leader'
import type { ConversationContext } from '../agents/conversation'
import { isAgentRole, type AgentRole } from '../agents/team'
import { runReviewer } from '../agents/reviewer'
import { BUILD_CRITERION, DESIGN_DOC_PATH, BriefSchema, DesignMode, DesignStrategy, ReviewDecision, ReviewStatus, RouteAction, type Brief, type ReviewOutput } from '../agents/contract'
import { buildInWorkspace, execInWorkspace, materialize, removeWorkspace, sandboxBackend, type BuildOutcome } from '../sandbox'
import { tx } from '../db/client'
import { appendEvent, getTaskInput, listPriorDesigns, recordCommand } from '../db/events'
import { Actor, BriefPurpose, EventStatus, EventType, TaskState } from '../event-types'
import { withProjectWork } from '../projects/work'
import {
  claimTask,
  createVersion,
  getProject,
  getVersion,
  getVersionBrief,
  getVersionFiles,
  isStopped,
  listActiveTasks,
  setCurrentVersion,
  setTaskState,
  type ProjectRow,
  type TaskRow,
} from '../db/repo'

const MAX_BUILD_ATTEMPTS = 3
const MAX_SHELL_PER_ROUND = 4
const running = new Set<string>()

function record(task: TaskRow, event: Omit<Parameters<typeof appendEvent>[0], 'projectId' | 'taskId'>) {
  return appendEvent({ ...event, projectId: task.project_id, taskId: task.id })
}

function clip(text: string, max = 3000): string {
  return text.length > max ? `${text.slice(0, max)}\n…（输出已截断）` : text
}

async function observeModel<T>(task: TaskRow, actor: AgentRole, work: string, call: () => Promise<T>): Promise<T> {
  const started = Date.now()
  record(task, { actor, type: EventType.Progress, title: work, status: EventStatus.Running })
  try {
    return await call()
  } catch (error) {
    if (!isStopped(task.id)) {
      record(task, {
        actor, type: EventType.MemberActivity, title: `模型调用失败 · ${work}`,
        status: EventStatus.Failed, durationMs: Date.now() - started,
        body: error instanceof Error ? error.message : String(error),
      })
    }
    throw new Error(`模型调用失败 · ${work}`)
  }
}

function buildErrors(build: Extract<BuildOutcome, { ok: false }>) {
  return build.errors.slice(0, 5).map((error) =>
    `${error.file ?? '构建'}${error.line ? `:${error.line}` : ''} ${error.message}`,
  )
}

function publicBuildDiagnostics(build: Extract<BuildOutcome, { ok: false }>, workspace: string): string {
  const root = path.resolve(workspace)
  const lines = build.errors.flatMap(({ file, line, message }) => {
    if (!file) return []
    const relativeFile = path.relative(root, path.resolve(root, file))
    if (!relativeFile.startsWith(`src${path.sep}`)) return []
    const location = line ? `${relativeFile}:${line}` : relativeFile
    return [`${location} · ${clip(message.replaceAll(`${root}${path.sep}`, ''), 320)}`]
  })
  return lines.length ? lines.slice(0, 5).join('\n') : build.failureSummary
}

function changedPaths(before: Record<string, string>, after: Record<string, string>): string[] {
  const paths = new Set([...Object.keys(before), ...Object.keys(after)])
  const out: string[] = []
  for (const path of paths) {
    if (before[path] !== after[path]) out.push(path)
  }
  return out.sort()
}

function renderDesignDoc(brief: Brief): string {
  const t = brief.design.tokens
  return `# ${brief.goal}

## 范围

本次要做：
${brief.scope.in.map((s) => `- ${s}`).join('\n')}

本次不做：
${brief.scope.out.map((s) => `- ${s}`).join('\n')}

## 设计

- 方向：${brief.design.direction}
- 布局：${brief.design.layout}
- 状态：${brief.design.states.join('、')}

| token | 值 |
| --- | --- |
| bg | ${t.bg} |
| surface | ${t.surface} |
| text | ${t.text} |
| primary | ${t.primary} |
| danger | ${t.danger} |
| radius | ${t.radius} |
| font | ${t.fontStack} |

${brief.storage?.length ? `## 数据设计\n\n${brief.storage.map(item => `- ${item}`).join('\n')}\n\n` : ''}## 验收标准

${brief.acceptance.map((a, i) => `${i + 1}. ${a}`).join('\n')}

## 已知降级

${brief.degradations.length === 0 ? '无' : brief.degradations
  .map((d) => `- ${d.capability}：L${d.level}，${d.fallback}（界面需显示「${d.badgeText}」）`)
  .join('\n')}

## 风险

${brief.risks.length === 0 ? '无' : brief.risks.map((r) => `- ${r}`).join('\n')}
`
}

type ReviewCriteria = Pick<Brief, 'acceptance' | 'degradations'>

function completeTask(task: TaskRow, actor: AgentRole, content: string) {
  if (!setTaskState(task.id, TaskState.Done)) return
  if (content.trim()) record(task, { actor, type: EventType.Message, body: content })
}

function finishWithoutVersion(task: TaskRow) {
  if (!setTaskState(task.id, TaskState.Done)) return
  record(task, { actor: Actor.Platform, type: EventType.Artifact, title: '源码相同，当前版本继续使用' })
}

function handoff(task: TaskRow, actor: AgentRole, recipient: AgentRole, work: Delegation, briefId?: number) {
  tx(() => {
    record(task, {
      actor, recipient, type: EventType.Handoff, title: work.title, body: work.instruction,
      ...(briefId === undefined ? {} : { data: { briefId } }),
    })
    record(task, { actor, recipient, type: EventType.HandoffSummary, title: work.title })
  })
}

function focusedBrief(goal: string, work: ScopedDelegation, previous: Brief | undefined, prior: ReviewCriteria): Brief {
  return {
    goal,
    scope: { in: [work.instruction], out: ['交接范围以外的功能与样式'] },
    design: previous?.design ?? {
      direction: '沿用当前界面', layout: '沿用当前布局', states: [],
      tokens: { bg: '', surface: '', text: '', primary: '', danger: '', radius: '', fontStack: '' },
    },
    files: { touching: work.paths },
    storage: previous?.storage,
    acceptance: prior.acceptance,
    degradations: prior.degradations,
    risks: [],
  }
}

async function buildSnapshot(
  task: TaskRow, project: ProjectRow, workspace: string, files: Record<string, string>,
  dataCheck?: Parameters<typeof buildInWorkspace>[2],
) {
  setTaskState(task.id, TaskState.Building)
  const dir = materialize(workspace, files, project.name)
  const command = 'node .platform/build.mjs'
  const started = Date.now()
  record(task, { actor: Actor.Builder, type: EventType.Progress, title: '正在构建应用', status: EventStatus.Running })
  const build = await buildInWorkspace(dir, project.name, dataCheck)
  if (isStopped(task.id)) return build
  const durationMs = Date.now() - started
  const status = build.ok ? EventStatus.Succeeded : EventStatus.Failed
  tx(() => {
    recordCommand({
      projectId: project.id, taskId: task.id, actor: Actor.Builder, title: command, status, durationMs,
      details: { sandbox: sandboxBackend[build.sandbox.kind], exitCode: build.ok ? 0 : 1,
        stdout: build.ok ? clip(build.log) : '', stderr: build.ok ? '' : clip(build.log) },
    })
    record(task, {
      actor: Actor.Builder, type: EventType.BuildResult, durationMs, status,
      title: build.ok ? `构建通过，产物 ${Math.round(build.bytes / 1024)} KB` : '构建失败',
      body: build.ok ? undefined : publicBuildDiagnostics(build, dir),
    })
  })
  return build
}

async function engineerSnapshot(
  task: TaskRow,
  project: ProjectRow,
  workspace: string,
  brief: Brief,
  work: ScopedDelegation,
  files: Record<string, string>,
  conversation: ConversationContext,
  feedback: { baselineAppData: VersionContext['appData']; errors?: string[]; issues?: string[] },
) {
  const { omittedFiles } = engineerContext(files, brief.files.touching)
  if (omittedFiles.length > 0) {
    record(task, {
      actor: Actor.Engineer, type: EventType.MemberActivity,
      title: `有 ${omittedFiles.length} 个文件只提供路径`,
    })
  }
  const { output } = await observeModel(task, Actor.Engineer, feedback.issues ? '修复验收问题' : '生成代码', () =>
    runEngineer({ brief, work, files, conversation, ...feedback }),
  )
  if (isStopped(task.id)) return null

  const applied = applyToolCalls(files, output.toolCalls)
  for (const item of applied.applied) {
    record(task, {
      actor: Actor.Engineer, type: EventType.MemberActivity,
      title: `${item.action === 'write' ? '写入' : '删除'} ${item.path}`,
    })
  }
  for (const item of applied.rejected) {
    record(task, {
      actor: Actor.Engineer, type: EventType.MemberActivity, status: EventStatus.Failed,
      title: `拒绝修改 ${item.path}：${item.reason}`,
    })
  }

  const commands = applied.shell.slice(0, MAX_SHELL_PER_ROUND)
  if (commands.length > 0) {
    const dir = materialize(workspace, applied.files, project.name)
    for (const command of commands) {
      const result = await execInWorkspace(dir, command)
      if (isStopped(task.id)) return null
      const { exitCode, durationMs, sandbox, ok } = result
      recordCommand({
        projectId: project.id, taskId: task.id, actor: Actor.Engineer, title: command,
        status: ok ? EventStatus.Succeeded : EventStatus.Failed, durationMs,
        details: { exitCode, sandbox: sandboxBackend[sandbox], stdout: clip(result.stdout, 1500), stderr: clip(result.stderr, 1500) },
      })
    }
  }
  return { files: applied.files, summary: output.summary.trim() || applied.summary || '' }
}

async function reviewSnapshot(
  task: TaskRow, criteria: ReviewCriteria, files: Record<string, string>, conversation: ConversationContext,
) {
  setTaskState(task.id, TaskState.Reviewing)
  const source = Object.fromEntries(Object.entries(files).filter(([path]) => path.startsWith('src/')))
  const { review, meta } = await observeModel(task, Actor.Reviewer, '核对验收标准', () => runReviewer({
    brief: criteria,
    conversation,
    buildOk: true,
    buildErrors: [],
    textCandidates: extractTextCandidates(source),
    fileStats: fileStats(source),
    staticWarnings: staticScan(source).map((warning) => `${warning.path}:${warning.line} ${warning.rule}`),
  }))
  if (isStopped(task.id)) return null
  const event = record(task, {
    actor: Actor.Reviewer, type: EventType.Review, title: `验收结果 · ${review.summary}`,
    data: review, durationMs: meta.durationMs,
    status: review.items.some((item) => item.status === ReviewStatus.Fail) ? EventStatus.Failed : EventStatus.Succeeded,
  })
  return { ...review, eventId: event.id }
}

async function runTask(task: TaskRow, workspace: string): Promise<void> {
  const taskId = task.id
  const project = getProject(task.project_id)
  if (!project) return

  try {
    const version = task.base_version_id ? getVersion(project.id, task.base_version_id) : undefined
    const baseFiles = version ? getVersionFiles(project.id, version.id) : {}
    const existingDataContract = baseFiles[APP_DATA_MANIFEST]
    const baseline = readAppDataManifest(existingDataContract) ?? undefined
    const appData = baseline ? {
      migrationCount: baseline.migrations.length,
      operations: Object.entries(baseline.operations).map(([name, { mode }]) => ({ name, mode })),
    } : null
    const designDocument = baseFiles[DESIGN_DOC_PATH]
    const previous = BriefSchema.safeParse(version ? getVersionBrief(version) : null)
    const priorBrief = previous.success ? previous.data : undefined
    const priorCriteria: ReviewCriteria = priorBrief ?? { acceptance: [], degradations: [] }
    const paths = Object.keys(baseFiles).filter((path) => path.startsWith('src/')).slice(0, 150)
    const context: VersionContext | null = version ? {
      seq: version.seq, label: version.label, design: designDocument ? clip(designDocument, 4000) : null,
      acceptance: priorCriteria.acceptance, appData,
    } : null
    const receiver = isAgentRole(task.addressee) ? task.addressee : Actor.Leader
    const input = getTaskInput(project.id, task.id)
    if (!input) throw new Error('任务缺少用户消息')
    const conversation: ConversationContext = {
      projectId: project.id, taskId, order: task.order_index, inputId: input.id, current: input.body,
    }
    const priorDesigns = listPriorDesigns(project.id, task.order_index, task.base_version_id).flatMap((event) => {
      const brief = BriefSchema.safeParse(JSON.parse(event.data_json))
      return brief.success ? [{ id: event.id, brief: brief.data }] : []
    })
    const evidenceFor = (member: AgentRole, touching: string[] = []) => {
      if (member === Actor.Engineer) return { version: version?.seq, ...engineerContext(baseFiles, touching) }
      if (member === Actor.Reviewer) return {
        version: version?.seq,
        acceptance: priorCriteria.acceptance,
        textCandidates: extractTextCandidates(baseFiles).slice(0, 4000),
        files: paths,
      }
      return { currentVersion: context, paths }
    }
    const { value: route } = await observeModel(task, receiver, '处理消息', () => routeRequest({
      receiver, currentVersion: context, paths, conversation, priorDesigns,
      evidence: receiver === Actor.Engineer || receiver === Actor.Reviewer ? evidenceFor(receiver) : undefined,
    }))
    if (isStopped(taskId)) return

    if (route.action === RouteAction.Reply) {
      tx(() => completeTask(task, receiver, route.reply))
      return
    }
    if (route.message) record(task, { actor: receiver, type: EventType.Message, body: route.message })

    if (route.action === RouteAction.Consult) {
      handoff(task, receiver, route.member, route.work)
      const { value } = await observeModel(task, route.member, '查阅资料并答复', () =>
        consultMember(route.member, route.work, evidenceFor(route.member, route.work.paths), conversation),
      )
      if (!isStopped(taskId)) tx(() => completeTask(task, route.member, value.reply))
      return
    }

    if (route.action === RouteAction.Verify) {
      if (!version) throw new Error('项目还没有可复核的版本')
      const criteria = route.work.acceptance.length > 0
        ? { acceptance: [...new Set(route.work.acceptance)], degradations: [] }
        : priorCriteria
      if (criteria.acceptance.length === 0 && criteria.degradations.length === 0) {
        throw new Error('当前版本没有记录验收标准，请在复核请求中指定检查项')
      }
      if (receiver !== Actor.Reviewer) {
        handoff(task, receiver, Actor.Reviewer, route.work)
      }
      const build = await buildSnapshot(task, project, workspace, baseFiles)
      if (isStopped(taskId)) return
      if (!build.ok) throw new Error(`v${version.seq} 构建失败，复核已结束`)
      const review = await reviewSnapshot(task, criteria, baseFiles, conversation)
      if (!review) return
      tx(() => {
        if (isStopped(taskId)) return
        completeTask(task, Actor.Reviewer, `v${version.seq} 验收 · ${review.summary}`)
      })
      return
    }

    if (receiver === Actor.Reviewer) throw new Error('测试专员只能咨询或复核')
    const getDesign = (id: number | undefined) => priorDesigns.find((design) => design.id === id)?.brief
    const planDesign = (work: Delegation, mode: DesignMode, basedOn: number | undefined, implementationWork?: ScopedDelegation) => {
      if (receiver !== Actor.Planner) handoff(task, receiver, Actor.Planner, work)
      return observeModel(task, Actor.Planner, mode === DesignMode.DesignOnly ? '编写设计方案' : '整理实现规格', () => runPlanner({
        goal: route.goal, work, implementationWork, priorDesign: getDesign(basedOn),
        existingPaths: paths, version: context, conversation, mode,
        existingDataContract: existingDataContract ? clip(existingDataContract, 12_000) : undefined,
      }))
    }

    if (route.action === RouteAction.Design) {
      const planned = await planDesign(route.plan.work, DesignMode.DesignOnly, route.plan.basedOn)
      if (isStopped(taskId)) return
      tx(() => {
        record(task, { actor: Actor.Platform, type: EventType.Brief, data: {
          ...planned.brief, purpose: BriefPurpose.Design, sourceDesignId: route.plan.basedOn,
        } })
        record(task, {
          actor: Actor.Planner, type: EventType.Artifact, title: '设计方案',
          body: renderDesignDoc(planned.brief), durationMs: planned.meta.durationMs,
        })
        completeTask(task, Actor.Planner, planned.message ?? '')
      })
      return
    }

    const { work, design } = route
    let specification: Brief
    switch (design.strategy) {
      case DesignStrategy.Reuse: {
        const chosen = getDesign(design.designId)
        if (!chosen) throw new Error('所选设计不可用于当前任务')
        specification = chosen
        break
      }
      case DesignStrategy.Plan: {
        const planned = await planDesign(design.work, DesignMode.Implementation, design.basedOn, work)
        if (isStopped(taskId)) return
        specification = planned.brief
        record(task, {
          actor: Actor.Planner, type: EventType.Artifact, title: '实现规格',
          body: renderDesignDoc(specification), durationMs: planned.meta.durationMs,
        })
        break
      }
      case DesignStrategy.Direct:
        specification = focusedBrief(route.goal, work, priorBrief, priorCriteria)
        break
    }
    const brief: Brief = {
      ...specification,
      goal: route.goal,
      acceptance: [...new Set([...specification.acceptance, ...work.acceptance, BUILD_CRITERION])],
    }
    const sourceDesignId = design.strategy === DesignStrategy.Reuse ? design.designId
      : design.strategy === DesignStrategy.Plan ? design.basedOn : undefined
    const briefEvent = record(task, { actor: Actor.Platform, type: EventType.Brief, data: {
      ...brief, purpose: BriefPurpose.Implementation,
      sourceDesignId,
    } })
    const implementerSender = design.strategy === DesignStrategy.Plan ? Actor.Planner : receiver
    if (implementerSender !== Actor.Engineer) handoff(task, implementerSender, Actor.Engineer, work, briefEvent.id)
    let files: Record<string, string> = design.strategy !== DesignStrategy.Direct
      ? { ...baseFiles, [DESIGN_DOC_PATH]: renderDesignDoc(brief) }
      : { ...baseFiles }
    const dataCheck = {
      baseline,
      probe: (manifest: AppDataManifest) => withAppData(project.id, () =>
        prepareAppData(project.id, AppDataEnvironment.Preview, manifest, { previous: baseline, existingOnly: true }),
      ),
    }
    let errors: string[] = []
    let valid: { files: Record<string, string>; html: string; summary: string } | undefined
    for (let attempt = 0; attempt < MAX_BUILD_ATTEMPTS; attempt++) {
      setTaskState(taskId, TaskState.Engineering)
      const edited = await engineerSnapshot(task, project, workspace, brief, work, files, conversation, {
        baselineAppData: appData, errors,
      })
      if (!edited) return
      files = edited.files
      const build = await buildSnapshot(task, project, workspace, files, dataCheck)
      if (isStopped(taskId)) return
      if (build.ok) {
        valid = { files, html: build.html, summary: edited.summary }
        break
      }
      errors = buildErrors(build)
    }
    if (!valid) throw new Error('构建重试后仍失败')

    const changedSource = (next: Record<string, string>) => changedPaths(baseFiles, next)
      .filter((path) => path.startsWith('src/'))
    const modified = changedSource(valid.files)
    if (modified.length === 0) {
      tx(() => finishWithoutVersion(task))
      return
    }
    record(task, {
      actor: Actor.Engineer, type: EventType.Artifact,
      title: `实现 · ${modified.length} 个源码文件`, body: modified.join('\n'),
    })

    let result: (ReviewOutput & { eventId: number }) | null = null
    let conclusion = ''
    if (route.review) {
      handoff(task, Actor.Engineer, Actor.Reviewer, {
        title: `核对候选版本的 ${brief.acceptance.length} 条验收标准`,
        instruction: '平台构建已通过。逐条记录可确认的结果和仍需验证的事项。',
      })
      const review = await reviewSnapshot(task, brief, valid.files, conversation)
      if (!review) return
      result = review
      const failures = review.items.filter((item) => item.status === ReviewStatus.Fail)
      const canRepair = failures.length > 0
      const unresolved = canRepair ? failures : review.items.filter((item) => item.status === ReviewStatus.Unverified)
      handoff(task, Actor.Reviewer, receiver, {
        title: canRepair ? `决定 ${failures.length} 个未通过项的修复范围` : '汇总复核结果并交付',
        instruction: unresolved.length ? unresolved.map((item) => item.criterion).join('\n') : review.summary,
      })
      const initialCandidate = valid
      const next = await observeModel(task, receiver, '确认交付范围', () => decideAfterReview({
        owner: receiver, conversation, goal: brief.goal, changed: changedSource(initialCandidate.files), review, canRepair,
      }))
      if (isStopped(taskId)) return
      if (next.value.action === ReviewDecision.Repair) {
        const issues = [...new Set(next.value.checks)].map((index) => review.items[index])
        const repairDetails = [next.value.explanation, ...issues.map((item) => clip(`${item.criterion}：${item.reason}`, 500))]
        if (receiver === Actor.Engineer) {
          record(task, {
            actor: receiver, type: EventType.MemberActivity, title: '定向修复', body: repairDetails.join('\n'),
          })
        } else {
          handoff(task, receiver, Actor.Engineer, { title: `修复选定的 ${issues.length} 个验收问题`, instruction: repairDetails.join('\n') })
        }
        setTaskState(taskId, TaskState.Repairing)
        const edited = await engineerSnapshot(task, project, workspace, brief, work, valid.files, conversation, {
          baselineAppData: appData, issues: repairDetails,
        })
        if (!edited) return
        const repaired = await buildSnapshot(task, project, workspace, edited.files, dataCheck)
        if (isStopped(taskId)) return
        let outcome = '修复构建失败，保留先前构建通过的候选版本'
        if (repaired.ok) {
          handoff(task, Actor.Engineer, Actor.Reviewer, {
            title: `复验 ${issues.length} 个修复项`, instruction: issues.map((item) => item.criterion).join('\n'),
          })
          const checked = await reviewSnapshot(task, brief, edited.files, conversation)
          if (!checked) return
          const improves = next.value.checks.some((index) => checked.items[index]?.status === ReviewStatus.Pass)
          const regresses = checked.items.some((item, index) => {
            const previous = review.items[index]?.status
            return (item.status === ReviewStatus.Fail && previous !== ReviewStatus.Fail) || (previous === ReviewStatus.Pass && item.status !== ReviewStatus.Pass)
          })
          if (improves && !regresses) {
            valid = { files: edited.files, html: repaired.html, summary: edited.summary }
            result = checked
          }
          outcome = improves && !regresses ? '采用复验确认有改进的版本' : '复验未确认净改进，保留原候选版本'
        }
        const finalReview = result
        const finalCandidate = valid
        const feedbackAuthor = repaired.ok ? Actor.Reviewer : Actor.Engineer
        if (feedbackAuthor !== receiver) handoff(task, feedbackAuthor, receiver, { title: outcome, instruction: finalReview.summary })
        else record(task, { actor: Actor.Platform, type: EventType.Artifact, title: outcome })
        const { value } = await observeModel(task, receiver, '确认复验结论', () => decideAfterReview({
          owner: receiver, conversation, goal: brief.goal, changed: changedSource(finalCandidate.files),
          review: finalReview, canRepair: false, outcome,
        }))
        if (isStopped(taskId)) return
        conclusion = `${outcome}。\n${value.explanation}`
      } else {
        conclusion = next.value.explanation
      }
    }

    const snapshot = valid
    const generated = await withAppData(project.id, async () => tx(() => {
      if (isStopped(taskId)) return null
      if (getProject(project.id)?.current_version_id !== task.base_version_id) {
        throw new Error('处理期间当前版本已切换，请从新版本重新提交需求')
      }
      const changed = changedSource(snapshot.files)
      if (changed.length === 0) {
        finishWithoutVersion(task)
        return null
      }
      const note = result ? `构建通过 · ${result.summary}` : '构建通过 · 待独立复核'
      const next = createVersion({
        projectId: project.id, files: snapshot.files, label: brief.goal.slice(0, 60),
        note, parentVersionId: task.base_version_id, taskId,
      })
      setCurrentVersion(project.id, next.id)
      record(task, {
        actor: Actor.Platform, type: EventType.VersionCreated, title: `v${next.seq} · ${next.label}`,
        body: [note, ...changed].join('\n'), data: { versionId: next.id, reviewId: result?.eventId },
      })
      completeTask(task, result ? receiver : Actor.Engineer,
        result ? `${conclusion}\n${note}。` : snapshot.summary,
      )
      return next
    }))
    if (generated) rememberBuiltVersion(project.id, generated.id, snapshot.html)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    tx(() => {
      if (!setTaskState(taskId, TaskState.Failed)) return
      record(task, { actor: Actor.Platform, type: EventType.TaskError, title: message, status: EventStatus.Failed })
    })
  } finally {
    removeWorkspace(workspace)
  }
}

export function startTask(taskId: string): Promise<void> | undefined {
  if (running.has(taskId)) return
  const task = claimTask(taskId)
  if (!task) return

  running.add(taskId)
  const workspace = `task-${taskId}`
  return withProjectWork(task.project_id, () => runTask(task, workspace)).finally(() => {
    running.delete(taskId)
    const next = listActiveTasks(task.project_id).find((candidate) => candidate.state === TaskState.Queued)
    if (next) return startTask(next.id)
  }).catch((error: unknown) => {
    console.error('任务调度或清理失败', error)
  })
}

export function isRunning(taskId: string): boolean {
  return running.has(taskId)
}

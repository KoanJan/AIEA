'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BrandMark } from './brand-mark'
import { CodePanel, PreviewPanel, SystemLogPanel, TerminalPanel } from './panels'
import { Avatar, MentionMenu, renderMentions } from './mention-menu'
import { isCollaborationStep, StepCard } from './step-card'
import { DeleteProjectButton } from './delete-project'
import { matchingMembers, TEAM, type AgentRole } from '@/lib/agents/team'
import { Actor, EventType, TaskState } from '@/lib/event-types'
import {
  isMessage,
  STATE_LABEL,
  TERMINAL,
  type EventItem,
  type FileItem,
  type MessageItem,
  type ProjectState,
  type TaskItem,
  type VersionItem,
} from './types'

type Notice = { kind: 'ok' | 'error'; text: string }

type Turn = {
  key: string
  user: MessageItem | null
  task: TaskItem | null
  replies: MessageItem[]
}

function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
}

function UserBubble({ message }: { message: MessageItem }) {
  return (
    <div className="ml-auto w-fit max-w-[91%]">
      <div className="mb-1 flex justify-end gap-2 text-xs text-[var(--muted)]">
        <span className="font-semibold text-[var(--text)]">你</span>
        <span>{clock(message.created_at)}</span>
      </div>
      <div className="whitespace-pre-wrap rounded-xl rounded-tr-sm bg-[var(--accent)] px-3 py-2 text-[14px] leading-[1.65] [overflow-wrap:anywhere]">
        {renderMentions(message.body)}
      </div>
    </div>
  )
}

function Reply({ message }: { message: MessageItem }) {
  if (message.actor === Actor.User) return <UserBubble message={message} />
  const profile = TEAM[message.actor]
  return (
    <div className="flex items-start gap-2.5">
      <Avatar name={profile.name} color={profile.color} size={29} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2 text-xs text-[var(--muted)]">
          <span className="text-sm font-semibold text-[var(--text)]">{profile.name}</span>
          <span>{profile.role}</span>
          <span>{clock(message.created_at)}</span>
        </div>
        <p className="mt-1 whitespace-pre-wrap text-[14px] leading-[1.7] [overflow-wrap:anywhere]">
          {renderMentions(message.body)}
        </p>
      </div>
    </div>
  )
}

export function Workspace({ projectId, projectName }: { projectId: string; projectName: string }) {
  const [state, setState] = useState<ProjectState | null>(null)
  const [events, setEvents] = useState<EventItem[]>([])
  const [activeTaskId, setActiveTaskId] = useState<string | null>(null)
  const [inspectedTaskId, setInspectedTaskId] = useState<string | null>(null)
  const [running, setRunning] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [tab, setTab] = useState<'preview' | 'code' | 'system' | 'terminal'>('preview')
  const [previewVersionId, setPreviewVersionId] = useState<string | null>(null)
  const [previewDataEpoch, setPreviewDataEpoch] = useState(0)
  const [consoleErrors, setConsoleErrors] = useState<string[]>([])
  const [historicalFiles, setHistoricalFiles] = useState<{ id: string; files: FileItem[] } | null>(null)
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [input, setInput] = useState('')
  const [mobilePane, setMobilePane] = useState<'chat' | 'work'>('chat')
  const [updatingProject, setUpdatingProject] = useState(false)
  const [mention, setMention] = useState<{ open: boolean; query: string; index: number }>({
    open: false,
    query: '',
    index: 0,
  })
  const [notice, setNotice] = useState<Notice | null>(null)
  const [projectNotice, setProjectNotice] = useState<Notice | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  const versionsDialog = useRef<HTMLDialogElement>(null)
  const publishDialog = useRef<HTMLDialogElement>(null)
  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const esRef = useRef<EventSource | null>(null)
  const loadSeq = useRef(0)
  const submission = useRef(false)
  const chatEndRef = useRef<HTMLDivElement | null>(null)
  const composerRef = useRef<HTMLTextAreaElement | null>(null)

  /** 光标前是否是一个未完成的 @提及 */
  function syncMention(value: string, cursor: number) {
    const before = value.slice(0, cursor)
    const match = /(?:^|\s)@([A-Za-z\u4e00-\u9fa5]*)$/.exec(before)
    if (!match) {
      setMention({ open: false, query: '', index: 0 })
      return
    }
    setMention({ open: true, query: match[1], index: 0 })
  }

  function pickMention(key: AgentRole) {
    const el = composerRef.current
    const cursor = el?.selectionStart ?? input.length
    const head = input.slice(0, cursor).replace(/@[A-Za-z\u4e00-\u9fa5]*$/, `@${TEAM[key].name} `)
    const next = head + input.slice(cursor)
    setInput(next)
    setMention({ open: false, query: '', index: 0 })
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(head.length, head.length)
    })
  }

  function openMemberMenu() {
    const el = composerRef.current
    const cursor = el?.selectionStart ?? input.length
    const before = input.slice(0, cursor)
    const head = /@[A-Za-z\u4e00-\u9fa5]*$/.test(before)
      ? before.replace(/@[A-Za-z\u4e00-\u9fa5]*$/, '@')
      : `${before}${before && !/\s$/.test(before) ? ' ' : ''}@`
    setInput(head + input.slice(cursor))
    setMention({ open: true, query: '', index: 0 })
    requestAnimationFrame(() => {
      el?.focus()
      el?.setSelectionRange(head.length, head.length)
    })
  }

  const load = useCallback(async () => {
    const sequence = ++loadSeq.current
    try {
      const res = await fetch(`/api/projects/${projectId}`, { cache: 'no-store' })
      if (!res.ok) throw new Error(`加载项目失败（${res.status}）`)
      const data = (await res.json()) as ProjectState
      if (sequence === loadSeq.current) {
        setState(data)
        setLoadError(null)
      }
      return data
    } catch (err) {
      if (sequence === loadSeq.current) setLoadError(err instanceof Error ? err.message : String(err))
    }
  }, [projectId])

  const attach = useCallback(
    (taskId: string) => {
      esRef.current?.close()
      setActiveTaskId(taskId)
      // 切任务必须清空实时事件，否则上一任务的步骤会串到新卡片里
      setEvents([])
      const es = new EventSource(`/api/tasks/${taskId}/stream`)
      esRef.current = es
      setRunning(true)

      es.addEventListener('event', (raw) => {
        if (esRef.current !== es) return
        try {
          const item = JSON.parse((raw as MessageEvent).data) as EventItem
          setEvents((prev) => (prev.some((e) => e.id === item.id) ? prev : [...prev, item].sort((a, b) => a.id - b.id)))
        } catch {
          // 忽略单条解析失败，不影响后续事件
        }
      })
      es.addEventListener('state', (raw) => {
        if (esRef.current !== es) return
        const next = (JSON.parse((raw as MessageEvent).data) as { state: TaskItem['state'] }).state
        if (TERMINAL.includes(next)) return
        setState((previous) => previous && {
          ...previous,
          tasks: previous.tasks.map((task) => task.id === taskId ? { ...task, state: next } : task),
        })
      })
      es.addEventListener('end', () => {
        if (esRef.current !== es) return
        es.close()
        esRef.current = null
        setRunning(false)
        void load()
      })
      es.addEventListener('error', () => {
        if (esRef.current !== es || es.readyState !== EventSource.CLOSED) return
        esRef.current = null
        setRunning(false)
        void load()
      })
    },
    [load],
  )

  useEffect(() => {
    void load()
    return () => {
      esRef.current?.close()
      esRef.current = null
      loadSeq.current++
    }
  }, [load])

  // 只跟踪当前最早的活动任务，新的需求继续在服务端排队。
  useEffect(() => {
    if (!state) return
    const active = state.tasks.findLast((t) => !TERMINAL.includes(t.state))
    if (active && active.id !== activeTaskId) {
      attach(active.id)
    }
  }, [state, activeTaskId, attach])

  const hasPendingTasks = state?.tasks.some((task) => !TERMINAL.includes(task.state)) ?? false

  useEffect(() => {
    if (!hasPendingTasks) return
    const timer = setInterval(() => void load(), 5000)
    return () => clearInterval(timer)
  }, [hasPendingTasks, load])

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ block: 'end' })
  }, [state?.events.length, events.length])

  // 只接受来自自己 iframe 的消息（sandbox 下 origin 为 null，只能用 source 判定）
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const frame = iframeRef.current?.contentWindow
      if (!frame || event.source !== frame) return
      const data = event.data as { type?: string; message?: string; line?: number } | null
      if (!data || data.type !== 'preview:error') return
      const text = `${data.message ?? '未知错误'}${data.line ? `（第 ${data.line} 行）` : ''}`
      setConsoleErrors((prev) => [...prev.slice(-19), text])
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  async function submit() {
    const content = input.trim()
    if (!content || submission.current) return
    submission.current = true
    setSubmitting(true)
    setInput('')
    setNotice(null)
    setMention({ open: false, query: '', index: 0 })
    try {
      const res = await fetch(`/api/projects/${projectId}/messages`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ content }),
        signal: AbortSignal.timeout(15_000),
      })
      const data = (await res.json()) as { taskId?: string; error?: { message: string } }
      if (!res.ok || !data.taskId) throw new Error(data.error?.message ?? '提交失败')
      setInspectedTaskId(null)
      await load()
    } catch (err) {
      const text = err instanceof DOMException && err.name === 'TimeoutError'
        ? '提交等待超时，已刷新任务列表。'
        : err instanceof Error ? err.message : String(err)
      setNotice({ kind: 'error', text })
      if (err instanceof DOMException && err.name === 'TimeoutError') void load()
      setInput((current) => current || content)
    } finally {
      submission.current = false
      setSubmitting(false)
    }
  }

  async function stop() {
    if (!activeTaskId) return
    try {
      const res = await fetch(`/api/tasks/${activeTaskId}/stop`, { method: 'POST' })
      if (!res.ok) throw new Error('中断失败')
      await load()
    } catch (error) {
      setNotice({ kind: 'error', text: error instanceof Error ? error.message : '中断失败' })
    }
  }

  async function changePublication(method: 'POST' | 'DELETE') {
    if (updatingProject) return
    setUpdatingProject(true)
    setProjectNotice(null)
    const failure = method === 'POST' ? '发布失败' : '撤销发布失败'
    try {
      const res = await fetch(`/api/projects/${projectId}/publish`, { method })
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: { message: string } } | null
        throw new Error(data?.error?.message ?? failure)
      }
      await load()
      if (method === 'POST' && publishedVersion) {
        setProjectNotice({ kind: 'ok', text: '发布已更新。' })
      }
    } catch (error) {
      setProjectNotice({ kind: 'error', text: error instanceof Error ? error.message : failure })
    } finally {
      setUpdatingProject(false)
    }
  }

  async function switchVersion(version: VersionItem) {
    if (updatingProject) return
    setUpdatingProject(true)
    setProjectNotice(null)
    try {
      const res = await fetch(`/api/projects/${projectId}/versions/${version.id}/revert`, { method: 'POST' })
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: { message: string } } | null
        throw new Error(data?.error?.message ?? '版本切换失败')
      }
      if (!await load()) {
        setProjectNotice({ kind: 'error', text: '版本已切换，请刷新页面查看。' })
        return
      }
      viewVersion(null)
      setNotice({ kind: 'ok', text: `当前版本已切换到 v${version.seq}。` })
    } catch (error) {
      setProjectNotice({ kind: 'error', text: error instanceof Error ? error.message : '版本切换失败' })
    } finally {
      setUpdatingProject(false)
    }
  }

  function viewVersion(versionId: string | null) {
    setPreviewVersionId(versionId)
    setTab('preview')
    setMobilePane('work')
    versionsDialog.current?.close()
  }

  const publishedUrl = state?.publishedUrl
  const currentVersion = state?.versions.find((v) => v.id === state.project.current_version_id) ?? null
  const publishedVersion = state?.versions.find((v) => v.id === state.project.published_version_id) ?? null
  const previewVersion = previewVersionId
    ? (state?.versions.find((v) => v.id === previewVersionId) ?? null)
    : currentVersion
  const isPreviewCurrent = !previewVersionId || previewVersionId === state?.project.current_version_id
  const historyId = isPreviewCurrent ? null : previewVersionId
  const renderedVersionId = previewVersion?.id
  useEffect(() => {
    setConsoleErrors([])
  }, [renderedVersionId])

  useEffect(() => {
    if (!historyId || tab !== 'code') return
    const controller = new AbortController()
    setHistoryError(null)
    void fetch(`/api/projects/${projectId}/versions/${historyId}`, { cache: 'no-store', signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error('历史源码加载失败')
        const data = (await res.json()) as { files: FileItem[] }
        if (!controller.signal.aborted) setHistoricalFiles({ id: historyId, files: data.files })
      })
      .catch(() => {
        if (!controller.signal.aborted) setHistoryError(historyId)
      })
    return () => controller.abort()
  }, [historyId, projectId, tab])
  const activeTask = state?.tasks.find((t) => t.id === activeTaskId) ?? null
  const activeState = activeTask?.state ?? null
  const showProgress = running || (activeState && !TERMINAL.includes(activeState))
  const pendingCount = state?.tasks.filter((task) => task.state === TaskState.Queued && task.id !== activeTaskId).length ?? 0

  const timeline = useMemo(() => {
    const byId = new Map([...(state?.events ?? []), ...events].map((event) => [event.id, event]))
    return [...byId.values()].sort((left, right) => left.id - right.id)
  }, [events, state?.events])
  const groupedEvents = useMemo(() => {
    const grouped = new Map<string, EventItem[]>()
    for (const event of timeline) {
      if (event.task_id && !isMessage(event)) {
        const group = grouped.get(event.task_id)
        if (group) group.push(event)
        else grouped.set(event.task_id, [event])
      }
    }
    return grouped
  }, [timeline])
  const latestTask = activeTask && !TERMINAL.includes(activeTask.state) ? activeTask : state?.tasks[0]
  const inspectedTask = state?.tasks.find((task) => task.id === inspectedTaskId) ?? latestTask
  const inspectionOpen = tab === 'system' || tab === 'terminal'
  const inspectedEvents = inspectedTask ? groupedEvents.get(inspectedTask.id) ?? [] : []
  const messages = useMemo(() => timeline.filter(isMessage), [timeline])

  const turns = useMemo<Turn[]>(() => {
    const byTask = new Map<string, Turn>()
    const list: Turn[] = []
    const tasks = new Map(state?.tasks.map((task) => [task.id, task]))
    for (const message of messages) {
      const task = message.task_id ? tasks.get(message.task_id) : undefined
      let turn = task ? byTask.get(task.id) : undefined
      if (!turn) {
        turn = { key: task ? `turn-${task.id}` : `message-${message.id}`, task: task ?? null, user: null, replies: [] }
        if (task) byTask.set(task.id, turn)
        list.push(turn)
      }
      if (message.actor === Actor.User) turn.user = message
      else turn.replies.push(message)
    }
    return list
  }, [messages, state?.tasks])
  const publishAction = !publishedVersion ? '发布' : publishedVersion.id === currentVersion?.id ? '重新发布' : '更新至'
  const name = state?.project.name ?? projectName
  const renderNotice = (message: Notice | null) => message ? (
    <p role={message.kind === 'error' ? 'alert' : 'status'} className={`mb-2 rounded-lg px-3 py-2 text-sm ${message.kind === 'error'
      ? 'bg-[var(--danger-surface)] text-[var(--danger)]'
      : 'bg-[var(--accent)] text-[var(--ok)]'}`}>
      {message.text}
    </p>
  ) : null

  return (
    <div className="workspace-shell">
      <header className="ws-header">
        <div className="flex min-w-0 items-center gap-2.5">
          <Link href="/projects" aria-label="返回应用列表" title="返回应用列表" className="brand rounded-lg">
            <BrandMark />
          </Link>
          <h1 title={name} className="truncate text-[15px] font-semibold sm:text-base">{name}</h1>
          {state?.provider.kind === 'mock' ? (
            <span className="hidden shrink-0 rounded-md bg-[var(--bg)] px-2 py-1 text-xs text-[var(--muted)] sm:inline">
              模拟模式
            </span>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            className="ui-button"
            aria-haspopup="dialog"
            onClick={() => { setProjectNotice(null); versionsDialog.current?.showModal() }}
          >
            版本{currentVersion ? <span className="mono hidden text-xs text-[var(--muted)] sm:inline">v{currentVersion.seq}</span> : null}
          </button>
          <button
            type="button"
            className="ui-button ui-primary"
            aria-haspopup="dialog"
            onClick={() => { setProjectNotice(null); publishDialog.current?.showModal() }}
          >
            {publishedVersion ? <span className="status-dot" aria-hidden="true" /> : null}发布
          </button>
          <details className="relative">
            <summary className="ui-button ui-icon ui-quiet" aria-label="项目详情">⋯</summary>
            <div className="popover-surface absolute right-0 top-full mt-2 w-64 max-w-[calc(100vw-24px)] p-2">
              {state ? (
                <dl className="space-y-2 border-b border-[var(--line)] p-2 text-xs leading-relaxed">
                  <div>
                    <dt className="font-semibold">模型</dt>
                    <dd className="break-words text-[var(--muted)]">{state.provider.kind === 'mock' ? '模拟模式' : state.provider.name}</dd>
                  </div>
                  <div>
                    <dt className="font-semibold">沙箱 · {state.sandbox.kind}</dt>
                    <dd className="text-[var(--muted)]">{state.sandbox.notes}</dd>
                  </div>
                </dl>
              ) : null}
              <DeleteProjectButton
                projectId={projectId}
                projectName={name}
                onDataDeleted={() => {
                  setPreviewDataEpoch((epoch) => epoch + 1)
                  setConsoleErrors([])
                  setNotice({ kind: 'ok', text: '已清空预览和发布的应用数据。' })
                }}
              />
              <DeleteProjectButton projectId={projectId} projectName={name} fromWorkspace />
            </div>
          </details>
        </div>
      </header>

      {loadError ? (
        <p role="alert" className="bg-[var(--danger-surface)] px-4 py-2 text-sm text-[var(--danger)]">{loadError}</p>
      ) : null}

      <div className="ws-switch" role="group" aria-label="切换工作台区域">
        <button type="button" className="ws-tab" aria-pressed={mobilePane === 'chat'} onClick={() => setMobilePane('chat')}>
          对话
        </button>
        <button type="button" className="ws-tab" aria-pressed={mobilePane === 'work'} onClick={() => setMobilePane('work')}>
          预览与工具
        </button>
      </div>

      <div className="ws-body" data-pane={mobilePane}>
        <aside className="ws-chat" aria-label="对话">
          <div className="ws-chat-bar" data-active={Boolean(showProgress || pendingCount)}>
            <h2 className="hidden text-sm font-semibold min-[761px]:block">对话</h2>
            <div className="flex min-w-0 items-center gap-2">
              {pendingCount > 0 ? <span className="shrink-0 text-xs text-[var(--muted)]">{pendingCount} 条排队</span> : null}
              {showProgress ? (
                <>
                  <span role="status" className="status-pill">
                    <span className="status-dot motion-safe:animate-pulse" aria-hidden="true" />
                    {activeState ? STATE_LABEL[activeState] : '处理中'}
                  </span>
                  <button type="button" onClick={stop} className="ui-button ui-quiet min-h-8 text-[var(--danger)]">
                    中断
                  </button>
                </>
              ) : null}
            </div>
          </div>

          <div className="ws-chat-scroll space-y-7">
            {state && messages.length === 0 ? (
              <div className="mt-5 rounded-xl border border-dashed border-[var(--line)] px-4 py-5">
                <h3 className="text-sm font-semibold">发出第一条需求</h3>
                <button
                  type="button"
                  onClick={() => {
                    setInput('做一个番茄钟，支持开始、暂停和重置。')
                    composerRef.current?.focus()
                  }}
                  className="mt-2 text-left text-sm leading-relaxed text-[var(--primary)] hover:underline"
                >
                  试试「做一个番茄钟，支持开始、暂停和重置。」 <span aria-hidden="true">↗</span>
                </button>
              </div>
            ) : null}

            {turns.map((turn) => {
              const taskEvents = turn.task ? groupedEvents.get(turn.task.id) ?? [] : []
              const outcome = taskEvents.findLast((event) =>
                event.type === EventType.TaskError || event.type === EventType.TaskStopped
              )
              const firstStep = taskEvents.find(isCollaborationStep)?.id ?? Infinity
              const firstReplyAfterStep = turn.replies.findIndex((reply) => reply.id > firstStep)
              const beforeCount = firstReplyAfterStep === -1 ? turn.replies.length : firstReplyAfterStep
              return (
                <div key={turn.key} className="space-y-4">
                  {turn.user ? <UserBubble message={turn.user} /> : null}
                  {turn.replies.slice(0, beforeCount).map((reply) => <Reply key={reply.id} message={reply} />)}
                  {turn.task ? <StepCard task={turn.task} events={taskEvents} onViewVersion={viewVersion} /> : null}
                  {outcome?.title ? (
                    <p role="status" className="rounded-lg bg-[var(--warning-surface)] px-3 py-2 text-sm text-[var(--warn)]">
                      {outcome.title}
                    </p>
                  ) : null}
                  {turn.replies.slice(beforeCount).map((reply) => <Reply key={reply.id} message={reply} />)}
                </div>
              )
            })}
            <div ref={chatEndRef} />
          </div>

          <div className="ws-composer">
            {historyId ? (
              <p className="mb-2 text-xs leading-relaxed text-[var(--warn)]">
                正在查看 v{previewVersion?.seq}，新需求将应用到当前版本。
              </p>
            ) : null}
            {renderNotice(notice)}
            <div className="draft">
              {mention.open ? <MentionMenu query={mention.query} activeIndex={mention.index} onPick={pickMention} /> : null}
              <textarea
                ref={composerRef}
                aria-label="对话输入"
                value={input}
                onChange={(e) => {
                  setInput(e.target.value)
                  syncMention(e.target.value, e.target.selectionStart ?? e.target.value.length)
                }}
                onClick={(e) => syncMention(input, e.currentTarget.selectionStart ?? input.length)}
                onBlur={() => setMention({ open: false, query: '', index: 0 })}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return
                  if (mention.open) {
                    const members = matchingMembers(mention.query)
                    if (e.key === 'ArrowDown') {
                      e.preventDefault()
                      setMention((m) => ({ ...m, index: Math.min(m.index + 1, Math.max(members.length - 1, 0)) }))
                      return
                    }
                    if (e.key === 'ArrowUp') {
                      e.preventDefault()
                      setMention((m) => ({ ...m, index: Math.max(m.index - 1, 0) }))
                      return
                    }
                    if ((e.key === 'Enter' || e.key === 'Tab') && members[mention.index]) {
                      e.preventDefault()
                      pickMention(members[mention.index])
                      return
                    }
                    if (e.key === 'Escape') {
                      e.preventDefault()
                      setMention({ open: false, query: '', index: 0 })
                      return
                    }
                  }
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    void submit()
                  }
                }}
                rows={2}
                maxLength={6000}
                placeholder={showProgress ? '输入新需求，将在当前任务之后处理' : '描述需求，或输入 @ 选择成员'}
                className="draft-input max-h-40 min-h-16 px-3 pt-2.5 text-[14px] leading-relaxed"
              />
              <div className="flex items-center justify-between gap-2 px-2 pb-2">
                <button
                  type="button"
                  aria-label="选择团队成员"
                  aria-expanded={mention.open}
                  title="选择团队成员"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={openMemberMenu}
                  className="ui-button ui-icon ui-quiet text-base"
                >
                  @
                </button>
                <button type="button" onClick={submit} disabled={submitting || !input.trim()} className="ui-button ui-primary">
                  {submitting ? '发送中…' : '发送'}
                  {!submitting ? <span aria-hidden="true">↑</span> : null}
                </button>
              </div>
            </div>
          </div>
        </aside>

        <main className="ws-main" aria-label="预览与工具">
          <div className="work-surface">
            <div className="ws-tool-bar">
              <nav className="ws-tabs" aria-label="工具栏">
                {([
                  ['preview', '预览'],
                  ['code', '代码'],
                  ['system', '系统日志'],
                  ['terminal', '终端'],
                ] as const).map(([key, label]) => (
                  <button type="button" key={key} className="ws-tab" aria-pressed={tab === key} onClick={() => setTab(key)}>
                    {label}
                  </button>
                ))}
              </nav>
              {inspectionOpen && state?.tasks.length ? (
                <select
                  aria-label="选择任务"
                  value={inspectedTaskId ?? ''}
                  onChange={(event) => setInspectedTaskId(event.target.value || null)}
                  className="ui-field max-w-full truncate py-1 text-xs sm:max-w-52"
                >
                  <option value="">跟随当前任务{latestTask ? ` #${latestTask.order_index}` : ''}</option>
                  {turns.flatMap((turn) => turn.task ? (
                    <option key={turn.task.id} value={turn.task.id}>
                      {[`任务 #${turn.task.order_index}`, turn.user?.body.trim().slice(0, 24)].filter(Boolean).join(' · ')}
                    </option>
                  ) : [])}
                </select>
              ) : null}
              {historyId && tab === 'code' ? (
                <button type="button" onClick={() => setPreviewVersionId(null)} className="ui-button ui-quiet min-h-8">
                  回到当前版本
                </button>
              ) : null}
            </div>

            <div className="min-h-0 flex-1">
              {tab === 'preview' ? (
                <PreviewPanel
                  key={previewDataEpoch}
                  projectId={projectId}
                  versionId={previewVersion?.id ?? null}
                  versionSeq={previewVersion?.seq ?? null}
                  isCurrent={isPreviewCurrent}
                  iframeRef={iframeRef}
                  errors={consoleErrors}
                  onClearErrors={() => setConsoleErrors([])}
                  onReturnCurrent={() => setPreviewVersionId(null)}
                  building={Boolean(showProgress)}
                />
              ) : null}
              {tab === 'code' ? (
                historyId && historicalFiles?.id !== historyId
                  ? <p className="p-4 text-sm text-[var(--muted)]">{historyError === historyId ? '历史源码加载失败' : '正在加载历史源码…'}</p>
                  : <CodePanel key={renderedVersionId} files={historyId ? historicalFiles?.files ?? [] : state?.files ?? []} />
              ) : null}
              {tab === 'system' ? <SystemLogPanel events={inspectedEvents} task={inspectedTask} /> : null}
              {tab === 'terminal' ? (
                <TerminalPanel key={inspectedTask?.id} projectId={projectId} task={inspectedTask} />
              ) : null}
            </div>
          </div>
        </main>
      </div>

      <dialog
        ref={versionsDialog}
        className="ws-drawer"
        aria-labelledby="version-heading"
        onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close() }}
      >
        <header className="drawer-header">
          <h2 id="version-heading" className="text-lg font-semibold">版本历史</h2>
          <button type="button" aria-label="关闭版本历史" onClick={() => versionsDialog.current?.close()} className="ui-button ui-icon ui-quiet text-lg">×</button>
        </header>
        <div className="p-4">
          {renderNotice(projectNotice)}
          {state?.versions.length === 0 ? <p className="text-sm text-[var(--muted)]">应用生成后，版本会出现在这里。</p> : null}
          <ul className="space-y-3">
            {state?.versions.map((version) => {
              const isCurrent = version.id === currentVersion?.id
              const isOlder = currentVersion && version.seq < currentVersion.seq
              const isPublished = version.id === publishedVersion?.id
              const isPreviewing = version.id === previewVersion?.id
              return (
                <li key={version.id} className={`reader-card ${isPreviewing ? 'border-[#88a898]' : ''}`}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="mono font-semibold">v{version.seq}</span>
                    {isCurrent ? <span className="status-pill">当前</span> : null}
                    {isPublished ? <span className="status-pill">已发布</span> : null}
                  </div>
                  {version.label ? <p className="mt-2 break-words text-sm leading-relaxed">{version.label}</p> : null}
                  {version.note ? <p className="mt-1 break-words text-xs leading-relaxed text-[var(--muted)]">{version.note}</p> : null}
                  <div className="mt-3 flex items-center gap-2">
                    <button type="button" onClick={() => viewVersion(version.id)} className="ui-button min-h-8">
                      预览
                    </button>
                    {!isCurrent ? (
                      <button
                        type="button"
                        onClick={() => switchVersion(version)}
                        disabled={updatingProject || Boolean(showProgress) || pendingCount > 0}
                        className="ui-button ui-quiet min-h-8"
                      >
                        {updatingProject ? '处理中…' : isOlder ? '回滚到此' : '切换到此'}
                      </button>
                    ) : null}
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      </dialog>

      <dialog
        ref={publishDialog}
        className="ws-drawer"
        aria-labelledby="publish-heading"
        onClick={(event) => { if (event.target === event.currentTarget) event.currentTarget.close() }}
      >
        <header className="drawer-header">
          <h2 id="publish-heading" className="text-lg font-semibold">发布</h2>
          <button type="button" aria-label="关闭发布" onClick={() => publishDialog.current?.close()} className="ui-button ui-icon ui-quiet text-lg">×</button>
        </header>
        <div className="space-y-3 p-4">
          {renderNotice(projectNotice)}
          <div className="reader-card space-y-3">
            <div className="flex items-center justify-between gap-2 text-sm">
              <span role="status" className="font-semibold">{publishedVersion ? '已发布' : '未发布'}</span>
              {publishedVersion ? <span className="status-pill mono">v{publishedVersion.seq}</span> : null}
            </div>
            {publishedVersion ? (
              publishedUrl ? (
                <a href={publishedUrl} target="_blank" rel="noreferrer" className="block break-all rounded-lg bg-[var(--accent)] p-3 text-sm text-[var(--primary)] hover:underline">
                  {publishedUrl}<span aria-hidden="true"> ↗</span>
                </a>
              ) : <p className="text-sm text-[var(--warn)]">无法生成发布链接，请检查 PUBLISH_HOST 配置。</p>
            ) : (
              <p className="text-sm leading-relaxed text-[var(--muted)]">
                {currentVersion ? '发布后，拿到链接的人可以打开应用。' : '生成首个版本后即可发布。'}
              </p>
            )}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => changePublication('POST')}
                disabled={!currentVersion || updatingProject}
                className="ui-button ui-primary"
              >
                {updatingProject ? '处理中…' : `${publishAction}${currentVersion ? ` v${currentVersion.seq}` : '当前版本'}`}
              </button>
              {publishedVersion ? (
                <button type="button" onClick={() => changePublication('DELETE')} disabled={updatingProject} className="ui-button">
                  撤销发布
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </dialog>
    </div>
  )
}

'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
  type SandboxInfo,
  type TaskItem,
} from './types'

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
    <div className="flex justify-end">
      <div className="max-w-[85%] rounded-2xl rounded-tr-sm bg-[var(--primary)]/20 px-3.5 py-2 text-[13px] leading-relaxed text-white/90">
        {renderMentions(message.body)}
        <div className="mt-1 text-right text-[10px] text-white/45">你 · {clock(message.created_at)}</div>
      </div>
    </div>
  )
}

function Reply({ message }: { message: MessageItem }) {
  if (message.actor === Actor.User) return <UserBubble message={message} />
  const profile = TEAM[message.actor]
  return (
    <div className="flex gap-2.5">
      <Avatar name={profile.name} color={profile.color} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-1.5">
          <span className="text-[12px] font-medium text-white/85">{profile.name}</span>
          <span className="text-[11px] text-white/25">·</span>
          <span className="text-[11px] text-white/40">{profile.role}</span>
          <span className="ml-1 text-[10px] text-white/20">{clock(message.created_at)}</span>
        </div>
        <p className="mt-1 whitespace-pre-wrap text-[13px] leading-relaxed text-white/80">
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
  const [consoleErrors, setConsoleErrors] = useState<string[]>([])
  const [historicalFiles, setHistoricalFiles] = useState<{ id: string; files: FileItem[] } | null>(null)
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [input, setInput] = useState('')
  const [railOpen, setRailOpen] = useState(false)
  const [mention, setMention] = useState<{ open: boolean; query: string; index: number }>({
    open: false,
    query: '',
    index: 0,
  })
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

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

  async function publish() {
    setNotice(null)
    const res = await fetch(`/api/projects/${projectId}/publish`, { method: 'POST' })
    const data = (await res.json()) as { url?: string; error?: { message: string } }
    if (!res.ok || !data.url) {
      setNotice({ kind: 'error', text: data.error?.message ?? '发布失败' })
      return
    }
    setNotice({ kind: 'ok', text: '已发布，链接可以直接给别人打开' })
    await load()
  }

  async function unpublish() {
    await fetch(`/api/projects/${projectId}/publish`, { method: 'DELETE' })
    setNotice({ kind: 'ok', text: '已撤销发布' })
    await load()
  }

  async function revert(versionId: string) {
    setNotice(null)
    const res = await fetch(`/api/projects/${projectId}/versions/${versionId}/revert`, { method: 'POST' })
    if (!res.ok) {
      const data = (await res.json().catch(() => null)) as { error?: { message: string } } | null
      setNotice({ kind: 'error', text: data?.error?.message ?? '回滚失败' })
      return
    }
    setPreviewVersionId(null)
    setNotice({ kind: 'ok', text: '已按该版本内容创建一个新版本（历史本身不被改写）' })
    await load()
  }

  const publishedUrl = state?.publishedUrl
  const currentVersion = state?.versions.find((v) => v.id === state.project.current_version_id) ?? null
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
  const sandbox: SandboxInfo = state?.sandbox ?? {
    kind: 'jail',
    label: '受限子进程',
    kernelIsolated: false,
    notes: '正在探测沙箱能力',
  }

  return (
    <div className="flex h-screen flex-col overflow-hidden">
      <header className="flex h-14 shrink-0 items-center gap-3 border-b border-white/5 px-4">
        <Link href="/" className="text-sm text-[var(--muted)] transition hover:text-white">
          ← 应用列表
        </Link>
        <span className="h-4 w-px bg-white/10" />
        <span className="max-w-[240px] truncate text-sm font-medium">{state?.project.name ?? projectName}</span>
        {state ? (
          <span className="rounded-full border border-white/10 px-2 py-0.5 text-[11px] text-[var(--muted)]">
            {state.provider.kind === 'mock' ? 'mock 模型（未配置 LLM_*）' : state.provider.name}
          </span>
        ) : null}
        {currentVersion ? (
          <span className="rounded-full bg-white/5 px-2 py-0.5 text-[11px] text-white/60">当前 v{currentVersion.seq}</span>
        ) : null}
        <span
          title={sandbox.notes}
          className={`hidden rounded-full px-2 py-0.5 text-[11px] sm:inline ${
            sandbox.kernelIsolated ? 'bg-[var(--ok)]/15 text-[var(--ok)]' : 'bg-[var(--warn)]/15 text-[var(--warn)]'
          }`}
        >
          沙箱 {sandbox.kind}
        </span>
        <span className="flex-1" />
        <button
          onClick={() => setRailOpen((v) => !v)}
          className="ws-rail-toggle items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1 text-[11px] text-white/70"
        >
          版本与发布
        </button>
        {showProgress && activeState ? (
          <span className="flex items-center gap-1.5 rounded-full bg-[var(--primary)]/15 px-2.5 py-1 text-[11px] text-[#a8c0ff]">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--primary)]" />
            {STATE_LABEL[activeState]}
          </span>
        ) : null}
        {showProgress ? (
          <button
            onClick={stop}
            className="rounded-lg border border-white/10 px-2.5 py-1 text-[11px] text-white/70 transition hover:border-[var(--danger)]/50 hover:text-[var(--danger)]"
          >
            中断
          </button>
        ) : null}
      </header>

      {loadError ? (
        <div className="border-b border-[var(--danger)]/30 bg-[var(--danger)]/10 px-4 py-2 text-xs text-[var(--danger)]">
          {loadError}
        </div>
      ) : null}

      <div className="ws-body">
        {/* 左：对话 */}
        <aside className="ws-chat">
          <div className="flex items-center justify-between border-b border-white/5 px-4 py-2 text-[11px] text-[var(--muted)]">
            <span>对话</span>
            <span>{pendingCount > 0 ? `${pendingCount} 条排队` : `${messages.length} 条`}</span>
          </div>

          <div className="min-h-0 flex-1 space-y-3 overflow-auto px-4 py-4">
            {state && messages.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/10 p-4 text-xs leading-relaxed text-[var(--muted)]">
                试一句：做一个番茄钟，25 分钟倒计时，可以开始和暂停。
                <br />
                生成后可以直接说「把主色改成深蓝」，只有样式文件会被改动。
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
                <div key={turn.key} className="space-y-3">
                  {turn.user ? <UserBubble message={turn.user} /> : null}
                  {turn.replies.slice(0, beforeCount).map((reply) => <Reply key={reply.id} message={reply} />)}
                  {turn.task ? (
                    <StepCard
                      task={turn.task}
                      events={taskEvents}
                      onViewVersion={(versionId) => {
                        setPreviewVersionId(versionId)
                        setTab('preview')
                      }}
                    />
                  ) : null}
                  {outcome?.title ? (
                    <p role="status" className="px-2 text-[12px] text-[var(--muted)]">{outcome.title}</p>
                  ) : null}
                  {turn.replies.slice(beforeCount).map((reply) => <Reply key={reply.id} message={reply} />)}
                </div>
              )
            })}

            <div ref={chatEndRef} />
          </div>

          <div className="shrink-0 border-t border-white/5 p-3">
            {historyId ? (
              <p className="mb-2 text-[11px] text-[var(--warn)]">
                正在查看 v{previewVersion?.seq}，新需求将应用到当前版本。
              </p>
            ) : null}
            {notice ? (
              <p
                className={`mb-2 text-[11px] ${notice.kind === 'ok' ? 'text-[var(--ok)]' : 'text-[var(--danger)]'}`}
              >
                {notice.text}
              </p>
            ) : null}
            <div className="relative flex items-end gap-2">
              <button
                type="button"
                aria-label="选择团队成员"
                title="选择团队成员"
                onMouseDown={(event) => event.preventDefault()}
                onClick={openMemberMenu}
                className="h-9 w-9 shrink-0 rounded-lg border border-white/10 text-sm text-white/65 hover:bg-white/10"
              >
                @
              </button>
              {mention.open ? (
                <MentionMenu
                  query={mention.query}
                  activeIndex={mention.index}
                  onPick={pickMention}
                  anchor={composerRef}
                />
              ) : null}
              <textarea
                ref={composerRef}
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
                placeholder={running ? '当前任务还在跑，新需求会排队' : '描述你想改什么… 输入 @ 指定成员'}
                className="min-h-[52px] flex-1 resize-none rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-[13px] leading-relaxed outline-none placeholder:text-white/25 focus:border-[var(--primary)]"
              />
              <button
                onClick={submit}
                disabled={submitting || !input.trim()}
                className="h-[52px] shrink-0 rounded-xl bg-[var(--primary)] px-4 text-[13px] font-medium text-white transition hover:brightness-110 disabled:opacity-40"
              >
                {submitting ? '发送中…' : '发送'}
              </button>
            </div>
          </div>
        </aside>

        {/* 中：预览 / 代码 / 系统日志 / 终端 */}
        <main className="ws-main">
          <div className="ws-tabs">
            {(
              [
                ['preview', '预览'],
                ['code', '代码'],
                ['system', '系统日志'],
                ['terminal', '终端'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setTab(key)}
                className={`rounded-lg px-3 py-1.5 text-[12px] transition ${
                  tab === key ? 'bg-white/10 text-white' : 'text-[var(--muted)] hover:text-white/70'
                }`}
              >
                {label}
              </button>
            ))}
            <span className="flex-1" />
            {inspectionOpen && state?.tasks.length ? (
              <select
                aria-label="选择任务"
                value={inspectedTaskId ?? ''}
                onChange={(event) => setInspectedTaskId(event.target.value || null)}
                className="min-w-0 max-w-48 truncate rounded-lg border border-white/10 bg-[var(--surface)] px-2 py-1 text-[11px] text-white/70"
              >
                <option value="">跟随当前任务{latestTask ? ` #${latestTask.order_index}` : ''}</option>
                {turns.flatMap((turn) => turn.task ? (
                  <option key={turn.task.id} value={turn.task.id}>
                    {[`任务 #${turn.task.order_index}`, turn.user?.body.trim().slice(0, 24)].filter(Boolean).join(' · ')}
                  </option>
                ) : [])}
              </select>
            ) : null}
            {historyId && (tab === 'preview' || tab === 'code') ? (
              <button
                onClick={() => setPreviewVersionId(null)}
                className="text-[11px] text-[var(--muted)] transition hover:text-white/70"
              >
                回到当前版本
              </button>
            ) : null}
          </div>

          <div className="min-h-0 flex-1">
            {tab === 'preview' ? (
              <PreviewPanel
                projectId={projectId}
                versionId={previewVersion?.id ?? null}
                versionSeq={previewVersion?.seq ?? null}
                isCurrent={isPreviewCurrent}
                iframeRef={iframeRef}
                errors={consoleErrors}
                onClearErrors={() => setConsoleErrors([])}
              />
            ) : null}
            {tab === 'code' ? (
              historyId && historicalFiles?.id !== historyId
                ? <p className="p-4 text-xs text-[var(--muted)]">{historyError === historyId ? '历史源码加载失败' : '正在加载历史源码…'}</p>
                : <CodePanel key={renderedVersionId} files={historyId ? historicalFiles?.files ?? [] : state?.files ?? []} />
            ) : null}
            {tab === 'system' ? <SystemLogPanel events={inspectedEvents} task={inspectedTask} /> : null}
            {tab === 'terminal' ? (
              <TerminalPanel key={inspectedTask?.id} projectId={projectId} task={inspectedTask} />
            ) : null}
          </div>
        </main>

        {/* 右：版本与发布 */}
        <aside className="ws-rail" data-open={railOpen}>
          <div className="border-b border-white/5 px-4 py-2 text-[11px] text-[var(--muted)]">
            版本（{state?.versions.length ?? 0}）
          </div>

          <div className="min-h-0 flex-1 overflow-auto p-3">
            {state && state.versions.length === 0 ? (
              <p className="rounded-xl border border-dashed border-white/10 p-3 text-[11px] text-[var(--muted)]">
                还没有版本。一次任务成功构建并完成校验后才会产生版本。
              </p>
            ) : null}

            <ul className="space-y-2">
              {state?.versions.map((version) => {
                const isCurrent = version.id === state.project.current_version_id
                const isPublished = version.id === state.project.published_version_id
                const isPreviewing = previewVersion?.id === version.id
                return (
                  <li
                    key={version.id}
                    className={`rounded-xl border p-3 transition ${
                      isPreviewing ? 'border-[var(--primary)]/50 bg-[var(--primary)]/[0.07]' : 'border-white/8 bg-white/[0.02]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5">
                      <span className="mono text-[12px] text-white/80">v{version.seq}</span>
                      {isCurrent ? (
                        <span className="rounded bg-[var(--primary)]/20 px-1.5 py-0.5 text-[10px] text-[#a8c0ff]">当前</span>
                      ) : null}
                      {isPublished ? (
                        <span className="rounded bg-[var(--ok)]/15 px-1.5 py-0.5 text-[10px] text-[var(--ok)]">已发布</span>
                      ) : null}
                    </div>
                    <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-white/60">{version.label}</p>
                    {version.note ? (
                      <p className="mt-1 line-clamp-2 text-[10px] leading-relaxed text-white/30">{version.note}</p>
                    ) : null}
                    <div className="mt-2 flex items-center gap-2">
                      <button
                        onClick={() => {
                          setPreviewVersionId(version.id)
                          setTab('preview')
                        }}
                        className="rounded-md border border-white/10 px-2 py-0.5 text-[10px] text-white/70 transition hover:border-white/25"
                      >
                        预览
                      </button>
                      {!isCurrent ? (
                        <button
                          onClick={() => revert(version.id)}
                          disabled={Boolean(showProgress) || pendingCount > 0}
                          className="rounded-md border border-white/10 px-2 py-0.5 text-[10px] text-white/70 transition hover:border-white/25 disabled:opacity-40"
                        >
                          回滚到此
                        </button>
                      ) : null}
                    </div>
                  </li>
                )
              })}
            </ul>
          </div>

          <div className="shrink-0 space-y-2 border-t border-white/5 p-3">
            <div className="text-[11px] text-[var(--muted)]">发布</div>
            {state?.project.published_version_id ? (
              <>
                {publishedUrl ? (
                  <>
                    <p className="break-all text-[11px] leading-relaxed text-[var(--ok)]">{publishedUrl}</p>
                    <a
                      href={publishedUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="block text-center text-[11px] text-[var(--primary)] underline"
                    >
                      打开已发布应用
                    </a>
                  </>
                ) : (
                  <p className="text-[11px] text-[var(--warn)]">无法生成发布链接，请检查 PUBLISH_HOST 配置。</p>
                )}
                <div className="flex gap-2">
                  <button
                    onClick={publish}
                    className="flex-1 rounded-lg bg-[var(--primary)]/90 px-2 py-1.5 text-[11px] text-white transition hover:brightness-110"
                  >
                    更新发布
                  </button>
                  <button
                    onClick={unpublish}
                    className="rounded-lg border border-white/10 px-2 py-1.5 text-[11px] text-white/60 transition hover:border-white/25"
                  >
                    撤销
                  </button>
                </div>
              </>
            ) : (
              <button
                onClick={publish}
                disabled={!currentVersion}
                className="w-full rounded-lg bg-[var(--primary)] px-2 py-1.5 text-[11px] text-white transition hover:brightness-110 disabled:opacity-40"
              >
                发布当前版本
              </button>
            )}
            <p className="text-[10px] leading-relaxed text-white/25">
              发布页是壳 + srcdoc sandbox，公开可读、无需注册；应用之间互相隔离。
            </p>
            <div className="flex justify-end border-t border-white/5 pt-2">
              <DeleteProjectButton projectId={projectId} projectName={state?.project.name ?? projectName} fromWorkspace />
            </div>
          </div>
        </aside>
      </div>
    </div>
  )
}

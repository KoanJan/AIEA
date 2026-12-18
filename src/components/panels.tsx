'use client'

import { useEffect, useMemo, useState } from 'react'
import type { RefObject } from 'react'
import { Actor, EventStatus, EventType, type MemberCommandEntry } from '@/lib/event-types'
import { TEAM } from '@/lib/agents/team'
import { TERMINAL, type EventItem, type FileItem, type TaskItem } from './types'

export function PreviewPanel(props: {
  projectId: string
  versionId: string | null
  versionSeq: number | null
  isCurrent: boolean
  iframeRef: RefObject<HTMLIFrameElement | null>
  errors: string[]
  onClearErrors: () => void
}) {
  const { projectId, versionId, versionSeq, isCurrent, iframeRef, errors, onClearErrors } = props
  const [nonce, setNonce] = useState(0)
  const src = versionId ? `/api/preview/${projectId}/${versionId}/index.html?v=${versionId}&n=${nonce}` : null

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 border-b border-white/5 px-4 py-2 text-[11px] text-[var(--muted)]">
        <span className="rounded-full bg-white/5 px-2 py-0.5">
          {versionId ? `正在预览 v${versionSeq ?? '?'}` : '无版本'}
        </span>
        {versionId && !isCurrent ? (
          <span className="rounded-full bg-[var(--warn)]/15 px-2 py-0.5 text-[var(--warn)]">历史版本（只读）</span>
        ) : null}
        <span className="hidden sm:inline">sandbox iframe：无 localStorage、无外网请求</span>
        <span className="flex-1" />
        <button
          onClick={() => {
            onClearErrors()
            setNonce((n) => n + 1)
          }}
          className="rounded-lg border border-white/10 px-2.5 py-1 text-[11px] text-white/70 transition hover:border-white/25"
        >
          重新加载
        </button>
      </div>

      <div className="relative min-h-0 flex-1 bg-[#0b1020]">
        {src ? (
          <iframe
            ref={iframeRef}
            key={src}
            src={src}
            title="应用预览"
            sandbox="allow-scripts allow-forms allow-modals"
            className="h-full w-full border-0"
          />
        ) : (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-[var(--muted)]">
            <span>还没有可预览的版本</span>
            <span className="text-xs text-white/30">在左侧写下第一句需求，生成后这里会显示真实产物</span>
          </div>
        )}
      </div>

      <div className="h-24 shrink-0 overflow-auto border-t border-white/5 bg-black/30 px-4 py-2">
        <div className="mb-1 flex items-center justify-between text-[11px] text-[var(--muted)]">
          <span>Console（来自 iframe 的运行时错误回传）</span>
          <span>{errors.length === 0 ? '没有报错' : `${errors.length} 条`}</span>
        </div>
        {errors.length === 0 ? (
          <p className="text-[11px] text-white/20">页面加载与运行过程中没有捕获到错误。</p>
        ) : (
          <ul className="mono space-y-0.5 text-[11px] text-[var(--danger)]">
            {errors.map((error, index) => (
              <li key={index}>{error}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

export function CodePanel({ files }: { files: FileItem[] }) {
  const [selected, setSelected] = useState<string | null>(null)
  const active = useMemo(() => {
    if (files.length === 0) return null
    return files.find((f) => f.path === selected) ?? files[0]
  }, [files, selected])

  useEffect(() => {
    setSelected(null)
  }, [files.length])

  if (files.length === 0) {
    return (
      <div className="flex h-full items-center justify-center text-sm text-[var(--muted)]">
        还没有文件，生成之后这里会显示完整源码
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0">
      <ul className="w-48 shrink-0 overflow-auto border-r border-white/5 py-2 text-[12px]">
        {files.map((file) => (
          <li key={file.path}>
            <button
              onClick={() => setSelected(file.path)}
              className={`mono block w-full truncate px-3 py-1.5 text-left transition ${
                active?.path === file.path
                  ? 'bg-[var(--primary)]/15 text-white'
                  : 'text-[var(--muted)] hover:bg-white/5 hover:text-white/80'
              }`}
            >
              {file.path}
            </button>
          </li>
        ))}
      </ul>
      <div className="min-w-0 flex-1 overflow-auto">
        <pre className="mono min-h-full whitespace-pre-wrap break-words p-4 text-[12px] leading-relaxed text-white/80">
          {active?.content ?? ''}
        </pre>
      </div>
    </div>
  )
}

export function SystemLogPanel({ events, task }: { events: EventItem[]; task?: TaskItem }) {
  const builds = events.filter((event) =>
    event.actor === Actor.Builder && (event.type === EventType.Progress || event.type === EventType.BuildResult)
  )

  return (
    <div className="h-full min-h-0 overflow-auto px-4 py-3">
      {builds.length === 0 ? (
        <p className="text-sm text-[var(--muted)]">{task ? '此任务暂无构建记录。' : '暂无任务。'}</p>
      ) : (
        <ol className="space-y-3">
          {builds.map((event) => (
            <li key={event.id} className="rounded-lg border border-white/5 bg-black/25 p-3">
              <div className="flex flex-wrap items-baseline gap-x-2 text-[12px]">
                <span className="text-[var(--muted)]">
                  {new Date(event.created_at).toLocaleTimeString('zh-CN')}
                </span>
                <span className={event.status === EventStatus.Failed ? 'text-[var(--danger)]' : 'text-white/90'}>
                  {event.title}
                </span>
                {event.duration_ms !== null ? (
                  <span className="text-[11px] text-white/40">{event.duration_ms} ms</span>
                ) : null}
              </div>
              {event.body ? (
                <pre className="mono mt-2 whitespace-pre-wrap break-words text-[11px] text-white/70">{event.body}</pre>
              ) : null}
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

export function TerminalPanel({ projectId, task }: { projectId: string; task?: TaskItem }) {
  const [commands, setCommands] = useState<MemberCommandEntry[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  const taskId = task?.id
  const active = Boolean(task && !TERMINAL.includes(task.state))

  useEffect(() => {
    if (!taskId) return
    const controller = new AbortController()
    const params = new URLSearchParams({ taskId })
    const endpoint = `/api/projects/${projectId}/terminal?${params}`
    let timer: ReturnType<typeof setTimeout> | undefined

    async function load() {
      try {
        const res = await fetch(endpoint, {
          cache: 'no-store',
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]),
        })
        if (!res.ok) throw new Error(`读取命令记录失败（${res.status}）`)
        const data = (await res.json()) as { commands: MemberCommandEntry[] }
        if (!controller.signal.aborted) {
          setCommands(data.commands)
          setError(null)
        }
      } catch (cause) {
        if (!controller.signal.aborted) {
          setError(cause instanceof Error && cause.name !== 'TimeoutError' ? cause.message : '读取命令记录超时')
        }
      } finally {
        if (active && !controller.signal.aborted) timer = setTimeout(() => void load(), 2000)
      }
    }

    void load()
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [projectId, taskId, active, reload])

  return (
    <div className="h-full min-h-0 overflow-auto px-4 py-3">
      {error ? (
        <div className="mb-3 flex items-center gap-3 text-[12px] text-[var(--danger)]">
          <span role="alert">{error}</span>
          <button type="button" onClick={() => setReload((count) => count + 1)} className="underline">重试</button>
        </div>
      ) : null}
      {commands?.length ? (
        <ol className="space-y-3">
          {commands.map(({ id, actor, command, status, exitCode, durationMs, stdout, stderr }) => (
            <li key={id} className="rounded-lg border border-white/5 bg-black/25 p-3">
              <div className="flex flex-wrap items-baseline gap-x-2 text-[12px]">
                <span style={{ color: TEAM[actor].color }}>{TEAM[actor].name}</span>
                <span className={status === EventStatus.Failed ? 'text-[var(--danger)]' : 'text-white/60'}>
                  {exitCode === null ? '无退出码' : `退出码 ${exitCode}`}
                </span>
                {durationMs !== null ? <span className="text-[11px] text-white/40">{durationMs} ms</span> : null}
              </div>
              <pre className="mono mt-2 whitespace-pre-wrap break-words text-[13px] text-white/90">$ {command}</pre>
              {stdout ? (
                <pre aria-label="标准输出" className="mono mt-2 whitespace-pre-wrap break-words text-[12px] text-white/70">{stdout}</pre>
              ) : null}
              {stderr ? (
                <pre aria-label="标准错误" className="mono mt-2 whitespace-pre-wrap break-words text-[12px] text-[var(--danger)]">{stderr}</pre>
              ) : null}
              {stdout || stderr ? null : <p className="mt-2 text-[11px] text-[var(--muted)]">无输出</p>}
            </li>
          ))}
        </ol>
      ) : !error ? (
        <p className="text-sm text-[var(--muted)]">
          {!taskId ? '暂无任务。' : commands === null ? '正在读取命令记录…' : '本任务暂无成员命令。'}
        </p>
      ) : null}
    </div>
  )
}

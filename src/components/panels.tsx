'use client'

import dynamic from 'next/dynamic'
import { useEffect, useLayoutEffect, useMemo, useState } from 'react'
import type { RefObject } from 'react'
import { connectAppData } from '@/lib/app-data/bridge'
import { Actor, EventStatus, EventType, type MemberCommandEntry } from '@/lib/event-types'
import { TEAM } from '@/lib/agents/team'
import { SourceTree } from './source-tree'
import { TERMINAL, type EventItem, type FileItem, type TaskItem } from './types'

export function PreviewPanel({
  projectId, versionId, versionSeq, isCurrent, iframeRef, errors, onClearErrors, onReturnCurrent, building,
}: {
  projectId: string
  versionId: string | null
  versionSeq: number | null
  isCurrent: boolean
  iframeRef: RefObject<HTMLIFrameElement | null>
  errors: string[]
  onClearErrors: () => void
  onReturnCurrent: () => void
  building: boolean
}) {
  const [nonce, setNonce] = useState(0)
  const instance = useMemo(() => Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-'), [versionId, nonce])
  useLayoutEffect(() => {
    if (versionId) return connectAppData(() => iframeRef.current, instance)
  }, [iframeRef, instance, versionId])
  const src = versionId ? `/api/preview/${projectId}/${versionId}/index.html?instance=${instance}` : null

  return (
    <div className="flex h-full min-h-0 flex-col">
      {src ? (
        <div className="flex flex-wrap items-center justify-between gap-1 border-b border-[var(--line)] px-3 py-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mono text-[13px] font-semibold">v{versionSeq}</span>
            <span className={`status-pill ${isCurrent ? '' : 'bg-[var(--warning-surface)] text-[var(--warn)]'}`}>
              {isCurrent ? '当前版本' : '历史版本'}
            </span>
          </div>
          <div className="flex items-center gap-1">
            {!isCurrent ? (
              <button type="button" onClick={onReturnCurrent} className="ui-button ui-quiet min-h-8">
                回到当前版本
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => {
                onClearErrors()
                setNonce((count) => count + 1)
              }}
              className="ui-button ui-quiet min-h-8"
            >
              <span aria-hidden="true">↻</span> 刷新
            </button>
          </div>
        </div>
      ) : null}

      <div className="min-h-0 flex-1">
        {src ? (
          <iframe
            ref={iframeRef}
            key={src}
            src={src}
            title="应用预览"
            sandbox="allow-scripts allow-forms allow-modals"
            className="block h-full w-full border-0"
          />
        ) : (
          <div className="preview-blank">
            <div className="flex max-w-xs flex-col items-center rounded-2xl border border-[var(--line)] bg-[var(--surface)] px-6 py-7 text-center shadow-sm">
              <span className="preview-glyph" aria-hidden="true" />
              <h2 className="mt-4 text-base font-semibold">{building ? '正在生成应用' : '暂无预览'}</h2>
              <p className="mt-1 text-sm leading-relaxed text-[var(--muted)]">
                {building ? '生成完成后，此处会显示可操作的应用。' : '在对话中提出需求，生成后即可预览。'}
              </p>
            </div>
          </div>
        )}
      </div>

      {errors.length ? (
        <details className="shrink-0 border-t border-[var(--line)] bg-[var(--danger-surface)] text-[var(--danger)]">
          <summary className="flex min-h-9 items-center gap-2 px-3 text-[13px] font-medium">
            <span aria-hidden="true">⌄</span>预览错误 <span>{errors.length} 条</span>
          </summary>
          <ul className="mono max-h-[min(148px,30dvh)] space-y-1 overflow-auto border-t border-[var(--line)] px-3 py-2 text-xs [overflow-wrap:anywhere]">
            {errors.map((error, index) => <li key={index}>{error}</li>)}
          </ul>
        </details>
      ) : null}
    </div>
  )
}

const SourceCode = dynamic(() => import('./source-code'), {
  loading: () => <p role="status" className="p-4 text-sm text-[var(--muted)]">正在加载代码…</p>,
})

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
      <SourceTree files={files} selectedPath={active?.path ?? null} onSelect={setSelected} />
      {active ? (
        <div
          key={active.path}
          role="region"
          aria-label={`${active.path} 源码`}
          tabIndex={0}
          className="min-w-0 flex-1 overflow-auto focus-visible:-outline-offset-2"
        >
          <SourceCode file={active} />
        </div>
      ) : null}
    </div>
  )
}

export function SystemLogPanel({ events, task }: { events: EventItem[]; task?: TaskItem }) {
  const builds = events.filter((event) =>
    event.actor === Actor.Builder && (event.type === EventType.Progress || event.type === EventType.BuildResult)
  )

  return (
    <div className="h-full min-h-0 overflow-auto bg-[var(--surface-subtle)] px-4 py-3">
      {builds.length === 0 ? (
        <p className="text-sm text-[var(--muted)]">{task ? '此任务暂无构建记录。' : '暂无任务。'}</p>
      ) : (
        <ol className="space-y-3">
          {builds.map((event) => (
            <li key={event.id} className="reader-card">
              <div className="flex flex-wrap items-baseline gap-x-2 text-[12px]">
                <span className="text-[var(--muted)]">
                  {new Date(event.created_at).toLocaleTimeString('zh-CN')}
                </span>
                <span className={event.status === EventStatus.Failed ? 'text-[#ffc1bc]' : 'font-semibold text-[var(--text)]'}>
                  {event.title}
                </span>
                {event.duration_ms !== null ? (
                  <span className="text-xs text-[var(--muted)]">{event.duration_ms} ms</span>
                ) : null}
              </div>
              {event.body ? (
                <pre className="mono mt-2 whitespace-pre-wrap break-words text-xs text-[var(--muted)]">{event.body}</pre>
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
    <div className="h-full min-h-0 overflow-auto bg-[var(--surface-subtle)] px-4 py-3">
      {error ? (
        <div className="mb-3 flex items-center gap-3 text-[12px] text-[var(--danger)]">
          <span role="alert">{error}</span>
          <button type="button" onClick={() => setReload((count) => count + 1)} className="underline">重试</button>
        </div>
      ) : null}
      {commands?.length ? (
        <ol className="space-y-3">
          {commands.map(({ id, actor, command, status, exitCode, durationMs, stdout, stderr }) => (
            <li key={id} className="terminal-card">
              <div className="flex flex-wrap items-baseline gap-x-2 text-[12px]">
                <span style={{ color: TEAM[actor].color }}>{TEAM[actor].name}</span>
                <span className={status === EventStatus.Failed ? 'text-[#ffc1bc]' : 'text-[#c4d1c8]'}>
                  {exitCode === null ? '无退出码' : `退出码 ${exitCode}`}
                </span>
                {durationMs !== null ? <span className="text-xs text-[#c4d1c8]">{durationMs} ms</span> : null}
              </div>
              <pre className="mono mt-2 whitespace-pre-wrap break-words text-[13px] text-[#eff7ee]">$ {command}</pre>
              {stdout ? (
                <pre aria-label="标准输出" className="mono mt-2 whitespace-pre-wrap break-words text-xs text-[#d8e3da]">{stdout}</pre>
              ) : null}
              {stderr ? (
                <pre aria-label="标准错误" className="mono mt-2 whitespace-pre-wrap break-words text-xs text-[#ffc1bc]">{stderr}</pre>
              ) : null}
              {stdout || stderr ? null : <p className="mt-2 text-xs text-[#c4d1c8]">无输出</p>}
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

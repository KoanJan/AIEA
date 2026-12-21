'use client'

import { useRouter } from 'next/navigation'
import { useRef, useState, type FormEvent } from 'react'

export function DeleteProjectButton({
  projectId, projectName, fromWorkspace = false, onDataDeleted,
}: { projectId: string; projectName: string; fromWorkspace?: boolean; onDataDeleted?: () => void }) {
  const router = useRouter()
  const dialog = useRef<HTMLDialogElement>(null)
  const pending = useRef(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState('')
  const dataOnly = Boolean(onDataDeleted)
  const label = dataOnly ? '删除应用数据' : '删除应用'
  const dialogTitle = dataOnly ? '永久删除应用数据' : '永久删除应用'

  async function remove(event: FormEvent) {
    event.preventDefault()
    if (pending.current) return
    pending.current = true
    setDeleting(true)
    setError('')
    try {
      const response = await fetch(`/api/projects/${projectId}${dataOnly ? '/app-data' : ''}`, { method: 'DELETE' })
      if (!response.ok && (dataOnly || response.status !== 404)) {
        const data = (await response.json().catch(() => null)) as { error?: { message?: string } } | null
        throw new Error(data?.error?.message || '删除失败，请重试')
      }
      dialog.current?.close()
      if (onDataDeleted) onDataDeleted()
      else if (fromWorkspace) window.location.replace('/projects')
      else router.refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败，请重试')
    } finally {
      pending.current = false
      setDeleting(false)
    }
  }

  return (
    <>
      <button
        type="button"
        aria-label={`${label} ${projectName}`}
        onClick={() => { setError(''); dialog.current?.showModal() }}
        className="ui-button ui-quiet w-full justify-start text-[var(--danger)]"
      >
        {label}
      </button>
      <dialog
        ref={dialog}
        aria-label={dialogTitle}
        onCancel={(event) => { if (pending.current) event.preventDefault() }}
        className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-xl border border-[var(--line)] bg-[var(--surface)] p-6 text-[var(--text)] shadow-2xl backdrop:bg-black/40"
      >
        <form onSubmit={remove} className="space-y-4">
          <h2 className="break-words text-base font-semibold">永久删除「{projectName}」{dataOnly ? '的数据' : ''}？</h2>
          <p className="text-sm leading-relaxed text-[var(--muted)]">
            {dataOnly
              ? '将清空预览和发布中的业务数据。所有访客都会受到影响，删除后无法恢复。'
              : '源码、版本、对话、日志、应用数据和构建产物都会清除。已发布的链接会失效，删除后无法恢复。'}
          </p>
          {error ? <p role="alert" className="text-sm text-[var(--danger)]">{error}</p> : null}
          <div className="flex justify-end gap-2">
            <button type="button" autoFocus disabled={deleting} onClick={() => dialog.current?.close()}
              className="ui-button">
              取消
            </button>
            <button type="submit" disabled={deleting}
              className="ui-button ui-danger">
              {deleting ? '删除中…' : '永久删除'}
            </button>
          </div>
        </form>
      </dialog>
    </>
  )
}

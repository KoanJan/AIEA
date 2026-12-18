'use client'

import { useRouter } from 'next/navigation'
import { useRef, useState, type FormEvent } from 'react'

export function DeleteProjectButton({
  projectId, projectName, fromWorkspace = false,
}: { projectId: string; projectName: string; fromWorkspace?: boolean }) {
  const router = useRouter()
  const dialog = useRef<HTMLDialogElement>(null)
  const pending = useRef(false)
  const [deleting, setDeleting] = useState(false)
  const [error, setError] = useState('')

  async function remove(event: FormEvent) {
    event.preventDefault()
    if (pending.current) return
    pending.current = true
    setDeleting(true)
    setError('')
    try {
      const response = await fetch(`/api/projects/${projectId}`, { method: 'DELETE' })
      if (!response.ok && response.status !== 404) {
        const data = (await response.json().catch(() => null)) as { error?: { message?: string } } | null
        throw new Error(data?.error?.message || '删除失败，请重试')
      }
      dialog.current?.close()
      if (fromWorkspace) window.location.replace('/')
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
        aria-label={`删除应用 ${projectName}`}
        onClick={() => { setError(''); dialog.current?.showModal() }}
        className="rounded-lg px-2.5 py-1.5 text-xs text-[var(--danger)] hover:bg-[var(--danger)]/10"
      >
        删除应用
      </button>
      <dialog
        ref={dialog}
        aria-label="永久删除应用"
        onCancel={(event) => { if (pending.current) event.preventDefault() }}
        className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-white/15 bg-[#141a29] p-6 text-white shadow-2xl backdrop:bg-black/60"
      >
        <form onSubmit={remove} className="space-y-4">
          <h2 className="break-words text-base font-semibold">永久删除「{projectName}」？</h2>
          <p className="text-sm leading-relaxed text-white/60">
            源码、版本、对话、日志和构建产物都会清除。已发布的链接会失效，删除后无法恢复。
          </p>
          {error ? <p role="alert" className="text-sm text-[var(--danger)]">{error}</p> : null}
          <div className="flex justify-end gap-2">
            <button type="button" autoFocus disabled={deleting} onClick={() => dialog.current?.close()}
              className="rounded-lg border border-white/10 px-3 py-1.5 text-sm text-white/75">
              取消
            </button>
            <button type="submit" disabled={deleting}
              className="rounded-lg bg-[var(--danger)] px-3 py-1.5 text-sm font-medium text-[#111827] disabled:opacity-50">
              {deleting ? '删除中…' : '永久删除'}
            </button>
          </div>
        </form>
      </dialog>
    </>
  )
}

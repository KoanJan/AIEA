'use client'

import { useRouter } from 'next/navigation'
import { useState } from 'react'

export function NewProject() {
  const router = useRouter()
  const [name, setName] = useState('')
  const [prompt, setPrompt] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function create() {
    if (busy) return
    if (!name.trim() && !prompt.trim()) {
      setError('至少填一个应用名或一句需求')
      return
    }
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: name.trim() || prompt.trim().slice(0, 20), prompt: prompt.trim() || undefined }),
      })
      const data = (await res.json()) as { project?: { id: string }; error?: { message: string } }
      if (!res.ok || !data.project) throw new Error(data.error?.message ?? '创建失败')
      router.push(`/project/${data.project.id}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
      setBusy(false)
    }
  }

  return (
    <form className="draft" onSubmit={(event) => { event.preventDefault(); void create() }}>
      <label className="sr-only" htmlFor="project-prompt">应用需求</label>
      <textarea
        id="project-prompt"
        value={prompt}
        rows={3}
        maxLength={6000}
        onChange={(event) => setPrompt(event.target.value)}
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && !event.nativeEvent.isComposing) {
            event.currentTarget.form?.requestSubmit()
          }
        }}
        placeholder="例如，做一个番茄钟，支持暂停、重置和自定义时长。"
        className="draft-input min-h-28 px-5 py-4 text-[15px] leading-relaxed"
      />
      {error ? <p role="alert" className="px-5 pb-2 text-sm text-[var(--danger)]">{error}</p> : null}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] px-3 py-3">
        <label className="min-w-0 flex-1">
          <span className="sr-only">应用名（可选）</span>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="应用名（可选）"
            className="w-full rounded-md px-2 py-2 text-sm placeholder:text-[var(--muted)]"
          />
        </label>
        <button type="submit" disabled={busy} className="ui-button ui-primary sm:min-w-28">
          {busy ? '创建中…' : '创建应用'}
          {!busy ? <span aria-hidden="true">↗</span> : null}
        </button>
      </div>
    </form>
  )
}

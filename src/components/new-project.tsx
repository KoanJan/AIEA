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
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
      <div className="mb-3 text-sm text-[var(--muted)]">
        新建一个应用。第一句需求可以直接写在这里，创建后会自动开始生成。
      </div>
      <div className="flex flex-col gap-3">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="应用名（可留空，取需求前 20 字）"
          className="w-full rounded-xl border border-white/10 bg-black/20 px-4 py-2.5 text-sm outline-none placeholder:text-white/25 focus:border-[var(--primary)]"
        />
        <input
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') create()
          }}
          placeholder="一句需求，例如：做一个番茄钟，25 分钟倒计时，可以开始和暂停"
          className="w-full rounded-xl border border-white/10 bg-black/20 px-4 py-2.5 text-sm outline-none placeholder:text-white/25 focus:border-[var(--primary)]"
        />
        <div className="flex items-center justify-between">
          <span className="text-xs text-[var(--danger)]">{error ?? ''}</span>
          <button
            onClick={create}
            disabled={busy}
            className="rounded-xl bg-[var(--primary)] px-5 py-2 text-sm font-medium text-white transition hover:brightness-110 disabled:opacity-50"
          >
            {busy ? '创建中…' : '创建应用'}
          </button>
        </div>
      </div>
    </div>
  )
}

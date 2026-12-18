'use client'

import { useRouter, useSearchParams } from 'next/navigation'
import { Suspense, useEffect, useRef, useState } from 'react'

function UnlockInner() {
  const router = useRouter()
  const params = useSearchParams()
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const autoTried = useRef(false)

  async function submit(value: string) {
    if (!value.trim() || busy) return
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code: value }),
      })
      if (!res.ok) {
        setError('访问码不正确')
        setBusy(false)
        return
      }
      router.replace('/')
      router.refresh()
    } catch {
      setError('网络异常，请重试')
      setBusy(false)
    }
  }

  useEffect(() => {
    const fromQuery = params.get('c')
    if (fromQuery && !autoTried.current) {
      autoTried.current = true
      setCode(fromQuery)
      void submit(fromQuery)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params])

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center gap-6 px-6">
      <div className="flex flex-col gap-2">
        <h1 className="text-xl font-semibold">输入访问码</h1>
        <p className="text-sm leading-relaxed text-[var(--muted)]">
          输入访问码即可进入 AIEA 工作区，无需注册。浏览器会记住 30 天。
        </p>
      </div>

      <form
        className="flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault()
          void submit(code)
        }}
      >
        <input
          value={code}
          autoFocus
          onChange={(e) => setCode(e.target.value)}
          placeholder="访问码"
          className="w-full rounded-xl border border-white/10 bg-black/25 px-4 py-3 text-sm outline-none placeholder:text-white/25 focus:border-[var(--primary)]"
        />
        <button
          type="submit"
          disabled={busy}
          className="rounded-xl bg-[var(--primary)] px-4 py-3 text-sm font-medium text-white transition hover:brightness-110 disabled:opacity-50"
        >
          {busy ? '校验中…' : '进入'}
        </button>
        <span className="min-h-4 text-xs text-[var(--danger)]">{error ?? ''}</span>
      </form>

      <p className="text-[11px] leading-relaxed text-white/25">
        访问码在服务端由 ACCESS_CODE 环境变量配置（未配置时为 atoms-demo）。它用来挡住公开抓取，
        不影响已发布应用：/publish/&lt;app&gt; 是公开只读的。
      </p>
    </main>
  )
}

export default function UnlockPage() {
  return (
    <Suspense fallback={null}>
      <UnlockInner />
    </Suspense>
  )
}

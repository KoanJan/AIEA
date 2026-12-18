'use client'

import { BrandWordmark } from '@/components/brand-mark'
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
    <main className="grid min-h-dvh place-items-center px-4 py-10">
      <div className="w-full max-w-[420px]">
        <div className="brand mb-8">
          <BrandWordmark />
        </div>
        <form
          className="draft flex flex-col gap-5 p-6 sm:p-8"
          onSubmit={(event) => { event.preventDefault(); void submit(code) }}
        >
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">进入工作区</h1>
            <p className="mt-2 text-sm leading-relaxed text-[var(--muted)]">请输入访问码。</p>
          </div>
          <label>
            <span className="sr-only">访问码</span>
            <input
              value={code}
              autoFocus
              type="password"
              onChange={(event) => setCode(event.target.value)}
              placeholder="访问码"
              aria-invalid={Boolean(error)}
              aria-describedby={error ? 'access-error' : undefined}
              className="ui-field block w-full text-sm"
            />
          </label>
          {error ? <p id="access-error" role="alert" className="text-sm text-[var(--danger)]">{error}</p> : null}
          <button type="submit" disabled={busy || !code.trim()} className="ui-button ui-primary">
            {busy ? '校验中…' : '进入'}
          </button>
        </form>
      </div>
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

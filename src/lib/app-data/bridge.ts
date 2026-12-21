// Also serialized into the public shell. Keep this function self-contained.
export function connectAppData(getFrame: () => HTMLIFrameElement | null, instance: string) {
  let active: MessagePort | undefined
  let pending = 0
  const controller = new AbortController()

  function receive(event: MessageEvent) {
    if (event.source !== getFrame()?.contentWindow || event.origin !== 'null') return
    if (event.data?.type !== 'aiea:data' || event.data.instance !== instance || event.ports.length !== 1) return
    const ticket = event.data.ticket
    if (typeof ticket !== 'string' || ticket.length > 2048 || active) return
    const port = event.ports[0]
    active = port
    port.onmessage = async ({ data }) => {
      if (!data || !Number.isSafeInteger(data.id)) return
      const { id, operation, args } = data
      try {
        if (pending >= 8) throw new Error('数据请求较多，请稍后重试')
        if (typeof operation !== 'string' || operation.length > 64 || !Array.isArray(args) ||
          args.length > 32 || args.some(value => value !== null && typeof value !== 'number' &&
            (typeof value !== 'string' || value.length > 8192))) {
          throw new Error('数据请求格式无效')
        }
        const body = JSON.stringify({ ticket, operation, args })
        if (new TextEncoder().encode(body).length > 48 * 1024) throw new Error('数据请求过大')
        pending += 1
        try {
          const response = await fetch('/api/app-data', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body,
            signal: controller.signal,
          })
          const result = await response.json()
          if (!response.ok) throw new Error(result.error?.message || '数据操作失败')
          port.postMessage({ id, result: result.result })
        } finally {
          pending -= 1
        }
      } catch (error) {
        port.postMessage({ id, error: error instanceof Error ? error.message : '数据操作失败' })
      }
    }
  }

  window.addEventListener('message', receive)
  function close() {
    window.removeEventListener('message', receive)
    controller.abort()
    active?.close()
  }
  // The port belongs to this document, including in the public shell.
  window.addEventListener('pagehide', close, { once: true })
  return () => {
    window.removeEventListener('pagehide', close)
    close()
  }
}

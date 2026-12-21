// Serialized into the sandboxed document before its application bundle.
function installAppData(instance: string, ticket: string) {
  const channel = new MessageChannel()
  const pending = new Map<number, {
    resolve: (value: unknown) => void; reject: (reason: Error) => void; timeout: ReturnType<typeof setTimeout>
  }>()
  let sequence = 0
  channel.port1.onmessage = ({ data }) => {
    const call = pending.get(data?.id)
    if (!call) return
    pending.delete(data.id)
    clearTimeout(call.timeout)
    if (data.error) call.reject(new Error(data.error))
    else call.resolve(data.result)
  }
  Object.defineProperty(globalThis, 'aieaData', {
    value: Object.freeze({
      call(operation: string, args: (string | number | null)[] = []) {
        if (pending.size >= 8) return Promise.reject(new Error('数据请求较多，请稍后重试'))
        return new Promise((resolve, reject) => {
          const id = ++sequence
          const timeout = setTimeout(() => {
            pending.delete(id)
            reject(new Error('数据请求超时，请刷新后重试'))
          }, 12_000)
          pending.set(id, { resolve, reject, timeout })
          channel.port1.postMessage({ id, operation, args })
        })
      },
    }),
  })
  globalThis.parent.postMessage({ type: 'aiea:data', instance, ticket }, '*', [channel.port2])
}

export function embedAppData(html: string, input: { instance: string; ticket: string } | null, cspMeta = ''): string {
  const sdk = input
    ? `<script>(${installAppData.toString()})(${JSON.stringify(input.instance)},${JSON.stringify(input.ticket)})</script>`
    : ''
  return html.replace('<head>', () => '<head>' + cspMeta + sdk)
}

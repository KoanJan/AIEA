import type { CompleteRequest, CompleteResult, LLMProvider } from './types'

const TIMEOUT_MS = 120_000

/**
 * 任意 OpenAI 兼容接口（/chat/completions）。
 * 不使用厂商特有的 function calling，只要求模型返回 JSON 文本，换模型不用改代码。
 */
export function createOpenAIProvider(cfg: { baseUrl: string; apiKey: string; model: string }): LLMProvider {
  const endpoint = `${cfg.baseUrl.replace(/\/+$/, '')}/chat/completions`
  return {
    name: `openai-compatible · ${cfg.model}`,
    kind: 'openai',
    async complete({ system, user, signal }: CompleteRequest): Promise<CompleteResult> {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${cfg.apiKey}`,
        },
        body: JSON.stringify({
          model: cfg.model,
          temperature: 0.4,
          stream: false,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: user },
          ],
        }),
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]) : AbortSignal.timeout(TIMEOUT_MS),
      })

      if (!res.ok) {
        await res.body?.cancel().catch(() => {})
        throw new Error(`模型接口返回 HTTP ${res.status}`)
      }
      const data = (await res.json()) as {
        choices?: { message?: { content?: unknown } }[]
      }
      const text = data?.choices?.[0]?.message?.content
      if (typeof text !== 'string' || !text.trim()) {
        throw new Error('模型返回结构不符合 OpenAI Chat Completions 契约（choices[0].message.content 为空）')
      }
      return { text, model: cfg.model }
    },
  }
}

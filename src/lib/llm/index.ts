import { createMockProvider } from './mock'
import { createOpenAIProvider } from './openai'
import type { LLMProvider } from './types'

let cached: LLMProvider | null = null

/** 三项环境变量齐全才走真实模型，否则用 mock；具体模型由部署方决定 */
export function getProvider(): LLMProvider {
  if (cached) return cached
  const baseUrl = process.env.LLM_BASE_URL?.trim()
  const apiKey = process.env.LLM_API_KEY?.trim()
  const model = process.env.LLM_MODEL?.trim()

  cached = baseUrl && apiKey && model
    ? createOpenAIProvider({ baseUrl, apiKey, model })
    : createMockProvider()
  return cached
}

export type { LLMProvider }

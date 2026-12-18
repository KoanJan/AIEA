import type { AgentRole } from '../agents/team'

export type { AgentRole }

export type CompleteRequest = {
  role: AgentRole
  system: string
  user: string
  signal?: AbortSignal
}

export type CompleteResult = {
  text: string
  model: string
}

export interface LLMProvider {
  readonly name: string
  readonly kind: 'openai' | 'mock'
  complete(req: CompleteRequest): Promise<CompleteResult>
}

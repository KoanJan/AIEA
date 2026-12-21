import { z } from 'zod'
import { ReviewStatus } from '../event-types'
export { ReviewStatus } from '../event-types'

export enum ToolKind {
  WriteFile = 1,
  DeleteFile = 2,
  Command = 3,
  Finish = 4,
}

export enum DegradationLevel {
  Fallback = 2,
  Disconnected = 3,
}

export enum AgentPhase {
  Route = 1,
  Consult = 2,
  Checkpoint = 3,
}

export enum RouteAction {
  Reply = 1,
  Consult = 2,
  Design = 3,
  Implement = 4,
  Verify = 5,
}

export enum ReviewDecision {
  Deliver = 1,
  Repair = 2,
}

export enum DesignMode {
  DesignOnly = 1,
  Implementation = 2,
}

export enum DesignStrategy {
  Direct = 1,
  Reuse = 2,
  Plan = 3,
}

export const BUILD_CRITERION = '本版本构建成功'

export const APP_DATA_RULES = '需要跨刷新或跨访客保留的业务记录，通过 aieaData.call 读写平台托管的应用 SQLite。预览与发布使用独立数据库。已有 src/aiea-data.json 时，以基准版本的迁移与具名操作为准，保留旧记录和已有读写能力。历史对话、旧规格和界面文案用于理解需求，存储现状以实际数据契约为准。沙箱不支持 localStorage、sessionStorage 或 IndexedDB。'

/** 角色之间传递的契约。字段缺失即视为该角色失败，不做"尽力猜"的兜底。 */

export const BriefSchema = z.object({
  goal: z.string().min(1),
  scope: z.object({
    in: z.array(z.string()),
    out: z.array(z.string()),
  }),
  design: z.object({
    direction: z.string(),
    tokens: z.object({
      bg: z.string(),
      surface: z.string(),
      text: z.string(),
      primary: z.string(),
      danger: z.string(),
      radius: z.string(),
      fontStack: z.string(),
    }),
    layout: z.string(),
    states: z.array(z.string()),
  }),
  files: z.object({
    touching: z.array(z.string()),
  }),
  storage: z.array(z.string()).optional(),
  degradations: z
    .array(
      z.object({
        capability: z.string(),
        level: z.enum(DegradationLevel),
        fallback: z.string(),
        badgeText: z.string(),
      }),
    )
    .default([]),
  acceptance: z.array(z.string()).min(1),
  risks: z.array(z.string()).default([]),
})

export type Brief = z.infer<typeof BriefSchema>

export const ToolCallSchema = z.discriminatedUnion('tool', [
  z.object({ tool: z.literal(ToolKind.WriteFile), path: z.string(), content: z.string() }),
  z.object({ tool: z.literal(ToolKind.DeleteFile), path: z.string() }),
  z.object({ tool: z.literal(ToolKind.Command), command: z.string() }),
  z.object({ tool: z.literal(ToolKind.Finish), summary: z.string() }),
])

export type ToolCall = z.infer<typeof ToolCallSchema>

export const EngineerOutputSchema = z.object({
  toolCalls: z.array(ToolCallSchema),
  summary: z.string().default(''),
})

export type EngineerOutput = z.infer<typeof EngineerOutputSchema>

export const ReviewOutputSchema = z.object({
  items: z.array(
    z.object({
      criterion: z.string(),
      status: z.enum(ReviewStatus),
      reason: z.string(),
    }),
  ),
  summary: z.string().default(''),
})

export type ReviewOutput = z.infer<typeof ReviewOutputSchema>

export const DESIGN_DOC_PATH = 'DESIGN.md'

/** 从模型输出里抠出 JSON：容忍 ```json 围栏与前后废话，按括号配平截断 */
export function extractJson(text: string): unknown {
  const withoutFence = text.replace(/```(?:json|JSON)?/g, '').trim()
  try {
    return JSON.parse(withoutFence)
  } catch {
    // 继续尝试括号配平
  }
  const start = withoutFence.search(/[[{]/)
  if (start === -1) throw new Error('模型输出里没有 JSON 对象')
  const open = withoutFence[start]
  const close = open === '{' ? '}' : ']'
  let depth = 0
  let inString = false
  let escaped = false
  for (let i = start; i < withoutFence.length; i++) {
    const ch = withoutFence[i]
    if (inString) {
      if (escaped) escaped = false
      else if (ch === '\\') escaped = true
      else if (ch === '"') inString = false
      continue
    }
    if (ch === '"') inString = true
    else if (ch === open) depth++
    else if (ch === close) {
      depth--
      if (depth === 0) {
        return JSON.parse(withoutFence.slice(start, i + 1))
      }
    }
  }
  throw new Error('模型输出的 JSON 不完整')
}

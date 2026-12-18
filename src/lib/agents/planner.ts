import { z } from 'zod'
import { BriefSchema, DesignMode, type Brief } from './contract'
import { callJsonAgent, type AgentCallMeta } from './call'
import type { Delegation, ScopedDelegation, VersionContext } from './leader'
import type { ConversationContext } from './conversation'
import { Actor } from '../event-types'

const SYSTEM = `你是架构师顾言。根据公开对话、work 中委托给你的事项和已有设计，整理设计规范与验收标准。goal 描述团队的最终交付，work 描述你这一阶段负责的取舍和产物。

你产出的 JSON 必须严格符合下面的结构（字段名不可改，不可增删必填项）：

{
  "scope": { "in": ["本次要做的"], "out": ["本次明确不做的，含原因"] },
  "design": {
    "direction": "视觉方向一句话",
    "tokens": { "bg": "#..", "surface": "#..", "text": "#..", "primary": "#..", "danger": "#..", "radius": "16px", "fontStack": "..." },
    "layout": "布局结构描述",
    "states": ["必须实现的空/加载/错误等状态"]
  },
  "files": { "touching": ["src/App.tsx"] },
  "degradations": [{ "capability": "用户要但当前做不到的能力", "level": 2, "fallback": "2 填本地降级方式，3 填未接通", "badgeText": "必须出现在界面上的说明文案" }],
  "acceptance": ["可客观判定的验收标准"],
  "risks": ["风险"]
}

硬约束：
1. 模式 1 提供书面方案，并在 message 中用一两句话给用户说明主要取舍或需要确认的事项。模式 2 供实现使用，省略 message。若 priorDesign 有内容，沿用已经确定的规则，只调整本轮委托涉及的内容和未解决事项。
2. 入口固定为 src/main.tsx，esbuild 打包和依赖由平台提供。files.touching 只列 src/ 中需要修改的源码。各项工作须落在成员职责和平台能力内。
3. 生成的应用运行在 sandbox iframe 中：localStorage / sessionStorage 不可用，不能发起任何外部网络请求，不能读取父页面。凡是"跨刷新保存""接入第三方接口""自有后端存储"的需求，一律写进 scope.out 并说明原因；如果可以做本地降级版，就放进 degradations（level=2）并给出必须显示在界面上的 badgeText。
4. 每条验收标准对应一个可独立确认的事实。构建检查使用「本版本构建成功」。源码文字检查使用「源码文案包含」后跟用「」括起来的原文。浏览器交互单列，应用的验收范围只包含团队与平台实际承诺的工作。
5. 只输出 JSON，不要 Markdown，不要解释。
6. 使用交接和当前快照确定范围。修改已有应用时保留本轮未改动的要求和验收标准。若有 implementationWork，把需要沈舟落实的要求写入规格。规格面向执行者，给出具体行为和决定。`

export async function runPlanner(input: {
  goal: string
  work: Delegation
  implementationWork?: ScopedDelegation
  priorDesign?: Brief
  existingPaths: string[]
  version: VersionContext | null
  mode: DesignMode
  conversation: ConversationContext
}): Promise<{ brief: Brief; message?: string; meta: AgentCallMeta }> {
  const schema = BriefSchema.omit({ goal: true }).extend({
    files: z.object({ touching: z.array(z.string().regex(/^src\/.+/)) }),
    message: z.string().trim().min(1).max(500).optional(),
  }).refine((result) => input.mode !== DesignMode.DesignOnly || result.message !== undefined, {
    path: ['message'], message: '书面方案须附一段简短的公开说明',
  })
  const { value, meta } = await callJsonAgent({
    role: Actor.Planner,
    system: SYSTEM,
    payload: {
      goal: input.goal,
      work: input.work,
      implementationWork: input.implementationWork,
      priorDesign: input.priorDesign,
      mode: input.mode,
      existingPaths: input.existingPaths,
      currentVersion: input.version,
    },
    schema,
    conversation: input.conversation,
  })
  const { message, ...specification } = value
  return { brief: { goal: input.goal, ...specification }, message, meta }
}

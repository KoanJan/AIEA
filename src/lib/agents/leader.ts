import { z } from 'zod'
import { callJsonAgent } from './call'
import { APP_DATA_RULES, AgentPhase, DesignStrategy, ReviewDecision, ReviewStatus, RouteAction, type Brief, type ReviewOutput } from './contract'
import { Actor } from '../event-types'
import type { ConversationContext } from './conversation'
import { TEAM, type AgentRole, type Specialist } from './team'

const line = z.string().trim().min(1).max(240)
const goal = z.string().trim().min(1).max(120)
const message = z.string().trim().min(1).max(500).optional()
const delegation = z.object({
  title: z.string().trim().min(1).max(80),
  instruction: z.string().trim().min(1).max(1600),
})
const scopedDelegation = delegation.extend({
  acceptance: z.array(line).max(16).default([]),
  paths: z.array(z.string().max(220)).max(16).default([]),
})
export type Delegation = z.infer<typeof delegation>
export type ScopedDelegation = z.infer<typeof scopedDelegation>

const designId = z.number().int().positive().max(Number.MAX_SAFE_INTEGER)
const designPlan = z.object({ work: delegation, basedOn: designId.optional() })
const designStrategy = z.discriminatedUnion('strategy', [
  z.object({ strategy: z.literal(DesignStrategy.Direct) }),
  z.object({ strategy: z.literal(DesignStrategy.Reuse), designId }),
  designPlan.extend({ strategy: z.literal(DesignStrategy.Plan) }),
])

export type PriorDesign = { id: number; brief: Brief }

const decision = z.discriminatedUnion('action', [
  z.object({ action: z.literal(RouteAction.Reply), reply: z.string().trim().min(1).max(1200) }),
  z.object({ action: z.literal(RouteAction.Consult), member: z.literal([Actor.Planner, Actor.Engineer, Actor.Reviewer]), work: scopedDelegation, message }),
  z.object({ action: z.literal(RouteAction.Design), goal, plan: designPlan, message }),
  z.object({ action: z.literal(RouteAction.Implement), goal, work: scopedDelegation, design: designStrategy, review: z.boolean(), message }),
  z.object({ action: z.literal(RouteAction.Verify), work: scopedDelegation, message }),
])

export type VersionContext = {
  seq: number
  label: string
  design: string | null
  acceptance: string[]
  appData: {
    migrationCount: number
    operations: { name: string; mode: 1 | 2 }[]
  } | null
}

export async function routeRequest(input: {
  receiver: AgentRole
  currentVersion: VersionContext | null
  priorDesigns: PriorDesign[]
  paths: string[]
  evidence?: unknown
  conversation: ConversationContext
}) {
  const { receiver, conversation, evidence, currentVersion, paths, priorDesigns } = input
  const profile = TEAM[receiver]
  const hasDesign = (id?: number) => id === undefined || priorDesigns.some((design) => design.id === id)
  const schema = decision.superRefine((route, context) => {
    const invalid = (message: string) => context.addIssue({ code: 'custom', message })
    if (route.action === RouteAction.Consult && route.member === receiver) invalid('咨询须委托给其他成员')
    if (receiver === Actor.Reviewer && (route.action === RouteAction.Implement || route.action === RouteAction.Design)) {
      invalid('测试专员可以答复、咨询其他成员或复核')
    }
    if (route.action === RouteAction.Design) {
      if (!hasDesign(route.plan.basedOn)) invalid('plan.basedOn 须引用 priorDesigns 中的 ID')
      if (route.plan.work.title === route.goal) invalid('设计委托标题要写顾言的具体任务')
    }
    if (route.action === RouteAction.Implement) {
      if (route.work.title === route.goal) invalid('实现委托标题要写沈舟负责的具体改动')
      if (route.design.strategy === DesignStrategy.Direct && !currentVersion) invalid('首版须引用已有设计或安排规划')
      if (route.design.strategy === DesignStrategy.Reuse && !hasDesign(route.design.designId)) invalid('designId 须引用 priorDesigns 中的 ID')
      if (route.design.strategy === DesignStrategy.Plan) {
        if (!hasDesign(route.design.basedOn)) invalid('design.basedOn 须引用 priorDesigns 中的 ID')
        const planningTitle = route.design.work.title
        if (planningTitle === route.work.title || planningTitle === route.goal) invalid('设计委托与实现委托需要各自的标题')
      }
    }
  })
  return callJsonAgent({
    role: receiver,
    system: `你是${profile.name}，${profile.role}。职责是${profile.duty}。你是本轮直接接手的成员。结合当前消息、公开对话、版本和已有设计确定本轮交付。用户已明确要求开发或修改，且后续在催进度、确认由谁做或要求继续时，承接尚未完成的原任务。单纯询问现状时直接答复。

只返回下面五种 JSON 之一：
{"action":1,"reply":"直接答复、澄清问题或说明当前进展"}
{"action":2,"member":4,"work":{...}}
{"action":3,"goal":"产品目标","plan":{"work":{...}}}
{"action":4,"goal":"产品目标","work":{...},"design":{"strategy":3,"work":{...}},"review":true}
{"action":5,"work":{...}}

goal 是最终交付的简短产品名称或改动目标。work 是给接收成员的委托，格式为 {"title":"接收者要做的具体动作","instruction":"范围、约束和预期产物"}。咨询、实现和复核的 work 可加 acceptance 和 paths。标题简短，指出这一阶段要确认的规则或要改变的行为。实现的 work 给沈舟，plan.work 或 design.work 给顾言。以「阅读计时器」为目标时，顾言可「明确暂停和重置的状态流转」，沈舟可「实现开始、暂停和重置」。两份委托分别写各自的产物。
- 咨询（2）的 member 为顾言 3、沈舟 4 或苏禾 5，依据问题选职责。只给方案（3）用于用户只要书面设计。开发请求中的设计步骤归入实现（4）。
- 实现（4）的 design 用 {"strategy":1} 直接修改已有版本，适用于范围明确的小改动。用 {"strategy":2,"designId":123} 沿用 priorDesigns 中可直接实施的规格。用 {"strategy":3,"work":{...}} 让顾言解决尚未确定的事项。续修已有规格可填写 basedOn，ID 必须来自 priorDesigns；没有依据时省略 basedOn。只有目标改变或规格有实际缺口时安排新设计。新应用、交互变化或明确要求验收时安排独立复核。
- 复核（5）检查当前版本。用户指定检查项时填 acceptance，否则沿用版本标准。
- 工程师只修改 src/。依赖、构建入口和构建脚本由平台提供。验收要求按可独立验证的事实书写。
- ${APP_DATA_RULES} currentVersion.appData 列出基准版本的迁移批次数与具名操作。仅调整样式或交互时，委托集中在用户要求的变更上，保留已有存储。改动涉及持久化字段或业务规则，且旧记录的处理方式尚未确定时，让顾言先明确兼容方案和验收点。
- 动作 2 至 5 可另带可选 message，在分派前公开。在用户有直接疑问、需要说明取舍或发生范围变化时，用一两句先回答。只陈述已经发生的事，计划用将来时。内部委托只写成员执行所需的信息。避免固定确认语、复述规格和完成承诺。`,
    payload: {
      phase: AgentPhase.Route, receiver, evidence, currentVersion, paths,
      priorDesigns: priorDesigns.map(({ id, brief }) => ({ id, goal: brief.goal, scope: brief.scope, acceptance: brief.acceptance })),
    },
    conversation,
    schema,
  })
}

export async function consultMember(
  member: Specialist, work: ScopedDelegation, evidence: unknown, conversation: ConversationContext,
) {
  const profile = TEAM[member]
  return callJsonAgent({
    role: member,
    system: `你是${profile.name}，${profile.role}，职责是${profile.duty}。这是其他成员交给你的只读咨询。依据具体问题和 evidence 回答。只报告能从资料判断的事实，遇到证据缺口说明需要什么。你无需也不能改文件、执行命令、生成版本。只返回 {"reply":"回复正文"}。`,
    payload: { phase: AgentPhase.Consult, work, evidence },
    conversation,
    schema: z.object({ reply: z.string().trim().min(1).max(2000) }),
  })
}

const checkpoint = z.discriminatedUnion('action', [
  z.object({ action: z.literal(ReviewDecision.Deliver), explanation: line }),
  z.object({ action: z.literal(ReviewDecision.Repair), explanation: line, checks: z.array(z.number().int().nonnegative()).min(1).max(10) }),
])

export async function decideAfterReview(input: {
  owner: Exclude<AgentRole, Actor.Reviewer>
  conversation: ConversationContext
  goal: string
  changed: string[]
  review: ReviewOutput
  canRepair: boolean
  outcome?: string
}) {
  const { owner, conversation, ...reviewInput } = input
  const profile = TEAM[owner]
  const schema = checkpoint.refine((result) =>
    result.action === ReviewDecision.Deliver || (input.canRepair && result.checks.every((index) => input.review.items[index]?.status === ReviewStatus.Fail)),
  '只能选择真实未通过的条目；没有修复额度时必须交付结论')
  return callJsonAgent({
    role: owner,
    system: `你是${profile.name}，${profile.role}，负责本轮交付，正在看苏禾的复核结论。候选版本已构建。返回 {"action":1,"explanation":"给用户的实际结论和仍待验证项"} 或 {"action":2,"explanation":"交给沈舟修复的具体问题及取舍","checks":[0]}。checks 是以 0 开始的验收项编号，只能选择明确未通过且本轮有必要修复的项。待验证需要浏览器或人工确认，不能当作失败或通过。没有必要修复或修复额度耗尽时交付，忠实概括 outcome 与验收证据，聚焦本轮已经完成的事和仍待验证的事项，避免重复 replies 里的承诺和进度。`,
    payload: { phase: AgentPhase.Checkpoint, ...reviewInput },
    conversation,
    schema,
  })
}

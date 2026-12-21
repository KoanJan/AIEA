import { detectTemplate, templateByKey } from '../agents/templates'
import { AgentPhase, DesignMode, DesignStrategy, ReviewDecision, ReviewStatus, RouteAction, ToolKind, type Brief } from '../agents/contract'
import { Actor } from '../event-types'
import type { Delegation, ScopedDelegation } from '../agents/leader'
import { MENTION_PATTERN } from '../agents/team'
import type { AgentRole, CompleteRequest, CompleteResult, LLMProvider } from './types'

/**
 * 内置 mock provider：不调用任何模型，按角色返回符合契约的 JSON。
 * 用途是让「编排 → 构建 → 校验 → 版本」整条链路在没有模型时也能跑通与回归，
 * 配置好 LLM_BASE_URL / LLM_API_KEY / LLM_MODEL 后自动切换到真实模型。
 */

function parse<T>(text: string, fallback: T): T {
  try {
    return JSON.parse(text) as T
  } catch {
    return fallback
  }
}

type BriefDraft = {
  action: RouteAction.Implement | RouteAction.Reply | RouteAction.Verify
  answer?: string
  goal: string
  scope: { in: string[]; out: string[] }
  design: {
    direction: string
    tokens: Record<string, string>
    layout: string
    states: string[]
  }
  files: { touching: string[] }
  storage?: string[]
  degradations: unknown[]
  acceptance: string[]
  risks: string[]
}

type MockPlanningInput = {
  prompt?: string
  goal?: string
  work?: Delegation
  implementationWork?: ScopedDelegation
  mode?: DesignMode
  existingPaths?: string[]
  currentVersion?: { seq: number; label: string; acceptance: string[] } | null
}

function planFor({ prompt = '', goal, work, implementationWork, existingPaths = [], currentVersion }: MockPlanningInput): BriefDraft {
  if (work) prompt = [goal, work.instruction, implementationWork?.instruction].filter(Boolean).join(' ')
  const key = detectTemplate(prompt)
  const wantsStyleOnly = /深蓝|蓝色/.test(prompt) && existingPaths.includes('src/style.css')
  const asksChange = /改成|改一下|加一|加个|删掉|去掉|做一|做个|创建|实现|新增|调整|换成|改为|改到/.test(prompt)
  const wantsVerify = /验收|校验|复核|检查|验证|符合.*标准/.test(prompt) && !asksChange
  const asksQuestion = /[?？]|吗|是否|对不对|为什么|怎么|如何/.test(prompt) ||
    /^(在吗|你好|hi|hello|吃饭了没|吃饭了吗)/i.test(prompt.trim())
  const wantsNewTemplate = /重新做|重做|从头做|换成.*(番茄钟|待办|清单)/.test(prompt)
  const unsupportedChange = currentVersion && !wantsStyleOnly && !wantsNewTemplate
  const answer = /^(你好|hi|hello|在吗)[！!。？?\s]*$/i.test(prompt.trim())
    ? '你好。可以让我检查当前版本的验收标准，或试试把主色改成深蓝。'
    : currentVersion
      ? `当前是 v${currentVersion.seq}「${currentVersion.label}」，有 ${currentVersion.acceptance.length} 条记录的验收标准。演示模型支持切换模板、调整为深蓝配色和静态核对。`
      : '项目还没有应用版本。演示模型可以创建番茄钟、待办清单或示例卡片。'

  const acceptanceByKey: Record<string, string[]> = {
    timer: [
      '源码文案包含「番茄钟」',
      '存在文案为「开始」的主按钮',
      '存在文案为「重置」的次要按钮',
      '存在「专注」「短休息」「长休息」三个预设时长',
    ],
    todo: [
      '源码文案包含「待办清单」',
      '存在文案为「添加」的按钮',
      '存在「全部」「未完成」「已完成」三个筛选项',
      '列表为空时展示空状态提示文案',
      '新增或修改待办后，重新打开发布链接仍可读取同一份数据',
    ],
    cards: [
      '源码文案包含「示例应用」',
      '存在一个可点击的按钮',
      '至少展示三张信息卡片',
    ],
  }

  const labels = { timer: '番茄钟', todo: '待办清单', cards: '示例应用' }
  const action = work ? RouteAction.Implement : wantsVerify ? RouteAction.Verify
    : (!asksChange && asksQuestion) || unsupportedChange ? RouteAction.Reply : RouteAction.Implement
  const acceptance = action !== RouteAction.Implement ? [] : wantsStyleOnly
    ? [...(currentVersion?.acceptance ?? []), '样式文件中主色为深蓝色调']
    : acceptanceByKey[key]

  return {
    action,
    ...(action === RouteAction.Reply ? { answer } : {}),
    goal: action === RouteAction.Verify ? '复核当前版本' : action === RouteAction.Reply ? '回答项目问题'
      : wantsStyleOnly ? '换用深蓝配色' : labels[key],
    scope: {
      in: action !== RouteAction.Implement ? [] : wantsStyleOnly ? ['调整配色与视觉样式', '保持现有交互不变'] : ['单页应用', '响应式布局', key === 'todo' ? '待办记录持久化' : '页面交互'],
      out: action !== RouteAction.Implement ? [] : [
        '登录与账号体系',
        '调用外部接口（预览禁止外网请求）',
      ],
    },
    design: {
      direction: '深色科技感，低饱和背景 + 单一高亮主色，信息层级靠间距而不是分割线',
      tokens: {
        bg: wantsStyleOnly ? '#06122b' : '#0b1020',
        surface: '#151c31',
        text: '#e8ecf7',
        primary: wantsStyleOnly ? '#1e4fd8' : '#5b8cff',
        danger: '#ff6b6b',
        radius: '16px',
        fontStack: "-apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif",
      },
      layout: '单列纵向布局，最大宽度 720px 居中，主操作区在首屏可见',
      states: ['初始态', '进行态', '空态'],
    },
    storage: key === 'todo' ? ['todos 表保存待办 ID、内容和完成状态。通过具名操作分页读取、添加、设置状态、删除。'] : undefined,
    files: {
      touching: wantsStyleOnly ? ['src/style.css'] : ['src/main.tsx', 'src/App.tsx', 'src/style.css', ...(key === 'todo' ? ['src/aiea-data.json'] : [])],
    },
    degradations: [],
    acceptance: [...new Set([...acceptance, ...(implementationWork?.acceptance ?? [])])],
    risks: ['交互正确性未自动验证，需要在预览里人工点一遍'],
  }
}

function engineerFor(payload: {
  brief?: Brief
  files?: { path: string; content: string }[]
  errors?: string[]
}): { toolCalls: unknown[]; summary: string } {
  const brief = payload.brief
  const existing = payload.files ?? []
  const hasCode = existing.some((f) => f.path === 'src/App.tsx')
  const goal = brief?.goal ?? ''
  const styleOnly = /深蓝|主色|配色|颜色/.test(goal) && hasCode

  if (styleOnly) {
    const css = existing.find((f) => f.path === 'src/style.css')
    if (css) {
      const next = css.content
        .replace(/--primary:\s*#[0-9a-fA-F]{3,8};/, '--primary: #1e4fd8;')
        .replace(/--bg:\s*#[0-9a-fA-F]{3,8};/, '--bg: #06122b;')
      return {
        toolCalls: [
          { tool: ToolKind.WriteFile, path: 'src/style.css', content: next },
          { tool: ToolKind.Command, command: 'npm run typecheck' },
          { tool: ToolKind.Finish, summary: '只调整了配色变量，交互逻辑保持不变。' },
        ],
        summary: '只调整了配色变量，交互逻辑保持不变。',
      }
    }
  }

  const files = templateByKey(detectTemplate(goal))
  return {
    toolCalls: [
      ...Object.entries(files).map(([path, content]) => ({ tool: ToolKind.WriteFile, path, content })),
      { tool: ToolKind.Command, command: 'npm run typecheck' },
      { tool: ToolKind.Finish, summary: '按 Brief 生成了入口、页面组件与样式文件。' },
    ],
    summary: '按 Brief 生成了入口、页面组件与样式文件。',
  }
}

function reviewFor(payload: {
  acceptance?: string[]
  buildOk?: boolean
  textCandidates?: string
  textCandidatesTruncated?: boolean
}) {
  const text = payload.textCandidates ?? ''
  const items = (payload.acceptance ?? []).map((criterion) => {
    if (payload.buildOk === false) {
      return { criterion, status: ReviewStatus.Fail, reason: '构建失败' }
    }
    const quoted = [...criterion.matchAll(/「([^」]+)」/g)].map((match) => match[1])
    const missing = quoted.filter((label) => !text.includes(label))
    if (missing.length > 0 && !payload.textCandidatesTruncated && /文案/.test(criterion)) {
      return { criterion, status: ReviewStatus.Fail, reason: `源码文案候选中缺少「${missing.join('、')}」` }
    }
    if (quoted.length > 0 && missing.length === 0 && /^源码文案/.test(criterion)) {
      return { criterion, status: ReviewStatus.Pass, reason: `源码文案候选包含「${quoted.join('、')}」` }
    }
    return {
      criterion,
      status: ReviewStatus.Unverified,
      reason: quoted.length > 0 && missing.length === 0 ? '源码有对应文案，界面表现待浏览器验证' : '现有证据不足，待人工验证',
    }
  })
  return { items }
}

function routeFor(payload: MockPlanningInput & {
  receiver?: AgentRole
  paths?: string[]
  evidence?: Parameters<typeof consultationFor>[0]['evidence']
  priorDesigns?: { id: number; goal: string }[]
  conversation?: { currentMessage?: string; events?: { speaker: string; content: string }[] }
}) {
  const prompt = (payload.conversation?.currentMessage ?? '').replace(MENTION_PATTERN, '').trim()
  const receiver = payload.receiver ?? Actor.Leader
  const plan = planFor({ ...payload, prompt, existingPaths: payload.paths })
  const work = {
    title: plan.goal,
    instruction: prompt || '说明当前项目和团队分工',
    acceptance: [],
    paths: plan.files.touching,
  }
  if (!prompt) {
    return { action: RouteAction.Reply, reply: '我在。我可以先帮你理清目标，再请合适的成员参与。' }
  }
  if (/刚才|之前|上一轮/.test(prompt) && /我.*说|我.*提/.test(prompt)) {
    const previous = payload.conversation?.events?.findLast((item) => item.speaker === '用户')
    if (previous) return { action: RouteAction.Reply, reply: `你上一条说的是「${previous.content}」。` }
  }
  if (plan.action === RouteAction.Verify) {
    return { action: RouteAction.Verify, work: { ...work, title: '核对当前版本的验收标准' } }
  }
  const planningWork = { title: '确定页面结构、交互状态和验收项', instruction: work.instruction }
  const previous = payload.priorDesigns?.[0]
  if (/只.*方案|先.*设计|只.*设计|只.*规划/.test(prompt) && !/再.*实现|再.*开发/.test(prompt) && receiver !== Actor.Reviewer) {
    const goal = planFor({ goal: prompt, work: planningWork }).goal
    return { action: RouteAction.Design, goal, plan: { work: planningWork } }
  }
  const reuse = previous && /继续|接着|按.*方案|自己.*开发|自己.*实现/.test(prompt)
  if ((plan.action === RouteAction.Implement || reuse) && receiver !== Actor.Reviewer) {
    const focused = !!payload.currentVersion && /换用深蓝配色/.test(plan.goal)
    return {
      action: RouteAction.Implement,
      goal: reuse ? previous.goal : plan.goal,
      work: {
        ...work,
        title: focused ? '调整主色并保留当前交互' : '实现规格中的页面和交互',
        instruction: reuse ? '按会话中选定的规格实现页面和交互。' : work.instruction,
        acceptance: focused ? ['样式文件中主色为深蓝色调'] : [],
      },
      design: reuse ? { strategy: DesignStrategy.Reuse, designId: previous.id }
        : focused ? { strategy: DesignStrategy.Direct } : { strategy: DesignStrategy.Plan, work: planningWork },
      review: !focused,
      ...(reuse && /[？?]/.test(prompt) ? { message: '实现由团队负责，我会安排按现有方案继续开发。' } : {}),
    }
  }
  if (receiver !== Actor.Leader) {
    return { action: RouteAction.Reply, ...consultationFor({ evidence: payload.evidence }) }
  }
  return { action: RouteAction.Reply, reply: plan.answer ?? '可以先一起确认要实现的应用和目标。' }
}

function consultationFor(payload: {
  evidence?: { version?: number; fileTree?: string[]; currentVersion?: { seq: number; label: string }; acceptance?: string[] }
}) {
  const evidence = payload.evidence
  const version = evidence?.version ?? evidence?.currentVersion?.seq
  const paths = evidence?.fileTree?.slice(0, 4)
  const findings = paths?.length ? `我看到了 ${paths.join('、')}。`
    : evidence?.acceptance?.length ? `当前快照记录了 ${evidence.acceptance.length} 条验收标准。`
      : evidence?.currentVersion?.label ? `快照目标是「${evidence.currentVersion.label}」。` : ''
  return {
    reply: [version ? `当前快照是 v${version}。` : '项目还没有快照。', findings,
      '这段答复来自演示模型；需要完整的代码分析时可配置真实模型。'].filter(Boolean).join(''),
  }
}

export function createMockProvider(): LLMProvider {
  return {
    name: 'mock provider · 未配置模型',
    kind: 'mock',
    async complete({ role, user }: CompleteRequest): Promise<CompleteResult> {
      const mode = parse<{ phase?: AgentPhase }>(user, {}).phase
      const response = (() => {
        if (mode === AgentPhase.Consult) return consultationFor(parse<Parameters<typeof consultationFor>[0]>(user, {}))
        if (mode === AgentPhase.Route) return routeFor(parse<Parameters<typeof routeFor>[0]>(user, {}))
        if (mode === AgentPhase.Checkpoint) {
          const payload = parse<{
            canRepair?: boolean
            review?: { items: { status: ReviewStatus; reason: string }[]; summary: string }
          }>(user, {})
          const items = payload.review?.items ?? []
          const failures = items.map((item, index) => item.status === ReviewStatus.Fail ? index : -1)
            .filter((index) => index >= 0).slice(0, 10)
          if (payload.canRepair && failures.length) {
            return { action: ReviewDecision.Repair, checks: failures, explanation: items[failures[0]].reason }
          }
          const waiting = items.some((item) => item.status === ReviewStatus.Unverified)
          return { action: ReviewDecision.Deliver, explanation: waiting ? '剩余交互项需要在预览里实际操作确认。' : '已汇总当前候选版本的验收结果。' }
        }
        if (role === Actor.Planner) {
          const payload = parse<MockPlanningInput>(user, {})
          const brief = planFor(payload)
          return { ...brief, ...(payload.mode === DesignMode.DesignOnly ? { message: brief.design.direction } : {}) }
        }
        if (role === Actor.Engineer) return engineerFor(parse<Parameters<typeof engineerFor>[0]>(user, {}))
        return reviewFor(parse<Parameters<typeof reviewFor>[0]>(user, {}))
      })()
      return { text: JSON.stringify(response), model: 'mock' }
    },
  }
}

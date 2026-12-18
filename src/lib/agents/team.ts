import { AGENTS, Actor, type AgentRole } from '../event-types'

export type { AgentRole } from '../event-types'
export type Specialist = Exclude<AgentRole, Actor.Leader>

export const TEAM = {
  [Actor.Leader]: { key: 'leader', name: '林岚', role: '团队领导', color: '#f1ad68', duty: '分派任务、权衡复验和修复' },
  [Actor.Planner]: { key: 'planner', name: '顾言', role: '架构师', color: '#a492ff', duty: '制定设计和验收标准' },
  [Actor.Engineer]: { key: 'engineer', name: '沈舟', role: '工程师', color: '#79a6ff', duty: '实现功能并检查构建' },
  [Actor.Reviewer]: { key: 'reviewer', name: '苏禾', role: '测试专员', color: '#61dca7', duty: '按证据复核与反馈' },
} as const

const ALIASES = new Map<string, AgentRole>(AGENTS.flatMap((role) => {
  const member = TEAM[role]
  return [member.key, member.name, member.role].map((name) => [name, role] as const)
}))

const names = [...ALIASES.keys()].join('|')
export const MENTION_PATTERN = new RegExp(`@\\s*(${names})(?![A-Za-z0-9_])`, 'gi')
export const MENTION_TOKEN_PATTERN = new RegExp(`(@\\s*(?:${names})(?![A-Za-z0-9_]))`, 'gi')

export function isAgentRole(value: unknown): value is AgentRole {
  return typeof value === 'number' && Object.hasOwn(TEAM, value)
}

export function parseMention(text: string): AgentRole | null {
  const match = text.matchAll(MENTION_PATTERN).next().value
  return match ? ALIASES.get(match[1].toLowerCase()) ?? null : null
}

export function matchingMembers(query: string) {
  const normalized = query.toLowerCase()
  return AGENTS.filter((key) => {
    const member = TEAM[key]
    return !query || member.key.startsWith(normalized) || member.name.startsWith(query) || member.role.includes(query)
  })
}

export function actorName(actor: Actor): string {
  if (isAgentRole(actor)) return TEAM[actor].name
  if (actor === Actor.User) return '用户'
  return actor === Actor.Builder ? '构建器' : '系统'
}

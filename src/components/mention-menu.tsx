'use client'

import { type CSSProperties } from 'react'
import { matchingMembers, MENTION_TOKEN_PATTERN, TEAM, type AgentRole } from '@/lib/agents/team'

export function Avatar({ name, color, size = 24 }: { name: string; color: string; size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="flex shrink-0 items-center justify-center rounded-[35%] bg-[color-mix(in_srgb,var(--member-color)_32%,white)] font-semibold text-[color-mix(in_srgb,var(--member-color)_33%,#192820)]"
      style={{ width: size, height: size, fontSize: size * 0.43, '--member-color': color } as CSSProperties}
    >
      {Array.from(name)[0]}
    </span>
  )
}

export function MentionMenu({
  query,
  activeIndex,
  onPick,
}: {
  query: string
  activeIndex: number
  onPick: (key: AgentRole) => void
}) {
  const members = matchingMembers(query)

  return (
    <div className="mention-menu popover-surface" aria-label="团队成员">
      <div className="border-b border-[var(--line)] px-3 py-2 text-xs font-semibold text-[var(--muted)]">团队成员</div>
      {members.length === 0 ? (
        <p className="px-3 py-2 text-sm text-[var(--muted)]">没有匹配的成员</p>
      ) : (
        <ul className="max-h-[min(250px,40dvh)] overflow-auto p-1">
          {members.map((key, index) => {
            const member = TEAM[key]
            return (
              <li key={key}>
                <button
                  type="button"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => onPick(key)}
                  className={`flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left ${index === activeIndex ? 'bg-[var(--accent)]' : 'hover:bg-[var(--bg)]'}`}
                >
                  <Avatar name={member.name} color={member.color} size={27} />
                  <span className="min-w-0 flex-1">
                    <span className="text-sm font-semibold">{member.name}</span>
                    <span className="ml-2 text-xs text-[var(--muted)]">{member.role}</span>
                    <span className="mt-0.5 block truncate text-xs text-[var(--muted)]">{member.duty}</span>
                  </span>
                  {index === activeIndex ? <span aria-hidden="true" className="text-xs text-[var(--muted)]">↵</span> : null}
                </button>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

export function renderMentions(text: string) {
  return text.split(MENTION_TOKEN_PATTERN).map((part, index) =>
    index % 2 === 1 ? (
      <span key={index} className="rounded bg-[#d8e8dd] px-1 py-0.5 font-medium text-[var(--primary)]">{part}</span>
    ) : part,
  )
}

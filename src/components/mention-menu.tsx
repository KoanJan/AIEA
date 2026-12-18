'use client'

import { useLayoutEffect, useState, type RefObject } from 'react'

import { matchingMembers, MENTION_TOKEN_PATTERN, TEAM, type AgentRole } from '@/lib/agents/team'

export function Avatar({ name, color, size = 24 }: { name: string; color: string; size?: number }) {
  return (
    <span
      className="flex shrink-0 items-center justify-center rounded-full font-medium"
      style={{
        width: size,
        height: size,
        background: `${color}22`,
        border: `1px solid ${color}55`,
        color,
        fontSize: size * 0.45,
      }}
    >
      {name.slice(0, 1)}
    </span>
  )
}

/** 输入框里打 `@` 弹出的组成员列表，支持上下键与回车选择 */
export function MentionMenu({
  query,
  activeIndex,
  onPick,
  anchor,
}: {
  query: string
  activeIndex: number
  onPick: (key: AgentRole) => void
  anchor: RefObject<HTMLTextAreaElement | null>
}) {
  // 固定定位：聊天列是 overflow 容器，absolute 会被裁掉顶部的标题与首个成员
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number } | null>(null)

  useLayoutEffect(() => {
    const el = anchor.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    // 上方空间不够就翻到输入框下方，避免菜单被视口顶部裁掉
    const width = Math.min(292, window.innerWidth - 24)
    const left = Math.min(window.innerWidth - width - 12, Math.max(12, rect.left))
    setPos(
      rect.top >= 288
        ? { left, bottom: window.innerHeight - rect.top + 8 }
        : { left, top: rect.bottom + 8 },
    )
  }, [anchor])

  const members = matchingMembers(query)

  if (!pos) return null

  return (
    <div
      className="fixed z-50 overflow-hidden rounded-xl border border-white/10 bg-[#141a29] shadow-2xl"
      style={{ left: pos.left, width: "min(292px, calc(100vw - 24px))", top: pos.top, bottom: pos.bottom }}
    >
      <div className="border-b border-white/5 px-3 py-1.5 text-[11px] text-[var(--muted)]">组成员</div>
      {members.length === 0 ? (
        <p className="px-3 py-3 text-[11px] text-white/30">没有匹配的成员</p>
      ) : (
        <ul className="overflow-auto py-1" style={{ maxHeight: 272 }}>
          {members.map((key, index) => {
            const member = TEAM[key]
            return <li key={key}>
              <button
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => onPick(key)}
                className={`flex w-full items-center gap-2 px-3 py-2 text-left transition ${
                  index === activeIndex ? 'bg-white/[0.08]' : 'hover:bg-white/[0.04]'
                }`}
              >
                <Avatar name={member.name} color={member.color} />
                <span className="min-w-0 flex-1">
                  <span className="text-[12px] text-white/85">{member.name}</span>
                  <span className="ml-2 text-[11px] text-white/45">{member.role}</span>
                  <span className="mt-0.5 block truncate text-[10px] text-white/40">{member.duty}</span>
                </span>
                {index === activeIndex ? <span className="text-[11px] text-white/40">⏎</span> : null}
              </button>
            </li>
          })}
        </ul>
      )}
    </div>
  )
}

/** 把正文里的 @成员 渲染成小标签 */
export function renderMentions(text: string) {
  const parts = text.split(MENTION_TOKEN_PATTERN)
  return parts.map((part, index) =>
    index % 2 === 1 ? (
      <span
        key={index}
        className="mx-0.5 inline-flex items-center rounded bg-[var(--primary)]/20 px-1.5 py-0.5 text-[12px] text-[#a8c0ff]"
      >
        {part}
      </span>
    ) : (
      <span key={index}>{part}</span>
    ),
  )
}

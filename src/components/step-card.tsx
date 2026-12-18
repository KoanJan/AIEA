'use client'

import { useState } from 'react'
import { Actor, EventStatus, EventType } from '@/lib/event-types'
import { isAgentRole, TEAM } from '@/lib/agents/team'
import { Avatar } from './mention-menu'
import { eventDetails, TERMINAL, type EventItem, type TaskItem } from './types'

const stepsToShow = new Set([
  EventType.HandoffSummary, EventType.Artifact, EventType.Review, EventType.VersionCreated,
])

export function isCollaborationStep(event: EventItem) {
  return event.actor !== Actor.Builder && stepsToShow.has(event.type)
}

export function StepCard({
  task, events, onViewVersion,
}: {
  task: TaskItem
  events: EventItem[]
  onViewVersion: (versionId: string) => void
}) {
  const active = !TERMINAL.includes(task.state)
  const [expanded, setExpanded] = useState(active)
  const steps = events.filter(isCollaborationStep)
  const latestCall = events.at(-1)
  const activeMember = active && latestCall?.type === EventType.Progress && latestCall.status === EventStatus.Running
    && isAgentRole(latestCall.actor) ? TEAM[latestCall.actor] : null
  const people = new Set(steps.flatMap((event) => [event.actor, event.recipient]).filter(isAgentRole))
  if (steps.length === 0 && !activeMember) return null

  return (
    <section className="ml-1 rounded-2xl border border-white/8 bg-white/[0.025]">
      <div className="flex min-w-0 items-center">
        <button
          type="button"
          onClick={() => setExpanded((value) => !value)}
          aria-expanded={expanded}
          className="flex min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left text-[12px]"
        >
          {people.size > 0 ? (
            <span className="flex shrink-0 -space-x-1" aria-label={[...people].map((role) => TEAM[role].name).join('、')}>
              {[...people].map((role) => (
                <Avatar key={role} name={TEAM[role].name} color={TEAM[role].color} size={19} />
              ))}
            </span>
          ) : null}
          <span className="min-w-0 truncate text-white/75">
            协作记录
            {steps.length > 0 ? ` · ${steps.length} 项` : ''}
          </span>
          <span className={`ml-auto text-white/35 transition ${expanded ? 'rotate-180' : ''}`} aria-hidden="true">⌄</span>
        </button>
      </div>

      {activeMember && latestCall ? (
        <p className="px-3 pb-2 text-[11px] text-white/50">{activeMember.name} · {latestCall.title}</p>
      ) : null}

      {expanded && steps.length > 0 ? (
        <ol className="ml-4 space-y-3 border-l border-white/10 pb-3 pl-3 pr-3">
          {steps.map((event) => {
            const source = isAgentRole(event.actor) ? TEAM[event.actor].name : null
            const target = event.recipient ? TEAM[event.recipient].name : null
            const versionId = event.type === EventType.VersionCreated && event.data_json
              ? (JSON.parse(event.data_json) as { versionId: string }).versionId : null
            const details = versionId ? null : eventDetails(event)
            return (
              <li key={event.id} className="relative text-[11px] leading-relaxed">
                <span className={`absolute -left-4 top-[6px] h-1.5 w-1.5 rounded-full ${event.status === EventStatus.Failed ? 'bg-[var(--danger)]' : 'bg-white/25'}`} />
                {source ? (
                  <div className="mb-0.5 text-white/45">{source}{target ? ` → ${target}` : ''}</div>
                ) : null}
                {versionId ? (
                  <button onClick={() => onViewVersion(versionId)} className="text-left text-[#a8c0ff] hover:underline">
                    {event.title} · 打开预览
                  </button>
                ) : (
                  <div className={event.status === EventStatus.Failed ? 'text-[var(--danger)]' : 'text-white/75'}>{event.title}</div>
                )}
                {details ? (
                  <details className="mt-0.5 text-white/45">
                    <summary className="cursor-pointer hover:text-white/75">查看详情</summary>
                    <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded bg-black/25 p-2">{details}</pre>
                  </details>
                ) : null}
              </li>
            )
          })}
        </ol>
      ) : null}
    </section>
  )
}

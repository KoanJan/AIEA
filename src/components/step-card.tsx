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
  const [expanded, setExpanded] = useState(false)
  const steps = events.filter(isCollaborationStep)
  const latestCall = events.at(-1)
  const activeMember = active && latestCall?.type === EventType.Progress && latestCall.status === EventStatus.Running
    && isAgentRole(latestCall.actor) ? TEAM[latestCall.actor] : null
  const people = new Set(steps.flatMap((event) => [event.actor, event.recipient]).filter(isAgentRole))
  if (steps.length === 0 && !activeMember) return null

  return (
    <section className="rounded-lg border border-[var(--line)] bg-[var(--surface)]">
      <button
        type="button"
        onClick={() => setExpanded((value) => !value)}
        aria-expanded={expanded}
        className="flex w-full min-w-0 items-center gap-2 rounded-lg px-3 py-2.5 text-left hover:bg-[var(--surface-subtle)]"
      >
        {people.size > 0 ? (
          <span className="flex shrink-0 -space-x-1" aria-label={[...people].map((role) => TEAM[role].name).join('、')}>
            {[...people].map((role) => (
              <Avatar key={role} name={TEAM[role].name} color={TEAM[role].color} size={19} />
            ))}
          </span>
        ) : null}
        <span className="min-w-0 flex-1 truncate text-sm font-semibold">协作记录</span>
        {steps.length > 0 ? (
          <span className="shrink-0 text-xs tabular-nums text-[var(--muted)]">{steps.length} 项</span>
        ) : null}
        <span
          aria-hidden="true"
          className={`shrink-0 text-sm text-[var(--muted)] motion-safe:transition-transform ${expanded ? 'rotate-180' : ''}`}
        >
          ⌄
        </span>
      </button>

      {activeMember && latestCall ? (
        <p className="flex flex-wrap gap-x-2 px-3 pb-2 text-xs leading-relaxed text-[var(--muted)]">
          <span className="font-medium text-[var(--text)]">{activeMember.name}</span>
          <span>{latestCall.title}</span>
        </p>
      ) : null}

      {expanded && steps.length > 0 ? (
        <div className="border-t border-[var(--line)] py-3">
          <ol className="ml-4 space-y-4 border-l border-[var(--line)] pl-4 pr-3">
            {steps.map((event) => {
              const source = isAgentRole(event.actor) ? TEAM[event.actor].name : null
              const target = event.recipient ? TEAM[event.recipient].name : null
              const versionId = event.type === EventType.VersionCreated && event.data_json
                ? (JSON.parse(event.data_json) as { versionId: string }).versionId : null
              const details = versionId ? null : eventDetails(event)
              const failed = event.status === EventStatus.Failed

              return (
                <li key={event.id} className="relative [overflow-wrap:anywhere]">
                  <span
                    aria-hidden="true"
                    className={`absolute -left-5 top-[7px] size-1.5 rounded-full ring-2 ring-[var(--surface)] ${failed ? 'bg-[var(--danger)]' : 'bg-[#91a99a]'}`}
                  />
                  {source ? (
                    <div className="mb-0.5 text-xs leading-[18px] text-[var(--text)]">
                      {source}{target ? ` → ${target}` : ''}
                    </div>
                  ) : null}
                  <p className={`text-xs font-normal italic leading-relaxed ${failed ? 'text-[var(--danger)]' : 'text-[var(--muted)]'}`}>
                    {event.title}
                  </p>
                  {versionId ? (
                    <button
                      type="button"
                      aria-label={`打开预览 · ${event.title}`}
                      onClick={() => onViewVersion(versionId)}
                      className="mt-1 text-xs font-medium text-[var(--primary)] hover:underline"
                    >
                      打开预览 <span aria-hidden="true">↗</span>
                    </button>
                  ) : null}
                  {details ? (
                    <details className="group mt-1">
                      <summary className="inline-flex items-center gap-1 rounded text-xs font-medium text-[var(--muted)] hover:text-[var(--text)]">
                        <span aria-hidden="true" className="group-open:rotate-90">›</span>
                        查看详情
                      </summary>
                      <div className="mt-1.5 max-h-56 overflow-auto whitespace-pre-wrap rounded-md bg-[var(--bg)] px-2.5 py-2 text-[13px] leading-relaxed text-[var(--muted)]">
                        {details}
                      </div>
                    </details>
                  ) : null}
                </li>
              )
            })}
          </ol>
        </div>
      ) : null}
    </section>
  )
}

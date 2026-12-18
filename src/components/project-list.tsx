import Link from 'next/link'
import { getVersion, listProjects } from '@/lib/db/repo'
import { DeleteProjectButton } from './delete-project'

function timeAgo(ms: number): string {
  const diff = Date.now() - ms
  const minutes = Math.floor(diff / 60000)
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return `${minutes} 分钟前`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} 小时前`
  return `${Math.floor(hours / 24)} 天前`
}

export function ProjectList({ heading: Heading = 'h2', className }: {
  heading?: 'h1' | 'h2'
  className?: string
}) {
  const projects = listProjects().map((project) => ({
    ...project,
    current: project.current_version_id ? getVersion(project.id, project.current_version_id) : null,
  }))

  return (
    <section className={className} aria-labelledby="projects-title">
      <div className="mb-4 flex items-baseline gap-3">
        <Heading id="projects-title" className={Heading === 'h1' ? 'text-3xl font-semibold tracking-tight' : 'text-xl font-semibold'}>
          我的应用
        </Heading>
        <span className="text-sm text-[var(--muted)]">{projects.length} 个</span>
      </div>

      {projects.length === 0 ? (
        <p className="rounded-xl border border-dashed border-[var(--line)] px-5 py-9 text-center text-sm text-[var(--muted)]">
          还没有应用。创建后，它会出现在这里。
        </p>
      ) : (
        <ul className="project-grid">
          {projects.map((project) => (
            <li key={project.id} className="project-card">
              <Link href={`/project/${project.id}`} className="project-link">
                <span className="mb-3 flex items-center gap-2">
                  <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-lg bg-[var(--accent)] text-sm font-semibold text-[var(--primary)]">
                    {Array.from(project.name.trim())[0]?.toUpperCase() || 'A'}
                  </span>
                  {project.published_version_id ? (
                    <span className="status-pill"><span className="status-dot" />已发布</span>
                  ) : null}
                </span>
                <span className="block truncate text-base font-semibold" title={project.name}>{project.name}</span>
                <span className="mt-1 flex flex-wrap items-center gap-x-2 text-xs leading-relaxed text-[var(--muted)]">
                  <span>{project.current ? `v${project.current.seq}` : '尚未生成'}</span>
                  <span aria-hidden="true">·</span>
                  <span>{timeAgo(project.current?.created_at ?? project.created_at)}</span>
                </span>
              </Link>
              <details className="project-menu">
                <summary aria-label={`${project.name}的更多操作`} className="ui-button ui-icon ui-quiet">⋯</summary>
                <div className="popover-surface absolute right-0 top-full mt-1 w-max p-1">
                  <DeleteProjectButton projectId={project.id} projectName={project.name} />
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

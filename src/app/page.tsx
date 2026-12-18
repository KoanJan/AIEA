import Link from 'next/link'
import { redirect } from 'next/navigation'
import { NewProject } from '@/components/new-project'
import { DeleteProjectButton } from '@/components/delete-project'
import { listProjects, listVersions } from '@/lib/db/repo'
import { hasSession } from '@/lib/security/session'

export const dynamic = 'force-dynamic'

function timeAgo(ms: number): string {
  const diff = Date.now() - ms
  const minutes = Math.floor(diff / 60000)
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return `${minutes} 分钟前`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} 小时前`
  return `${Math.floor(hours / 24)} 天前`
}

export default async function HomePage() {
  if (!(await hasSession())) redirect('/unlock')

  const projects = listProjects().map((project) => {
    const versions = listVersions(project.id)
    return {
      ...project,
      versionCount: versions.length,
      current: versions.find((v) => v.id === project.current_version_id) ?? null,
    }
  })

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-5xl flex-col gap-8 px-6 py-12">
      <header className="flex flex-col gap-3">
        <div className="flex items-center gap-3">
          <span className="h-2.5 w-2.5 rounded-full bg-[var(--ok)]" />
          <h1 className="text-2xl font-semibold tracking-tight">AIEA</h1>
          <span className="rounded-full border border-white/10 px-2.5 py-0.5 text-[11px] text-[var(--muted)]">
            多智能体 · 真实构建 · 可回滚
          </span>
        </div>
        <p className="max-w-2xl text-sm leading-relaxed text-[var(--muted)]">
          描述一个页面，Planner 收敛设计规范与验收标准，Engineer 按契约写代码，Reviewer 只依据客观产物逐条判定。
          每次成功构建都会产生一个可回滚版本，也可以一键发布成公开链接。
        </p>
      </header>

      <NewProject />

      <section className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between">
          <h2 className="text-sm font-medium text-white/70">我的应用</h2>
          <span className="text-xs text-[var(--muted)]">{projects.length} 个</span>
        </div>

        {projects.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-white/10 p-8 text-center text-sm text-[var(--muted)]">
            还没有应用，先在上面写一句话。
          </p>
        ) : (
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {projects.map((project) => (
              <li key={project.id}
                className="flex flex-col rounded-2xl border border-white/10 bg-white/[0.02] transition hover:border-[var(--primary)]/50 hover:bg-white/[0.05]">
                <Link
                  href={`/project/${project.id}`}
                  className="flex flex-1 flex-col gap-3 p-5 pb-2"
                >
                  <div className="flex items-start justify-between gap-3">
                    <span className="text-base font-medium">{project.name}</span>
                    {project.published_version_id ? (
                      <span className="rounded-full bg-[var(--ok)]/15 px-2 py-0.5 text-[11px] text-[var(--ok)]">
                        已发布
                      </span>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--muted)]">
                    <span>{project.versionCount} 个版本</span>
                    {project.current ? <span className="truncate">当前 v{project.current.seq}</span> : <span>尚未生成</span>}
                    <span>·</span>
                    <span>{timeAgo(project.current?.created_at ?? project.created_at)}</span>
                  </div>
                  <div className="truncate text-xs text-white/35">
                    {project.current?.label ?? '等待第一条需求'}
                  </div>
                </Link>
                <div className="flex justify-end px-3 pb-3">
                  <DeleteProjectButton projectId={project.id} projectName={project.name} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <footer className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-white/5 pt-5 text-[11px] text-white/25">
        <span>生成的应用运行在 sandbox iframe 中：无 localStorage、无外网请求。</span>
        <span>持久化由平台承担：项目、版本、对话、发布记录都在服务端。</span>
      </footer>
    </main>
  )
}

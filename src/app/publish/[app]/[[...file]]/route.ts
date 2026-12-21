import { AppDataEnvironment, appDataGeneration, getAppDataManifest } from '@/lib/app-data/store'
import { issueAppDataTicket } from '@/lib/app-data/ticket'
import { getBuiltVersion } from '@/lib/builder/cache'
import { getProjectBySlug, getVersion } from '@/lib/db/repo'
import { SHELL_CSP, escapeHtml, renderPublishedShell } from '@/lib/shell'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** 公网发布页：无需访问码，访客共享该应用的正式数据。 */
export async function GET(_req: Request, ctx: { params: Promise<{ app: string; file?: string[] }> }) {
  const { app } = await ctx.params
  const project = getProjectBySlug(app)

  if (!project) {
    return new Response('应用不存在', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } })
  }
  if (!project.published_version_id) {
    return new Response('该应用尚未发布', {
      status: 404,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    })
  }

  const version = getVersion(project.id, project.published_version_id)
  const built = await getBuiltVersion(project.id, project.published_version_id)

  if (!built || !built.ok) {
    return new Response(
      `<!doctype html><meta charset="utf-8"><body style="font-family:-apple-system,sans-serif;background:#0b1020;color:#e8ecf7;padding:32px">
      <h3>该发布版本的产物不可用</h3>
      <p style="color:#8b97b5">构建结果没有通过校验，或产物缓存已失效。请回到工作区重新发布。</p></body>`,
      { status: 500, headers: { 'content-type': 'text/html; charset=utf-8' } },
    )
  }

  const data = version && getAppDataManifest(project.id, version.id)
    ? {
      instance: crypto.randomUUID(),
      ticket: issueAppDataTicket({
        projectId: project.id, versionId: version.id, environment: AppDataEnvironment.Published,
        generation: appDataGeneration(project.id),
      }),
    }
    : null
  const html = renderPublishedShell({
    data,
    name: project.name,
    appHtml: built.html,
    versionLabel: version ? `v${version.seq} · ${version.label}` : '已发布版本',
  })

  return new Response(html, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'content-security-policy': SHELL_CSP,
      'x-content-type-options': 'nosniff',
    },
  })
}

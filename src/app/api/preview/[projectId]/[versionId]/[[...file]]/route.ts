import { embedAppData } from '@/lib/app-data/embed'
import { AppDataEnvironment, appDataGeneration, getAppDataManifest } from '@/lib/app-data/store'
import { issueAppDataTicket } from '@/lib/app-data/ticket'
import { getBuiltVersion } from '@/lib/builder/cache'
import { APP_CSP, escapeHtml } from '@/lib/shell'
import { guard } from '@/lib/api'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * 工作区发起的 iframe 导航使用访问会话；载入后的应用由 CSP 沙箱隔离。
 */
export async function GET(
  req: Request,
  ctx: { params: Promise<{ projectId: string; versionId: string; file?: string[] }> },
) {
  const denied = await guard()
  if (denied) return denied
  const { projectId, versionId } = await ctx.params
  const built = await getBuiltVersion(projectId, versionId)

  if (!built) {
    return new Response('未找到该版本的产物', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } })
  }

  if (!built.ok) {
    const body = `<!doctype html><meta charset="utf-8"><body style="font-family:-apple-system,sans-serif;background:#0b1020;color:#e8ecf7;padding:24px">
<h3 style="margin:0 0 12px">这个版本构建没有通过</h3>
<pre style="white-space:pre-wrap;color:#ff6b6b;font-size:12px">${escapeHtml(
      built.errors.map((e) => `${e.file ?? 'unknown'}:${e.line ?? '?'} ${e.message}`).join('\n'),
    )}</pre></body>`
    return new Response(body, {
      status: 422,
      headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' },
    })
  }

  const instance = new URL(req.url).searchParams.get('instance')
  const data = instance && /^[a-zA-Z0-9_-]{1,80}$/.test(instance) && getAppDataManifest(projectId, versionId)
    ? {
      instance,
      ticket: issueAppDataTicket({
        projectId, versionId, environment: AppDataEnvironment.Preview,
        generation: appDataGeneration(projectId),
      }),
    }
    : null
  return new Response(embedAppData(built.html, data), {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      'content-security-policy': `${APP_CSP}; sandbox allow-scripts allow-forms allow-modals allow-popups; frame-ancestors 'self'`,
      'x-content-type-options': 'nosniff',
    },
  })
}

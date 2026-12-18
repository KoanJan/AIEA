import { guard, notFound } from '@/lib/api'
import { getVersion, getVersionFiles } from '@/lib/db/repo'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(_req: Request, ctx: { params: Promise<{ id: string; vid: string }> }) {
  const denied = await guard()
  if (denied) return denied
  const { id, vid } = await ctx.params
  const version = getVersion(id, vid)
  if (!version) return notFound('版本不存在')

  const files = Object.entries(getVersionFiles(id, version.id)).map(([path, content]) => ({ path, content }))
  return Response.json({ files }, { headers: { 'cache-control': 'no-store' } })
}

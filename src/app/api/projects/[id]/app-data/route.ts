import { guard, notFound } from '@/lib/api'
import { resetAppData, withAppData } from '@/lib/app-data/store'
import { getProject } from '@/lib/db/repo'

export const runtime = 'nodejs'

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const denied = await guard()
  if (denied) return denied
  const { id } = await ctx.params

  try {
    return await withAppData(id, async () => {
      if (!getProject(id)) return notFound('应用不存在')
      resetAppData(id)
      return new Response(null, { status: 204 })
    })
  } catch {
    return Response.json({ error: { message: '清空应用数据失败，请重试' } }, { status: 409 })
  }
}

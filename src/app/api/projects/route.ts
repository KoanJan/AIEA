import { badRequest, guard } from '@/lib/api'
import { createProject, enqueueMessage, listProjects, listVersions, makeSlug } from '@/lib/db/repo'
import { startTask } from '@/lib/orchestrator/runner'
import { parseMention } from '@/lib/agents/team'
import { after } from 'next/server'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const denied = await guard()
  if (denied) return denied

  const projects = listProjects().map((p) => {
    const versions = listVersions(p.id)
    return {
      id: p.id,
      name: p.name,
      slug: p.slug,
      createdAt: p.created_at,
      versionCount: versions.length,
      currentVersion: versions.find((v) => v.id === p.current_version_id) ?? null,
      published: Boolean(p.published_version_id),
    }
  })
  return Response.json({ projects })
}

export async function POST(req: Request) {
  const denied = await guard()
  if (denied) return denied

  const body = ((await req.json().catch(() => null)) ?? {}) as { name?: unknown; prompt?: unknown }
  const name = typeof body.name === 'string' && body.name.trim() ? body.name.trim().slice(0, 40) : '未命名应用'
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : ''
  if (prompt.length > 6000) return badRequest('单条需求最多 6000 字')

  const project = createProject(name, makeSlug(name))

  const taskId = prompt ? enqueueMessage(project, prompt, parseMention(prompt)).taskId : null
  if (taskId) after(() => startTask(taskId))

  return Response.json({ project: { id: project.id, name: project.name, slug: project.slug }, taskId }, { status: 201 })
}

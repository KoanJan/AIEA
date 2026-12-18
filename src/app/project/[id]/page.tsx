import { notFound, redirect } from 'next/navigation'
import { Workspace } from '@/components/workspace'
import { getProject } from '@/lib/db/repo'
import { hasSession } from '@/lib/security/session'

export const dynamic = 'force-dynamic'

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  if (!(await hasSession())) redirect('/unlock')
  const { id } = await params
  const project = getProject(id)
  if (!project) notFound()

  return <Workspace projectId={project.id} projectName={project.name} />
}

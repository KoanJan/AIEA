import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { AppHeader } from '@/components/app-header'
import { ProjectList } from '@/components/project-list'
import { hasSession } from '@/lib/security/session'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: '我的应用 · AIEA' }

export default async function ProjectsPage() {
  if (!(await hasSession())) redirect('/unlock')

  return (
    <>
      <AppHeader>
        <Link href="/" className="ui-button ui-primary">新建应用</Link>
      </AppHeader>

      <main className="home-content py-8 sm:py-12">
        <ProjectList heading="h1" />
      </main>
    </>
  )
}

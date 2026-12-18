import Link from 'next/link'
import { redirect } from 'next/navigation'
import { AppHeader } from '@/components/app-header'
import { NewProject } from '@/components/new-project'
import { ProjectList } from '@/components/project-list'
import { hasSession } from '@/lib/security/session'

export const dynamic = 'force-dynamic'

export default async function HomePage() {
  if (!(await hasSession())) redirect('/unlock')

  return (
    <>
      <AppHeader>
        <Link href="/projects" className="ui-button ui-quiet">我的应用</Link>
      </AppHeader>

      <main className="home-content pb-12">
        <section className="home-intro" aria-labelledby="home-title">
          <div className="home-illustration" aria-hidden="true"><span /></div>
          <h1 id="home-title" className="home-title">你想做什么应用？</h1>
          <NewProject />
        </section>

        <ProjectList className="border-t border-[var(--line)] pt-6" />
      </main>
    </>
  )
}

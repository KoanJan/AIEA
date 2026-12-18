import Link from 'next/link'
import type { ReactNode } from 'react'
import { BrandWordmark } from './brand-mark'

export function AppHeader({ children }: { children: ReactNode }) {
  return (
    <header className="home-bar gap-3">
      <Link href="/" aria-label="AIEA 首页" className="brand min-w-0 rounded-lg">
        <BrandWordmark />
      </Link>
      {children}
    </header>
  )
}

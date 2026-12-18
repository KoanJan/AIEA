import type { Metadata } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: 'AIEA · AI 应用生成平台',
  description: '用一句需求生成可运行、可回滚、可发布的前端应用。',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  )
}

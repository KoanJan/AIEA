import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // esbuild 带原生二进制，必须留在 Node 侧而不是被打包
  serverExternalPackages: ['esbuild'],
}

export default nextConfig

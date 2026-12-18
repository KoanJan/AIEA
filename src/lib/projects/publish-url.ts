function parseOrigin(value: string, requestProtocol: 'http' | 'https'): string | null {
  const match = /^(?:(https?):\/\/)?([^\s/\\?#@%]+)\/?$/i.exec(value)
  if (!match) return null

  try {
    const scheme = match[1]?.toLowerCase() ?? requestProtocol
    return new URL(`${scheme}://${match[2]}`).origin
  } catch {
    return null
  }
}

export function publishedAppUrl(req: Request, slug: string): string | null {
  const requestUrl = new URL(req.url)
  const forwardedProtocol = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase()
  const protocol = forwardedProtocol === 'http' || forwardedProtocol === 'https' ? forwardedProtocol
    : requestUrl.protocol === 'https:' ? 'https' : 'http'
  const configuredHost = process.env.PUBLISH_HOST?.trim()
  const origin = configuredHost ? parseOrigin(configuredHost, protocol)
    : parseOrigin(req.headers.get('host')?.trim() ?? '', protocol) ?? parseOrigin(requestUrl.host, protocol)
  return origin ? `${origin}/publish/${encodeURIComponent(slug)}` : null
}

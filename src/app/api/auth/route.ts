import { isValidCode, setSessionCookie } from '@/lib/security/session'

export const runtime = 'nodejs'

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { code?: unknown }
  const code = typeof body.code === 'string' ? body.code : ''
  if (!isValidCode(code)) {
    return Response.json({ error: { code: 'invalid_code', message: '访问码不正确' } }, { status: 401 })
  }
  await setSessionCookie()
  return new Response(null, { status: 204 })
}

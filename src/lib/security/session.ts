import crypto from 'node:crypto'
import { cookies } from 'next/headers'

const COOKIE = 'atoms_session'

export const ACCESS_CODE = process.env.ACCESS_CODE?.trim() || 'atoms-demo'

function sessionToken(): string {
  return crypto.createHash('sha256').update(`atoms-demo:v1:${ACCESS_CODE}`).digest('hex').slice(0, 40)
}

export function isValidCode(code: string): boolean {
  const normalized = code.trim()
  return normalized.length > 0 && normalized === ACCESS_CODE
}

export async function hasSession(): Promise<boolean> {
  const store = await cookies()
  return store.get(COOKIE)?.value === sessionToken()
}

/** 部署在自有服务器的 HTTP 端口上，因此 cookie 不能带 Secure，否则永远设不上 */
export async function setSessionCookie() {
  const store = await cookies()
  store.set(COOKIE, sessionToken(), {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  })
}

export async function clearSessionCookie() {
  const store = await cookies()
  store.delete(COOKIE)
}

export function unauthorized(): Response {
  return Response.json({ error: { code: 'unauthorized', message: '需要访问码' } }, { status: 401 })
}

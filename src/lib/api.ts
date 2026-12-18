import { hasSession, unauthorized } from './security/session'

/** 受保护 API 的统一门帘：返回 Response 表示拒绝，返回 null 表示放行 */
export async function guard(): Promise<Response | null> {
  return (await hasSession()) ? null : unauthorized()
}

export function badRequest(message: string): Response {
  return Response.json({ error: { code: 'bad_request', message } }, { status: 400 })
}

export function notFound(message = '资源不存在'): Response {
  return Response.json({ error: { code: 'not_found', message } }, { status: 404 })
}

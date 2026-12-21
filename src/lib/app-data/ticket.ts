import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { AppDataEnvironment } from './store'

export type AppDataTicket = {
  projectId: string
  versionId: string
  environment: AppDataEnvironment
  generation: string
}

const runtime = globalThis as typeof globalThis & { __aieaAppDataSecret?: Buffer }
const secret = (runtime.__aieaAppDataSecret ??= randomBytes(32))

function sign(data: string) {
  return createHmac('sha256', secret).update(data).digest()
}

export function issueAppDataTicket(context: AppDataTicket): string {
  const data = Buffer.from(JSON.stringify(context)).toString('base64url')
  return `${data}.${sign(data).toString('base64url')}`
}

export function readAppDataTicket(raw: string): AppDataTicket | null {
  const [data, signature, extra] = raw.split('.')
  if (!data || !signature || extra !== undefined) return null
  const supplied = Buffer.from(signature, 'base64url')
  const expected = sign(data)
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return null
  return JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as AppDataTicket
}

import { z } from 'zod'

export const APP_DATA_MANIFEST = 'src/aiea-data.json'
export const MAX_DATA_PARAMS = 32
export const MAX_DATA_REQUEST_BYTES = 48 * 1024

const sql = z.string().trim().min(1).max(12_000)
const operationName = z.string().regex(/^[a-z][a-zA-Z0-9_]{0,63}$/)
const operation = z.strictObject({
  mode: z.union([z.literal(1), z.literal(2)]),
  sql,
})
const manifestSchema = z.strictObject({
  migrations: z.array(z.array(sql).min(1).max(32)).min(1).max(32),
  operations: z.record(operationName, operation).refine((items) => {
    const count = Object.keys(items).length
    return count > 0 && count <= 48
  }),
})

export type AppDataManifest = z.infer<typeof manifestSchema>

export const appDataCallSchema = z.strictObject({
  ticket: z.string().min(1).max(2048),
  operation: operationName,
  args: z.array(z.union([z.string().max(8192), z.number(), z.null()])).max(MAX_DATA_PARAMS),
})

export function readAppDataManifest(content: string | undefined): AppDataManifest | null {
  if (content === undefined) return null
  if (Buffer.byteLength(content) > 96 * 1024) throw new Error('src/aiea-data.json 超过大小限制')
  return manifestSchema.parse(JSON.parse(content))
}

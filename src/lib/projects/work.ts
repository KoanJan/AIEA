const runtime = globalThis as typeof globalThis & { __atomsProjectWork?: Map<string, number> }
const active = (runtime.__atomsProjectWork ??= new Map())

export function hasProjectWork(projectId: string): boolean {
  return active.has(projectId)
}

export async function withProjectWork<T>(projectId: string, work: () => Promise<T>): Promise<T> {
  active.set(projectId, (active.get(projectId) ?? 0) + 1)
  try {
    return await work()
  } finally {
    const remaining = (active.get(projectId) ?? 1) - 1
    if (remaining > 0) active.set(projectId, remaining)
    else active.delete(projectId)
  }
}

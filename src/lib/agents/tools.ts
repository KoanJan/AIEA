import { ToolKind, type ToolCall } from './contract'

const EXT_WHITELIST = ['.tsx', '.ts', '.css', '.html', '.json', '.md']

export type ApplyResult = {
  files: Record<string, string>
  applied: { path: string; action: 'write' | 'delete'; bytes: number }[]
  rejected: { path: string; reason: string }[]
  shell: string[]
  summary: string | null
}

/**
 * 路径校验只做「防逃逸 + 防污染」，不做任何数量与体积限制。
 * TODO(limits): 交付前恢复单文件/单版本体积阈值，见 docs/internal/product-scope.md 上线前清单
 */
export function validatePath(raw: string): { ok: true; path: string } | { ok: false; reason: string } {
  if (!raw || typeof raw !== 'string') return { ok: false, reason: '路径为空' }
  if (raw.includes('\\')) return { ok: false, reason: '路径中不允许反斜杠' }
  if (raw.startsWith('/')) return { ok: false, reason: '路径必须是相对路径' }
  if (raw.includes('\0')) return { ok: false, reason: '路径含非法字符' }
  const segments = raw.split('/')
  if (segments.some((s) => s === '' || s === '.' || s === '..')) {
    return { ok: false, reason: '路径中不允许空段、. 或 ..' }
  }
  const path = segments.join('/')
  if (!path.startsWith('src/')) {
    return { ok: false, reason: '实现角色只能修改 src/ 下的文件' }
  }
  const ext = path.slice(path.lastIndexOf('.'))
  if (!EXT_WHITELIST.includes(ext)) {
    return { ok: false, reason: `扩展名 ${ext || '(无)'} 不在白名单 ${EXT_WHITELIST.join(',')} 内` }
  }
  return { ok: true, path }
}

/**
 * 把工具调用应用到文件快照上。
 * 注意：工具参数里没有 projectId / versionId——作用域由服务端在任务创建时绑定，
 * 模型在结构上无法指向其他项目的文件（见 architecture.md 10.1）。
 */
export function applyToolCalls(base: Record<string, string>, calls: ToolCall[]): ApplyResult {
  const files: Record<string, string> = { ...base }
  const applied: ApplyResult['applied'] = []
  const rejected: ApplyResult['rejected'] = []
  const shell: string[] = []
  let summary: string | null = null

  for (const call of calls) {
    if (call.tool === ToolKind.Finish) {
      summary = call.summary
      continue
    }
    if (call.tool === ToolKind.Command) {
      shell.push(call.command)
      continue
    }
    const checked = validatePath(call.path)
    if (!checked.ok) {
      rejected.push({ path: call.path, reason: checked.reason })
      continue
    }
    if (call.tool === ToolKind.WriteFile) {
      files[checked.path] = call.content
      applied.push({ path: checked.path, action: 'write', bytes: Buffer.byteLength(call.content, 'utf8') })
    } else {
      if (!(checked.path in files)) {
        rejected.push({ path: checked.path, reason: '文件不存在，无法删除' })
        continue
      }
      delete files[checked.path]
      applied.push({ path: checked.path, action: 'delete', bytes: 0 })
    }
  }

  return { files, applied, rejected, shell, summary }
}

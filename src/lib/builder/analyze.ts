/**
 * 服务端静态分析：不执行生成代码，只做文本层面的客观抽取。
 * Reviewer 的判定依据全部来自这里，避免"模型自己说自己做对了"。
 */

const TEXT_SOURCE_EXT = ['.tsx', '.ts', '.jsx', '.js', '.html']

/** 抽取界面文案候选（JSX 文本节点 + 含中文的字符串字面量 + 常见可见属性） */
export function extractTextCandidates(files: Record<string, string>): string {
  const found = new Set<string>()

  for (const [path, content] of Object.entries(files)) {
    if (!path.startsWith('src/') || !TEXT_SOURCE_EXT.some((ext) => path.endsWith(ext))) continue

    // JSX 文本节点：>文案<
    for (const m of content.matchAll(/>\s*([^<>{}\n]{2,60}?)\s*</g)) {
      const text = m[1].trim()
      if (text && !text.startsWith('//')) found.add(text)
    }
    // 字符串字面量（含中文才有可能是可见文案）
    for (const m of content.matchAll(/(['"`])([^'"`\n]{1,80}[\u4e00-\u9fa5][^'"`\n]{0,80})\1/g)) {
      found.add(m[2].trim())
    }
    // 可见属性
    for (const m of content.matchAll(/(?:placeholder|title|aria-label|alt)\s*=\s*"([^"]{1,60})"/g)) {
      found.add(m[1].trim())
    }
  }

  return [...found].filter((s) => s.length > 0).join(' | ')
}

export type StaticWarning = { path: string; rule: string; line: number }

const FORBIDDEN: { rule: string; pattern: RegExp }[] = [
  { rule: 'localStorage 在 sandbox iframe 中不可用', pattern: /\blocalStorage\b/ },
  { rule: 'sessionStorage 在 sandbox iframe 中不可用', pattern: /\bsessionStorage\b/ },
  { rule: '预览环境禁止外部网络请求（CSP connect-src none）', pattern: /\bfetch\s*\(/ },
  { rule: '预览环境禁止外部网络请求', pattern: /XMLHttpRequest/ },
  { rule: '禁止读取宿主 Cookie', pattern: /document\s*\.\s*cookie/ },
  { rule: '禁止访问父窗口', pattern: /window\s*\.\s*parent|window\s*\.\s*top/ },
  { rule: '禁止动态执行代码', pattern: /\beval\s*\(|new\s+Function\s*\(/ },
  { rule: '禁止加载外部资源', pattern: /https?:\/\/(?!www\.w3\.org)[a-z0-9.-]+/i },
]

export function staticScan(files: Record<string, string>): StaticWarning[] {
  const warnings: StaticWarning[] = []
  for (const [path, content] of Object.entries(files)) {
    if (!/\.(tsx|ts|jsx|js|html)$/.test(path)) continue
    const lines = content.split('\n')
    lines.forEach((line, index) => {
      for (const { rule, pattern } of FORBIDDEN) {
        if (pattern.test(line)) warnings.push({ path, rule, line: index + 1 })
      }
    })
  }
  return warnings
}

export function fileStats(files: Record<string, string>): { path: string; lines: number; bytes: number }[] {
  return Object.entries(files)
    .map(([path, content]) => ({
      path,
      lines: content.split('\n').length,
      bytes: Buffer.byteLength(content, 'utf8'),
    }))
    .sort((a, b) => a.path.localeCompare(b.path))
}

export function totalBytes(files: Record<string, string>): number {
  return Object.values(files).reduce((sum, content) => sum + Buffer.byteLength(content, 'utf8'), 0)
}

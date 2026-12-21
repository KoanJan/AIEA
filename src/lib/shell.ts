import { connectAppData } from './app-data/bridge'
import { embedAppData } from './app-data/embed'

/** 预览/发布产物的 CSP：禁止外网请求、禁止加载外部资源，只允许内联脚本与样式 */
export const APP_CSP = [
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  "img-src data: blob:",
  'font-src data:',
  "connect-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ')

/** 可信发布壳可调用同源存储接口，子文档独立附加 APP_CSP。 */
export const SHELL_CSP = `${APP_CSP.replace("connect-src 'none'", "connect-src 'self'")}; frame-src 'self' data:`

export function escapeAttribute(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')
}

export function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

/**
 * 发布页是我们自己的壳，应用跑在 srcdoc 的 sandbox iframe 里。
 * 这样即使生成代码写了 fetch('/api/...') 或 localStorage，也够不到宿主：
 * iframe 没有 allow-same-origin，opaque origin 下存储不可用、同源 API 也不可达。
 * 发布壳通过受控消息通道转发具名数据操作。srcdoc 保留完整的应用 HTML。
 */
export function renderPublishedShell(input: {
  name: string; appHtml: string; versionLabel: string; data: { instance: string; ticket: string } | null
}): string {
  const childCsp = `<meta http-equiv="Content-Security-Policy" content="${escapeAttribute(APP_CSP)}">`
  const html = embedAppData(input.appHtml, input.data, childCsp)
  const bridge = input.data
    ? `<script>(${connectAppData.toString()})(() => document.getElementById('published-app'), ${JSON.stringify(input.data.instance)})</script>`
    : ''

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(input.name)}</title>
<style>
  html, body { margin: 0; height: 100%; background: #070b16; color: #e8ecf7;
    font-family: -apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif; }
  .bar { height: 52px; display: flex; align-items: center; gap: 12px; padding: 0 18px;
    border-bottom: 1px solid rgba(255,255,255,0.08); background: #0c1224; }
  .dot { width: 8px; height: 8px; border-radius: 50%; background: #3ddc97; }
  .name { font-size: 14px; font-weight: 600; }
  .meta { font-size: 12px; color: #8b97b5; }
  .spacer { flex: 1; }
  .badge { font-size: 11px; color: #8b97b5; border: 1px solid rgba(255,255,255,0.12);
    border-radius: 999px; padding: 3px 9px; }
  iframe { display: block; width: 100%; height: calc(100% - 52px); border: 0; background: #0b1020; }
</style>
</head>
<body>
  <div class="bar">
    <span class="dot"></span>
    <span class="name">${escapeHtml(input.name)}</span>
    <span class="meta">${escapeHtml(input.versionLabel)}</span>
    <span class="spacer"></span>
    <span class="badge">由 AIEA 生成 · 运行在隔离沙箱中</span>
  </div>
  ${bridge}
  <iframe
    id="published-app"
    title="${escapeHtml(input.name)}"
    sandbox="allow-scripts allow-forms allow-modals allow-popups"
    srcdoc="${escapeAttribute(html)}"
  ></iframe>
</body>
</html>`
}

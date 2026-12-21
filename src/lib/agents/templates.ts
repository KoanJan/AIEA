/**
 * 内置应用模板：mock provider 使用，同时作为首次启动的示例项目。
 * 都是真实的 React 代码，走同一条 esbuild 构建链路，不是预置截图。
 */

export type TemplateKey = 'timer' | 'todo' | 'cards'

const MAIN_TSX = `import { createRoot } from 'react-dom/client'
import App from './App'
import './style.css'

const el = document.getElementById('root')
if (!el) throw new Error('缺少 #root 挂载点')
createRoot(el).render(<App />)
`

const BASE_CSS = `:root {
  --bg: #0b1020;
  --surface: #151c31;
  --surface-2: #1d263f;
  --text: #e8ecf7;
  --muted: #8b97b5;
  --primary: #5b8cff;
  --danger: #ff6b6b;
  --ok: #3ddc97;
  --radius: 16px;
  --font: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Hiragino Sans GB', sans-serif;
}

* { box-sizing: border-box; }

html, body {
  margin: 0;
  padding: 0;
  min-height: 100%;
  background: radial-gradient(1200px 600px at 20% -10%, #1b2547 0%, var(--bg) 55%);
  color: var(--text);
  font-family: var(--font);
  -webkit-font-smoothing: antialiased;
}

body { padding: 32px 20px 56px; }

.shell {
  max-width: 720px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.title {
  margin: 0;
  font-size: 26px;
  letter-spacing: 0.5px;
}

.subtitle {
  margin: 0;
  color: var(--muted);
  font-size: 14px;
  line-height: 1.7;
}

.card {
  background: var(--surface);
  border: 1px solid rgba(255,255,255,0.07);
  border-radius: var(--radius);
  padding: 20px;
  box-shadow: 0 18px 40px -28px rgba(0,0,0,0.9);
}

.row { display: flex; align-items: center; gap: 12px; }
.row.between { justify-content: space-between; }
.row.wrap { flex-wrap: wrap; }

button {
  font-family: inherit;
  font-size: 14px;
  border-radius: 10px;
  border: 1px solid rgba(255,255,255,0.12);
  background: var(--surface-2);
  color: var(--text);
  padding: 9px 16px;
  cursor: pointer;
  transition: transform 0.12s ease, background 0.16s ease, opacity 0.16s ease;
}
button:hover { background: #26314f; }
button:active { transform: scale(0.98); }
button.primary {
  background: var(--primary);
  border-color: transparent;
  color: #fff;
  font-weight: 600;
}
button.primary:hover { background: #4b7cf0; }
button.ghost { background: transparent; }
button:disabled { opacity: 0.45; cursor: not-allowed; }

input[type='text'] {
  flex: 1;
  font-family: inherit;
  font-size: 14px;
  color: var(--text);
  background: var(--surface-2);
  border: 1px solid rgba(255,255,255,0.1);
  border-radius: 10px;
  padding: 10px 14px;
  outline: none;
}
input[type='text']:focus { border-color: var(--primary); }

.pill {
  font-size: 12px;
  color: var(--muted);
  border: 1px solid rgba(255,255,255,0.1);
  border-radius: 999px;
  padding: 4px 10px;
}

.empty {
  color: var(--muted);
  font-size: 14px;
  text-align: center;
  padding: 28px 0;
}
`

export const TIMER_FILES: Record<string, string> = {
  'src/main.tsx': MAIN_TSX,
  'src/style.css': `${BASE_CSS}
.timer-card { display: flex; flex-direction: column; align-items: center; gap: 18px; padding: 32px 20px; }

.dial { position: relative; width: 240px; height: 240px; }
.dial svg { transform: rotate(-90deg); }
.dial-track { fill: none; stroke: rgba(255,255,255,0.08); stroke-width: 10; }
.dial-bar { fill: none; stroke: var(--primary); stroke-width: 10; stroke-linecap: round; transition: stroke-dashoffset 0.4s linear; }

.dial-label {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
}
.clock { font-size: 44px; font-weight: 700; font-variant-numeric: tabular-nums; letter-spacing: 1px; }
.clock-caption { font-size: 12px; color: var(--muted); letter-spacing: 2px; text-transform: uppercase; }

.presets { display: flex; gap: 8px; }
.presets button.active { border-color: var(--primary); color: #fff; background: rgba(91,140,255,0.18); }

.rounds { font-size: 13px; color: var(--muted); }
`,
  'src/App.tsx': `import { useEffect, useState } from 'react'

const PRESETS = [
  { label: '专注', minutes: 25 },
  { label: '短休息', minutes: 5 },
  { label: '长休息', minutes: 15 },
]

export default function App() {
  const [presetIndex, setPresetIndex] = useState(0)
  const [remaining, setRemaining] = useState(PRESETS[0].minutes * 60)
  const [running, setRunning] = useState(false)
  const [rounds, setRounds] = useState(0)

  const total = PRESETS[presetIndex].minutes * 60

  useEffect(() => {
    if (!running) return
    const id = window.setInterval(() => {
      setRemaining((prev) => {
        if (prev <= 1) {
          setRunning(false)
          setRounds((r) => r + 1)
          return 0
        }
        return prev - 1
      })
    }, 1000)
    return () => window.clearInterval(id)
  }, [running])

  function choose(index: number) {
    setPresetIndex(index)
    setRunning(false)
    setRemaining(PRESETS[index].minutes * 60)
  }

  function reset() {
    setRunning(false)
    setRemaining(total)
  }

  const minutes = String(Math.floor(remaining / 60)).padStart(2, '0')
  const seconds = String(remaining % 60).padStart(2, '0')
  const progress = total === 0 ? 0 : remaining / total
  const circumference = 2 * Math.PI * 108

  return (
    <div className="shell">
      <header className="row between">
        <div>
          <h1 className="title">番茄钟</h1>
          <p className="subtitle">专注一段时间，然后休息。数据只保存在页面上。</p>
        </div>
        <span className="pill">已完成 {rounds} 轮</span>
      </header>

      <section className="card timer-card">
        <div className="presets">
          {PRESETS.map((preset, index) => (
            <button
              key={preset.label}
              className={index === presetIndex ? 'active' : ''}
              onClick={() => choose(index)}
            >
              {preset.label} {preset.minutes} 分钟
            </button>
          ))}
        </div>

        <div className="dial">
          <svg width="240" height="240" viewBox="0 0 240 240">
            <circle className="dial-track" cx="120" cy="120" r="108" />
            <circle
              className="dial-bar"
              cx="120"
              cy="120"
              r="108"
              strokeDasharray={circumference}
              strokeDashoffset={circumference * (1 - progress)}
            />
          </svg>
          <div className="dial-label">
            <span className="clock">
              {minutes}:{seconds}
            </span>
            <span className="clock-caption">{running ? '进行中' : remaining === 0 ? '已结束' : '已暂停'}</span>
          </div>
        </div>

        <div className="row">
          <button className="primary" onClick={() => setRunning((v) => !v)} disabled={remaining === 0}>
            {running ? '暂停' : '开始'}
          </button>
          <button onClick={reset}>重置</button>
        </div>

        <p className="rounds">刷新页面后，本次计时会重新开始。</p>
      </section>
    </div>
  )
}
`,
}

export const TODO_FILES: Record<string, string> = {
  'src/main.tsx': MAIN_TSX,
  'src/aiea-data.json': JSON.stringify({
    migrations: [['CREATE TABLE todos (id INTEGER PRIMARY KEY AUTOINCREMENT, text TEXT NOT NULL CHECK(length(trim(text)) BETWEEN 1 AND 200), done INTEGER NOT NULL DEFAULT 0 CHECK(done IN (0, 1)))']],
    operations: {
      listTodos: {
        mode: 1,
        sql: "SELECT id, text, done FROM todos WHERE (? = 'all' OR done = ?) ORDER BY id DESC LIMIT 41 OFFSET ?",
      },
      countActive: { mode: 1, sql: 'SELECT count(*) AS total FROM todos WHERE done = 0' },
      addTodo: { mode: 2, sql: 'INSERT INTO todos (text) VALUES (?)' },
      setDone: { mode: 2, sql: 'UPDATE todos SET done = ? WHERE id = ?' },
      removeTodo: { mode: 2, sql: 'DELETE FROM todos WHERE id = ?' },
    },
  }, null, 2),
  'src/style.css': `${BASE_CSS}
.todo-list { list-style: none; margin: 16px 0 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }

.todo-item {
  display: flex;
  align-items: center;
  gap: 12px;
  background: var(--surface-2);
  border-radius: 12px;
  padding: 12px 14px;
  border: 1px solid rgba(255,255,255,0.06);
}
.todo-item span { flex: 1; font-size: 14px; }
.todo-item.done span { color: var(--muted); text-decoration: line-through; }

.check {
  width: 20px; height: 20px; border-radius: 6px;
  border: 1px solid rgba(255,255,255,0.2);
  display: flex; align-items: center; justify-content: center;
  cursor: pointer; font-size: 12px; color: #fff;
}
.check.on { background: var(--ok); border-color: var(--ok); color: #08281c; }

.filters { display: flex; gap: 8px; }
.filters button.active { border-color: var(--primary); background: rgba(91,140,255,0.18); }
`,
  'src/App.tsx': `import { useEffect, useState } from 'react'

type Todo = { id: number; text: string; done: number }
type Filter = 'all' | 'active' | 'done'

export default function App() {
  const [todos, setTodos] = useState<Todo[]>([])
  const [draft, setDraft] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [page, setPage] = useState(0)
  const [revision, setRevision] = useState(0)
  const [left, setLeft] = useState(0)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    Promise.all([
      aieaData.call<Todo[]>('listTodos', [filter, filter === 'done' ? 1 : 0, page * 40]),
      aieaData.call<{ total: number }[]>('countActive'),
    ]).then(([rows, counts]) => {
      if (cancelled) return
      if (rows.length === 0 && page > 0) {
        setPage(page - 1)
        return
      }
      setTodos(rows)
      setLeft(counts[0]?.total ?? 0)
      setError('')
    }).catch((cause: unknown) => {
      if (!cancelled) setError(cause instanceof Error ? cause.message : '读取待办失败')
    }).finally(() => {
      if (!cancelled) setLoading(false)
    })
    return () => { cancelled = true }
  }, [filter, page, revision])

  async function write(operation: string, args: (number | string)[], after?: () => void) {
    if (saving) return
    setSaving(true)
    setError('')
    try {
      await aieaData.call(operation, args)
      after?.()
      setRevision(value => value + 1)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '保存失败')
    } finally {
      setSaving(false)
    }
  }

  function add() {
    const text = draft.trim()
    if (!text) return
    void write('addTodo', [text], () => {
      setDraft('')
      setFilter('all')
      setPage(0)
    })
  }

  return (
    <div className="shell">
      <header className="row between">
        <div>
          <h1 className="title">待办清单</h1>
          <p className="subtitle">还剩 {left} 项没做完。</p>
        </div>
        <div className="filters">
          {(['all', 'active', 'done'] as Filter[]).map((f) => (
            <button key={f} className={filter === f ? 'active' : ''} onClick={() => { setFilter(f); setPage(0) }}>
              {f === 'all' ? '全部' : f === 'active' ? '未完成' : '已完成'}
            </button>
          ))}
        </div>
      </header>

      <section className="card">
        <div className="row">
          <input
            type="text"
            value={draft}
            maxLength={200}
            placeholder="要做什么？"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') add()
            }}
          />
          <button className="primary" disabled={saving || !draft.trim()} onClick={add}>
            添加
          </button>
        </div>

        {error ? <p role="alert">{error} <button onClick={() => setRevision(value => value + 1)}>重试读取</button></p> : null}
        {loading && !todos.length ? <p className="empty">正在加载待办…</p> : null}
        {!loading && !error && todos.length === 0 ? <p className="empty">这里还是空的。</p> : null}
        {todos.length > 0 ? (
          <ul className="todo-list">
            {todos.slice(0, 40).map((todo) => (
              <li key={todo.id} className={todo.done ? 'todo-item done' : 'todo-item'}>
                <button
                  className={todo.done ? 'check on' : 'check'}
                  aria-label={todo.done ? '标记为未完成' : '标记为完成'}
                  aria-pressed={Boolean(todo.done)}
                  disabled={saving || loading}
                  onClick={() => write('setDone', [todo.done ? 0 : 1, todo.id])}
                >
                  {todo.done ? '✓' : ''}
                </button>
                <span>{todo.text}</span>
                <button className="ghost" disabled={saving || loading} onClick={() => write('removeTodo', [todo.id])}>
                  删除
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {page > 0 || todos.length > 40 ? (
          <div className="row" style={{ marginTop: 12 }}>
            <button disabled={page === 0 || loading} onClick={() => setPage(p => p - 1)}>上一页</button>
            <button disabled={todos.length <= 40 || loading} onClick={() => setPage(p => p + 1)}>下一页</button>
          </div>
        ) : null}
      </section>
    </div>
  )
}
`,
}

export const CARDS_FILES: Record<string, string> = {
  'src/main.tsx': MAIN_TSX,
  'src/style.css': `${BASE_CSS}
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 14px; margin-top: 16px; }
.stat { background: var(--surface-2); border-radius: 12px; padding: 16px; border: 1px solid rgba(255,255,255,0.06); }
.stat strong { display: block; font-size: 22px; margin-bottom: 6px; }
.stat span { color: var(--muted); font-size: 13px; }
`,
  'src/App.tsx': `import { useState } from 'react'

const ITEMS = [
  { title: '一次任务', value: '3 个角色', hint: '规划、实现、校验各司其职' },
  { title: '可回滚版本', value: '快照制', hint: '每次成功构建都是一个完整状态' },
  { title: '预览隔离', value: 'sandbox', hint: '生成代码碰不到宿主页面' },
]

export default function App() {
  const [clicks, setClicks] = useState(0)

  return (
    <div className="shell">
      <header className="row between">
        <div>
          <h1 className="title">示例应用</h1>
          <p className="subtitle">这是一个可以被修改的起点：直接描述你想改成什么样。</p>
        </div>
        <button className="primary" onClick={() => setClicks((c) => c + 1)}>
          点我 {clicks} 次
        </button>
      </header>

      <section className="card">
        <div className="grid">
          {ITEMS.map((item) => (
            <div className="stat" key={item.title}>
              <strong>{item.value}</strong>
              <span>{item.title}</span>
              <p className="subtitle" style={{ marginTop: 8 }}>
                {item.hint}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
`,
}

export function templateByKey(key: TemplateKey): Record<string, string> {
  if (key === 'timer') return { ...TIMER_FILES }
  if (key === 'todo') return { ...TODO_FILES }
  return { ...CARDS_FILES }
}

export function detectTemplate(text: string): TemplateKey {
  const t = text.toLowerCase()
  if (/番茄|倒计时|计时|timer|pomodoro|专注/.test(t)) return 'timer'
  if (/待办|清单|todo|任务列表|checklist/.test(t)) return 'todo'
  return 'cards'
}

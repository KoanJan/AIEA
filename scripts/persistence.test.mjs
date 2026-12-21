import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { build } from 'esbuild'

test('持久化校验退回不兼容候选，并保留旧版本和记录', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'aiea-persistence-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const { outputFiles } = await build({
    stdin: { contents: `
      export * from './src/lib/db/repo'
      export * from './src/lib/db/client'
      export * from './src/lib/event-types'
      export * from './src/lib/app-data/manifest'
      export * from './src/lib/app-data/store'
      export * from './src/lib/orchestrator/runner'
      export * from './src/lib/agents/contract'
    `, resolveDir: process.cwd() },
    bundle: true,
    platform: 'node',
    format: 'esm',
    write: false,
    define: { 'process.env.DATA_DIR': JSON.stringify(dir), 'process.env.SANDBOX_MODE': '"jail"' },
    plugins: [{
      name: 'test-agent-responses',
      setup(plugin) {
        plugin.onLoad({ filter: /[\\/]llm[\\/]index\.ts$/ }, () => ({
          contents: 'export const getProvider = () => ({ complete: globalThis.persistenceTestModel })',
        }))
      },
    }],
  })
  const {
    Actor, TaskState, APP_DATA_MANIFEST, AppDataEnvironment, ToolKind, RouteAction, DesignStrategy,
    createProject, createVersion, enqueueMessage, executeAppData, getDb, getProject, getTask,
    getVersionFiles, listVersions, readAppDataManifest, setCurrentVersion, startTask,
  } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'))
  t.after(() => getDb().close())
  t.after(() => { delete globalThis.persistenceTestModel })

  const entry = 'src/main.tsx'
  const project = createProject('待办清单', null)
  const baseline = {
    migrations: [['CREATE TABLE tasks (id INTEGER PRIMARY KEY, title TEXT NOT NULL)']],
    operations: {
      list: { mode: 1, sql: 'SELECT title FROM tasks ORDER BY id' },
      add: { mode: 2, sql: 'INSERT INTO tasks (title) VALUES (?)' },
    },
  }
  const storedSource = `const holder = globalThis
const bridge = holder.aieaData
void bridge.call('list').then(rows => console.log(rows))
document.addEventListener('click', () => { void bridge.call('add', ['新任务']) })`
  const v1 = createVersion({
    projectId: project.id, label: '初版', note: null,
    files: { [entry]: storedSource, [APP_DATA_MANIFEST]: JSON.stringify(baseline) },
  })
  setCurrentVersion(project.id, v1.id)
  const preview = { projectId: project.id, environment: AppDataEnvironment.Preview, generation: 'initial' }
  await executeAppData({ ...preview, manifest: baseline, operation: baseline.operations.add, args: ['已有任务'], apply: true })

  const browserStorageSource = `document.body.textContent = window.localStorage.getItem('todos') || ''`
  const withDetails = (sql) => JSON.stringify({
    migrations: [...baseline.migrations, [sql]],
    operations: { ...baseline.operations, listDetails: { mode: 1, sql: 'SELECT title, detail FROM tasks ORDER BY id' } },
  })
  const brokenUpgrade = withDetails('ALTER TABLE tasks ADD COLUMN detail TEXT NOT NULL')
  const validUpgrade = withDetails("ALTER TABLE tasks ADD COLUMN detail TEXT NOT NULL DEFAULT ''")
  const revisedSource = storedSource.replace("'list'", "'listDetails'")
  const write = (file, content) => ({ tool: ToolKind.WriteFile, path: file, content })
  const rejected = [
    [write(entry, browserStorageSource)],
    [write(entry, storedSource.replace("'list'", "'listNew'")), write(APP_DATA_MANIFEST, JSON.stringify({
      migrations: [...baseline.migrations, ['DROP TABLE tasks', 'CREATE TABLE tasks (id INTEGER PRIMARY KEY, heading TEXT NOT NULL)']],
      operations: { listNew: { mode: 1, sql: 'SELECT heading FROM tasks' } },
    }))],
    [write(entry, revisedSource), write(APP_DATA_MANIFEST, brokenUpgrade)],
  ]
  const routing = {
    action: RouteAction.Implement, goal: '待办支持填写详情', review: false,
    design: { strategy: DesignStrategy.Direct },
    work: { title: '实现详情字段', instruction: '允许填写详情，保留已有任务' },
  }

  const storagePlan = ['保留 tasks 表和已有操作，追加带空字符串默认值的 detail 字段。旧任务可显示并编辑详情。']
  async function run(candidates, design = routing.design) {
    const errors = []
    globalThis.persistenceTestModel = async ({ role, user }) => {
      const input = JSON.parse(user)
      if (role === Actor.Leader) {
        assert.equal(input.currentVersion.appData.migrationCount, 1)
        return { text: JSON.stringify({ ...routing, design }), model: 'persistence-test' }
      }
      if (role === Actor.Planner) {
        assert.deepEqual(JSON.parse(input.existingDataContract), baseline)
        return { text: JSON.stringify({
          scope: { in: ['新增详情字段'], out: [] },
          design: {
            direction: '沿用当前样式', layout: '保留任务列表', states: [],
            tokens: { bg: '', surface: '', text: '', primary: '', danger: '', radius: '', fontStack: '' },
          },
          files: { touching: [entry, APP_DATA_MANIFEST] },
          storage: storagePlan,
          acceptance: ['旧任务可读取，详情为空'],
        }), model: 'persistence-test' }
      }
      assert.equal(role, Actor.Engineer)
      assert.deepEqual(input.baselineAppData.operations, [{ name: 'list', mode: 1 }, { name: 'add', mode: 2 }])
      if (design.strategy === DesignStrategy.Plan) assert.deepEqual(input.brief.storage, storagePlan)
      const toolCalls = candidates[errors.length]
      errors.push(input.lastErrors.join(' '))
      return { text: JSON.stringify({ toolCalls, summary: '更新待办' }), model: 'persistence-test' }
    }
    const { taskId } = enqueueMessage(getProject(project.id), '改为主题和详情')
    await startTask(taskId)
    return { errors, state: getTask(taskId).state }
  }

  const failed = await run(rejected)
  assert.equal(failed.state, TaskState.Failed)
  assert.match(failed.errors[1], /localStorage/)
  assert.match(failed.errors[2], /操作 list 无法准备/)
  assert.deepEqual(listVersions(project.id).map(({ id }) => id), [v1.id])
  assert.equal(getProject(project.id).current_version_id, v1.id)

  const updated = await run([
    [write(entry, "document.body.textContent = '待办清单'")],
    rejected[2],
    [write(APP_DATA_MANIFEST, validUpgrade)],
  ], { strategy: DesignStrategy.Plan, work: { title: '设计详情字段', instruction: '确定如何兼容旧任务' } })
  assert.equal(updated.state, TaskState.Done)
  assert.match(updated.errors[1], /运行时代码未接入 aieaData/)
  assert.match(updated.errors[2], /NOT NULL/)
  const currentId = getProject(project.id).current_version_id
  assert.notEqual(currentId, v1.id)
  const candidate = readAppDataManifest(getVersionFiles(project.id, currentId)[APP_DATA_MANIFEST])
  const read = { ...preview, manifest: candidate, operation: candidate.operations.listDetails, args: [] }

  await assert.rejects(executeAppData({ ...read, apply: false }), /尚未创建/)
  const rows = await executeAppData({ ...read, apply: true })
  assert.deepEqual(rows, [{ title: '已有任务', detail: '' }])
})

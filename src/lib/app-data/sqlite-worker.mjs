import { createHash } from 'node:crypto'
import process from 'node:process'
import { DatabaseSync, constants as c } from 'node:sqlite'

const schemaActions = new Set([
  c.SQLITE_CREATE_TABLE, c.SQLITE_CREATE_INDEX, c.SQLITE_CREATE_VIEW, c.SQLITE_CREATE_TRIGGER, c.SQLITE_REINDEX,
  c.SQLITE_ALTER_TABLE, c.SQLITE_DROP_TABLE, c.SQLITE_DROP_INDEX, c.SQLITE_DROP_VIEW, c.SQLITE_DROP_TRIGGER,
])
const writeActions = new Set([c.SQLITE_INSERT, c.SQLITE_UPDATE, c.SQLITE_DELETE])
const functions = new Set([
  'abs', 'avg', 'char', 'coalesce', 'concat', 'count', 'date', 'datetime', 'format', 'glob',
  'group_concat', 'hex', 'current_date', 'current_time', 'current_timestamp', 'changes', 'last_insert_rowid', 'ifnull', 'iif', 'instr', 'julianday', 'length', 'like', 'lower', 'ltrim',
  'max', 'min', 'nullif', 'printf', 'quote', 'random', 'randomblob', 'replace', 'round',
  'rtrim', 'strftime', 'substr', 'substring', 'sum', 'time', 'total', 'trim', 'typeof', 'unicode',
  'unixepoch', 'upper', 'zeroblob', 'json', 'json_array', 'json_extract', 'json_object',
  'json_remove', 'json_set', 'json_type', 'json_valid', 'json_group_array', 'json_group_object',
  'row_number', 'rank', 'dense_rank', 'lag', 'lead', 'first_value', 'last_value',
  // SQLite calls these internally while preparing ALTER TABLE.
  'sqlite_rename_table', 'sqlite_rename_test', 'sqlite_rename_quotefix', 'sqlite_rename_column',
  'sqlite_drop_column',
])

function restricted(db, mode, work) {
  if (typeof db.setAuthorizer !== 'function') throw new Error('应用数据需要 Node.js 24.10 或更新版本')
  db.setAuthorizer((action, first, second, database) => {
    if (database !== null && database !== 'main') return c.SQLITE_DENY
    if (action === c.SQLITE_SELECT || action === c.SQLITE_READ || action === c.SQLITE_RECURSIVE) return c.SQLITE_OK
    if (action === c.SQLITE_FUNCTION) {
      // The schema helpers are reserved for SQLite's DDL preparation.
      const name = second?.toLowerCase()
      return name && functions.has(name) && (!name.startsWith('sqlite_') || mode === 3) ? c.SQLITE_OK : c.SQLITE_DENY
    }
    if (action === c.SQLITE_ALTER_TABLE && first !== 'main') return c.SQLITE_DENY
    if (mode === 3 && schemaActions.has(action)) return c.SQLITE_OK
    if (mode !== 1 && writeActions.has(action)) return c.SQLITE_OK
    return c.SQLITE_DENY
  })
  try {
    return work()
  } finally {
    db.setAuthorizer(null)
  }
}

function fingerprint(statements) {
  return createHash('sha256').update(JSON.stringify(statements)).digest('hex')
}

function prepareOperations(db, manifest) {
  for (const [name, operation] of Object.entries(manifest.operations)) {
    try {
      restricted(db, operation.mode, () => db.prepare(operation.sql))
    } catch (error) {
      throw new Error(`操作 ${name} 无法准备：${error.message}`)
    }
  }
}

function prepareSchema(db, manifest, apply) {
  const applied = db.prepare('select step, digest from aiea_meta.migrations order by step').all()
  for (const [index, statements] of manifest.migrations.entries()) {
    const digest = fingerprint(statements)
    if (applied[index]) {
      if (applied[index].digest !== digest) throw new Error(`已使用的第 ${index + 1} 条迁移已变化`)
      continue
    }
    if (!apply) throw new Error('此版本所需的数据结构尚未创建')
    try {
      restricted(db, 3, () => {
        for (const sql of statements) db.exec(sql)
      })
    } catch (error) {
      throw new Error(`第 ${index + 1} 条迁移失败：${error.message}`)
    }
    db.prepare('insert into aiea_meta.migrations values (?, ?)').run(index + 1, digest)
  }
}

function executeOperation(db, operation, args) {
  return restricted(db, operation.mode, () => {
    const stmt = db.prepare(operation.sql)
    if (operation.mode === 2) return { changes: Number(stmt.run(...args).changes) }
    const rows = []
    let bytes = 0
    for (const row of stmt.iterate(...args)) {
      bytes += Buffer.byteLength(JSON.stringify(row))
      if (rows.length >= 200 || bytes > 128 * 1024) throw new Error('查询结果过大，请分页')
      rows.push(row)
    }
    return rows
  })
}

function run(job) {
  const db = new DatabaseSync(job.filename, { timeout: 1000, allowExtension: false })
  try {
    // Business tables live in main. The trusted sidecar only records applied migrations.
    // Rollback journals allow a single transaction to cover both local files.
    db.exec('PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF; PRAGMA journal_mode=DELETE; PRAGMA max_page_count=4096; PRAGMA hard_heap_limit=33554432')
    db.prepare('ATTACH DATABASE ? AS aiea_meta').run(job.metadata)
    db.exec('PRAGMA aiea_meta.journal_mode=DELETE')
    db.exec('CREATE TABLE IF NOT EXISTS aiea_meta.migrations (step INTEGER PRIMARY KEY, digest TEXT NOT NULL)')
    db.exec('BEGIN IMMEDIATE')
    try {
      prepareSchema(db, job.manifest, job.apply)
      if (!job.operation) prepareOperations(db, job.manifest)
      if (job.previous) prepareOperations(db, job.previous)
      const result = job.operation ? executeOperation(db, job.operation, job.args) : null
      db.exec(job.probe ? 'ROLLBACK' : 'COMMIT')
      return result
    } catch (error) {
      if (db.isTransaction) db.exec('ROLLBACK')
      throw error
    }
  } finally {
    db.close()
  }
}

try {
  const chunks = []
  for await (const chunk of process.stdin) chunks.push(chunk)
  const result = run(JSON.parse(Buffer.concat(chunks).toString('utf8')))
  process.stdout.write(JSON.stringify({ ok: true, result }))
} catch (error) {
  process.stdout.write(JSON.stringify({ ok: false, error: String(error.message).slice(0, 600) }))
}

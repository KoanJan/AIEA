import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { SCHEMA_SQL } from './schema'

/**
 * 选型说明见 docs/internal/tech-data-persistence.md。
 * 这里的实现用 Node 内置的 node:sqlite（同步 API，与 better-sqlite3 等价用法），
 * 而不是 better-sqlite3：省掉一个原生模块编译环节，部署镜像更小、故障面更少。
 */

const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), '.data')

const SCHEMA_VERSION = 3
type GlobalWithDb = typeof globalThis & { __atomsDb?: DatabaseSync; __atomsSchemaVersion?: number }

export function getDataDir(): string {
  return DATA_DIR
}

export function getDb(): DatabaseSync {
  const g = globalThis as GlobalWithDb
  if (g.__atomsDb && g.__atomsSchemaVersion === SCHEMA_VERSION) return g.__atomsDb

  fs.mkdirSync(DATA_DIR, { recursive: true })
  const db = g.__atomsDb ?? new DatabaseSync(path.join(DATA_DIR, 'app.db'))
  db.exec('pragma busy_timeout = 5000;')
  db.exec('pragma journal_mode = WAL;')
  db.exec('pragma synchronous = NORMAL;')
  db.exec('pragma foreign_keys = ON;')
  db.exec('pragma secure_delete = ON;')
  db.exec(SCHEMA_SQL)

  g.__atomsDb = db
  g.__atomsSchemaVersion = SCHEMA_VERSION
  return db
}

export function now(): number {
  return Date.now()
}

export function uuid(): string {
  return crypto.randomUUID()
}

/** 所有写事务只做数据库操作，模型调用 / 构建一律在事务外 */
export function tx<T>(fn: () => T): T {
  const db = getDb()
  db.exec('begin immediate')
  try {
    const result = fn()
    db.exec('commit')
    return result
  } catch (err) {
    try {
      db.exec('rollback')
    } catch {
      // ignore
    }
    throw err
  }
}

import { hasAppDataLease, withAppDataDirectoryRemoval } from '../app-data/store'
import fs from 'node:fs'
import path from 'node:path'
import { removeBuiltVersions } from '../builder/cache'
import { getDataDir } from '../db/client'
import { deleteProjectRecord, getProject, hasRunningTask, listTasks, listVersions } from '../db/repo'
import { hasProjectWork } from './work'

function removeProjectWorkspaces(projectId: string, taskIds: string[]) {
  const root = path.join(getDataDir(), 'workspaces')
  if (!fs.existsSync(root)) return

  const owned = new Set([`proj-${projectId}`, `manual-${projectId}`, ...taskIds.map((id) => `task-${id}`)])
  for (const entry of fs.readdirSync(root)) {
    if (owned.has(entry) || entry.startsWith(`manual-${projectId}-`) || entry.startsWith(`build-${projectId}-`)) {
      fs.rmSync(path.join(root, entry), { recursive: true, force: true })
    }
  }
}

export function deleteProject(projectId: string): 'deleted' | 'missing' | 'busy' {
  return withAppDataDirectoryRemoval(projectId, () => {
    if (!getProject(projectId)) return 'missing'
    if (hasProjectWork(projectId) || hasRunningTask(projectId) || hasAppDataLease(projectId)) return 'busy'

    const taskIds = listTasks(projectId).map((task) => task.id)
    const versionIds = listVersions(projectId).map((version) => version.id)
    deleteProjectRecord(projectId)
    // 文件都是可重建的产物。清理失败时事务回滚，应用仍可从原快照恢复。
    removeBuiltVersions(versionIds)
    removeProjectWorkspaces(projectId, taskIds)
    return 'deleted'
  }, result => result === 'deleted')
}

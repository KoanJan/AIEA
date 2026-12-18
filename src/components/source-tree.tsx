import { useMemo } from 'react'
import type { FileItem } from './types'

type TreeFile = { name: string; path: string }

type TreeContents = {
  folders: Map<string, TreeContents>
  files: TreeFile[]
}

function buildTree(files: FileItem[]): TreeContents {
  const root: TreeContents = { folders: new Map(), files: [] }
  for (const { path } of files) {
    const segments = path.split('/')
    const name = segments.pop() ?? path
    let parent = root
    for (const segment of segments) {
      let folder = parent.folders.get(segment)
      if (!folder) {
        folder = { folders: new Map(), files: [] }
        parent.folders.set(segment, folder)
      }
      parent = folder
    }
    parent.files.push({ name, path })
  }
  return root
}

const rowClass = 'mono flex w-full min-w-0 items-center gap-1.5 rounded-md py-1.5 pr-2 text-left text-xs focus-visible:-outline-offset-2'

function TreeItems({ tree, selectedPath, onSelect }: {
  tree: TreeContents
  selectedPath: string | null
  onSelect: (path: string) => void
}) {
  return (
    <>
      {[...tree.folders].map(([name, folder]) => (
        <li key={`folder:${name}`}>
          <details open>
            <summary
              title={name}
              className={`source-folder ${rowClass} pl-2 font-medium hover:bg-[var(--bg)]`}
            >
              <span className="source-folder-caret" aria-hidden="true" />
              <span className="source-folder-icon" aria-hidden="true" />
              <span className="truncate">{name}</span>
            </summary>
            <ul className="ml-3 border-l border-[var(--line)] pl-1">
              <TreeItems tree={folder} selectedPath={selectedPath} onSelect={onSelect} />
            </ul>
          </details>
        </li>
      ))}
      {tree.files.map((file) => (
        <li key={file.path}>
          <button
            type="button"
            onClick={() => onSelect(file.path)}
            title={file.path}
            aria-label={file.path}
            aria-pressed={selectedPath === file.path}
            className={`${rowClass} pl-5 ${selectedPath === file.path
              ? 'bg-[var(--accent)] text-[var(--primary)]'
              : 'text-[var(--muted)] hover:bg-[var(--bg)] hover:text-[var(--text)]'}`}
          >
            <span aria-hidden="true" className="h-3 w-2.5 shrink-0 rounded-[2px] border border-current opacity-55" />
            <span className="truncate">{file.name}</span>
          </button>
        </li>
      ))}
    </>
  )
}

export function SourceTree({ files, selectedPath, onSelect }: {
  files: FileItem[]
  selectedPath: string | null
  onSelect: (path: string) => void
}) {
  const tree = useMemo(() => buildTree(files), [files])

  return (
    <ul
      aria-label="文件目录"
      className="w-[min(34%,190px)] shrink-0 overflow-auto border-r border-[var(--line)] bg-[var(--surface-subtle)] px-1.5 py-2"
    >
      <TreeItems tree={tree} selectedPath={selectedPath} onSelect={onSelect} />
    </ul>
  )
}

'use client'

import { PrismLight } from 'react-syntax-highlighter'
import css from 'react-syntax-highlighter/dist/esm/languages/prism/css'
import json from 'react-syntax-highlighter/dist/esm/languages/prism/json'
import markdown from 'react-syntax-highlighter/dist/esm/languages/prism/markdown'
import markup from 'react-syntax-highlighter/dist/esm/languages/prism/markup'
import tsx from 'react-syntax-highlighter/dist/esm/languages/prism/tsx'
import vs from 'react-syntax-highlighter/dist/esm/styles/prism/vs'
import type { FileItem } from './types'

PrismLight.registerLanguage('css', css)
PrismLight.registerLanguage('json', json)
PrismLight.registerLanguage('markdown', markdown)
PrismLight.registerLanguage('markup', markup)
// The TSX grammar also registers JavaScript, JSX, and TypeScript.
PrismLight.registerLanguage('tsx', tsx)

const codeTheme = {
  ...vs,
  linenumber: { color: 'var(--muted)', fontStyle: 'normal' },
}

const languages = new Map([
  ['css', 'css'],
  ['htm', 'markup'],
  ['html', 'markup'],
  ['js', 'javascript'],
  ['json', 'json'],
  ['jsx', 'jsx'],
  ['md', 'markdown'],
  ['ts', 'typescript'],
  ['tsx', 'tsx'],
])

export default function SourceCode({ file }: { file: FileItem }) {
  const extension = file.path.slice(file.path.lastIndexOf('.') + 1).toLowerCase()

  return (
    <PrismLight
      language={languages.get(extension) ?? 'text'}
      style={codeTheme}
      showLineNumbers
      customStyle={{
        margin: 0,
        minHeight: '100%',
        padding: '1rem',
        border: 0,
        background: 'var(--surface)',
        fontSize: '13px',
        lineHeight: 1.65,
        overflow: 'visible',
        tabSize: 2,
      }}
      codeTagProps={{ className: 'mono', style: { fontSize: 'inherit', lineHeight: 'inherit' } }}
    >
      {file.content}
    </PrismLight>
  )
}

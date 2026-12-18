'use client'

import { PrismLight } from 'react-syntax-highlighter'
import css from 'react-syntax-highlighter/dist/esm/languages/prism/css'
import json from 'react-syntax-highlighter/dist/esm/languages/prism/json'
import markdown from 'react-syntax-highlighter/dist/esm/languages/prism/markdown'
import markup from 'react-syntax-highlighter/dist/esm/languages/prism/markup'
import tsx from 'react-syntax-highlighter/dist/esm/languages/prism/tsx'
import type { FileItem } from './types'

PrismLight.registerLanguage('css', css)
PrismLight.registerLanguage('json', json)
PrismLight.registerLanguage('markdown', markdown)
PrismLight.registerLanguage('markup', markup)
// The TSX grammar also registers JavaScript, JSX, and TypeScript.
PrismLight.registerLanguage('tsx', tsx)

const codeTheme = {
  comment: { color: 'var(--muted)', fontStyle: 'italic' },
  doctype: { color: 'var(--muted)' },
  keyword: { color: '#0000ff' },
  atrule: { color: '#0000ff' },
  string: { color: '#a31515' },
  'attr-value': { color: '#a31515' },
  regex: { color: '#a31515' },
  number: { color: '#167875' },
  boolean: { color: '#167875' },
  constant: { color: '#167875' },
  'class-name': { color: '#176b83' },
  tag: { color: '#800000' },
  selector: { color: '#800000' },
  'attr-name': { color: '#a12e34' },
  property: { color: '#a12e34' },
  title: { color: 'var(--primary)', fontWeight: 'bold' },
  important: { fontWeight: 'bold' },
  bold: { fontWeight: 'bold' },
  italic: { fontStyle: 'italic' },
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

/** Small Markdown + KaTeX renderer for the 会诊 tab. Covers what the relay
 * actually emits: headings, paragraphs, lists, quotes, fenced code, tables,
 * bold/italic/inline code/links, and inline/display math. No raw HTML from the
 * text is ever injected; the only innerHTML comes from KaTeX's renderer. */
import katex from 'katex'
import type { ReactNode } from 'react'

const MONO = 'var(--dsw-font-family-code, ui-monospace, SFMono-Regular, Menlo, monospace)'

const S = {
  h1: { fontSize: 16, fontWeight: 600, margin: '10px 0 6px' },
  h2: { fontSize: 15, fontWeight: 600, margin: '10px 0 6px' },
  h3: { fontSize: 14, fontWeight: 600, margin: '8px 0 4px' },
  p: { margin: '6px 0', lineHeight: 1.65 },
  ul: { margin: '6px 0', paddingLeft: 20 },
  li: { margin: '2px 0', lineHeight: 1.6 },
  quote: { margin: '8px 0', padding: '4px 10px', borderLeft: '3px solid var(--dsw-alias-separator, #d4d4d8)', color: 'var(--dsw-alias-text-secondary, #52525b)' },
  codeInline: { fontFamily: MONO, fontSize: 12.5, padding: '1px 5px', borderRadius: 4, background: 'var(--dsw-alias-fill, rgba(0,0,0,0.06))' },
  pre: { fontFamily: MONO, fontSize: 12.5, lineHeight: 1.55, padding: '8px 10px', borderRadius: 8, background: 'var(--dsw-alias-fill, rgba(0,0,0,0.06))', overflowX: 'auto' as const, margin: '8px 0' },
  table: { borderCollapse: 'collapse' as const, margin: '8px 0', fontSize: 12.5 },
  th: { border: '1px solid var(--dsw-alias-separator, #d4d4d8)', padding: '4px 8px', background: 'var(--dsw-alias-fill, rgba(0,0,0,0.04))', textAlign: 'left' as const },
  td: { border: '1px solid var(--dsw-alias-separator, #d4d4d8)', padding: '4px 8px', verticalAlign: 'top' as const },
  mathBlock: { margin: '8px 0', padding: '4px 0', overflowX: 'auto' as const, overflowY: 'hidden' as const },
  hr: { border: 'none', borderTop: '1px solid var(--dsw-alias-separator, #d4d4d8)', margin: '10px 0' },
}

const INLINE = /(`[^`\n]+`|\*\*[^*\n]+\*\*|__[^_\n]+__|~~[^~\n]+~~|\*[^*\n]+\*|\[[^\]\n]+\]\([^)\s]+\)|\\{1,2}\([\s\S]*?\\{1,2}\)|\$[^$\n]+\$)/g

function katexHtml(tex: string, displayMode: boolean): string | null {
  try {
    return katex.renderToString(tex, {
      displayMode,
      throwOnError: false,
      strict: false,
      trust: false,
      output: 'html',
    })
  } catch {
    return null
  }
}

function mathNode(tex: string, displayMode: boolean, key: string): ReactNode {
  const html = katexHtml(tex, displayMode)
  if (html === null) return <span key={key}>{tex}</span>
  return <span key={key} dangerouslySetInnerHTML={{ __html: html }} />
}

function inline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = []
  let last = 0
  let index = 0
  for (const match of text.matchAll(INLINE)) {
    const start = match.index ?? 0
    if (start > last) nodes.push(text.slice(last, start))
    const token = match[0]
    const key = `${keyPrefix}-i${index++}`
    if (token.startsWith('`')) nodes.push(<code key={key} style={S.codeInline}>{token.slice(1, -1)}</code>)
    else if (token.startsWith('**') || token.startsWith('__')) nodes.push(<strong key={key}>{token.slice(2, -2)}</strong>)
    else if (token.startsWith('~~')) nodes.push(<del key={key}>{token.slice(2, -2)}</del>)
    else if (token.startsWith('*')) nodes.push(<em key={key}>{token.slice(1, -1)}</em>)
    else if (token.startsWith('[')) {
      const parts = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(token)
      nodes.push(
        <a key={key} href={parts?.[2] ?? '#'} target="_blank" rel="noreferrer noopener">
          {parts?.[1] ?? token}
        </a>,
      )
    } else if (token.startsWith('$')) {
      nodes.push(mathNode(token.slice(1, -1), false, key))
    } else {
      // \( ... \) or \\( ... \\)
      const tex = token.replace(/^\\{1,2}\(/, '').replace(/\\{1,2}\)$/, '')
      nodes.push(mathNode(tex, false, key))
    }
    last = start + token.length
  }
  if (last < text.length) nodes.push(text.slice(last))
  return nodes
}

interface Block {
  kind: 'p' | 'h' | 'code' | 'ul' | 'ol' | 'quote' | 'table' | 'hr' | 'math'
  level?: number
  lang?: string
  lines: string[]
  rows?: string[][]
}

const RE_FENCE = /^\s*```(.*)$/
const RE_H = /^(#{1,6})\s+(.*)$/
const RE_HR = /^\s{0,3}(-{3,}|\*{3,}|_{3,})\s*$/
const RE_UL = /^(\s*)[-*+]\s+(.*)$/
const RE_OL = /^(\s*)\d+\.\s+(.*)$/
const RE_QUOTE = /^\s*>\s?(.*)$/
const RE_TABLE_SEP = /^\s*\|?[\s:|-]+\|[\s:|-]*$/
const RE_MATH_OPEN = /^\s*(\\\[|\$\$)/
const RE_MATH_OPEN_ESCAPED = /^\s*\\\\\[/

function isMathOpen(line: string): boolean {
  return RE_MATH_OPEN.test(line) || RE_MATH_OPEN_ESCAPED.test(line)
}

function splitRow(line: string): string[] {
  return line.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map(cell => cell.trim())
}

export function parseBlocks(text: string): Block[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  const blocks: Block[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (line.trim() === '') { i += 1; continue }

    const fence = RE_FENCE.exec(line)
    if (fence) {
      const lang = fence[1].trim()
      const body: string[] = []
      i += 1
      while (i < lines.length && !/^\s*```/.test(lines[i])) { body.push(lines[i]); i += 1 }
      i += 1
      blocks.push({ kind: 'code', lang, lines: body })
      continue
    }

    if (isMathOpen(line)) {
      const escaped = RE_MATH_OPEN_ESCAPED.test(line)
      const closing = escaped ? '\\\\]' : /^\s*\\\[/.test(line) ? '\\]' : '$$'
      const body: string[] = []
      const openingStripped = line.replace(/^\s*(\\\\\[|\\\[|\$\$)/, '').trim()
      if (openingStripped !== '' && !openingStripped.endsWith(closing)) body.push(openingStripped)
      i += 1
      while (i < lines.length && !lines[i].trim().endsWith(closing)) {
        body.push(lines[i])
        i += 1
      }
      if (i < lines.length) {
        const tail = lines[i].trim().slice(0, -closing.length).trim()
        if (tail !== '') body.push(tail)
        i += 1
      }
      blocks.push({ kind: 'math', lines: body })
      continue
    }

    const heading = RE_H.exec(line)
    if (heading) {
      blocks.push({ kind: 'h', level: heading[1].length, lines: [heading[2]] })
      i += 1
      continue
    }

    if (RE_HR.test(line)) { blocks.push({ kind: 'hr', lines: [] }); i += 1; continue }

    const quote = RE_QUOTE.exec(line)
    if (quote) {
      const body: string[] = []
      while (i < lines.length) {
        const q = RE_QUOTE.exec(lines[i])
        if (!q) break
        body.push(q[1])
        i += 1
      }
      blocks.push({ kind: 'quote', lines: body })
      continue
    }

    if (line.includes('|') && i + 1 < lines.length && RE_TABLE_SEP.test(lines[i + 1]) && lines[i + 1].includes('-')) {
      const rows: string[][] = [splitRow(line)]
      i += 2
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
        rows.push(splitRow(lines[i]))
        i += 1
      }
      blocks.push({ kind: 'table', lines: [], rows })
      continue
    }

    const ul = RE_UL.exec(line)
    if (ul) {
      const body: string[] = []
      while (i < lines.length) {
        const item = RE_UL.exec(lines[i])
        if (!item) break
        body.push(item[2])
        i += 1
      }
      blocks.push({ kind: 'ul', lines: body })
      continue
    }

    const ol = RE_OL.exec(line)
    if (ol) {
      const body: string[] = []
      while (i < lines.length) {
        const item = RE_OL.exec(lines[i])
        if (!item) break
        body.push(item[2])
        i += 1
      }
      blocks.push({ kind: 'ol', lines: body })
      continue
    }

    const paragraph: string[] = []
    while (i < lines.length && lines[i].trim() !== '') {
      const next = lines[i]
      if (RE_FENCE.test(next) || RE_H.test(next) || RE_HR.test(next) || RE_QUOTE.test(next) || RE_UL.test(next) || RE_OL.test(next) || isMathOpen(next)) break
      paragraph.push(next)
      i += 1
    }
    if (paragraph.length > 0) blocks.push({ kind: 'p', lines: paragraph })
  }
  return blocks
}

export function Markdown({ text }: { text: string }): JSX.Element {
  const blocks = parseBlocks(text)
  return (
    <div>
      {blocks.map((block, index) => {
        const key = `b${index}`
        if (block.kind === 'h') {
          const level = Math.min(3, block.level ?? 1)
          const style = level === 1 ? S.h1 : level === 2 ? S.h2 : S.h3
          return <div key={key} style={style}>{inline(block.lines[0] ?? '', key)}</div>
        }
        if (block.kind === 'hr') return <hr key={key} style={S.hr} />
        if (block.kind === 'code') {
          return (
            <pre key={key} style={S.pre}>
              <code>{block.lines.join('\n')}</code>
            </pre>
          )
        }
        if (block.kind === 'math') {
          return <div key={key} style={S.mathBlock}>{mathNode(block.lines.join('\n'), true, key)}</div>
        }
        if (block.kind === 'quote') {
          return (
            <blockquote key={key} style={S.quote}>
              {block.lines.map((line, lineIndex) => (
                <div key={`${key}-l${lineIndex}`}>{inline(line, `${key}-l${lineIndex}`)}</div>
              ))}
            </blockquote>
          )
        }
        if (block.kind === 'ul' || block.kind === 'ol') {
          const items = block.lines.map((line, itemIndex) => (
            <li key={`${key}-l${itemIndex}`} style={S.li}>{inline(line, `${key}-l${itemIndex}`)}</li>
          ))
          return block.kind === 'ul'
            ? <ul key={key} style={S.ul}>{items}</ul>
            : <ol key={key} style={S.ul}>{items}</ol>
        }
        if (block.kind === 'table' && block.rows) {
          const [head, ...rest] = block.rows
          return (
            <table key={key} style={S.table}>
              <thead>
                <tr>{head.map((cell, cellIndex) => <th key={`${key}-h${cellIndex}`} style={S.th}>{inline(cell, `${key}-h${cellIndex}`)}</th>)}</tr>
              </thead>
              <tbody>
                {rest.map((row, rowIndex) => (
                  <tr key={`${key}-r${rowIndex}`}>
                    {row.map((cell, cellIndex) => <td key={`${key}-r${rowIndex}c${cellIndex}`} style={S.td}>{inline(cell, `${key}-r${rowIndex}c${cellIndex}`)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          )
        }
        return <p key={key} style={S.p}>{inline((block.lines ?? []).join(' '), key)}</p>
      })}
    </div>
  )
}

export default Markdown
/** @vitest-environment jsdom */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Markdown } from '../../src/client/markdown.tsx'

let container: HTMLDivElement
let root: Root

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})

beforeEach(() => {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function render(text: string): void {
  act(() => root.render(<Markdown text={text} />))
}

describe('Markdown', () => {
  it('renders headings, bold, inline code and lists', () => {
    render('## 结论\n\n先测 **切读延迟**，再跑 `pnpm test`。\n\n- 第一点\n- 第二点')
    expect(container.textContent).toContain('结论')
    expect(container.querySelector('strong')?.textContent).toBe('切读延迟')
    expect(container.querySelector('code')?.textContent).toBe('pnpm test')
    expect(container.querySelectorAll('li')).toHaveLength(2)
  })

  it('renders fenced code, tables and display math through KaTeX', () => {
    render([
      '```ts',
      'const x = 1',
      '```',
      '',
      '| a | b |',
      '| --- | --- |',
      '| 1 | 2 |',
      '',
      '\\[',
      '\\sum_{n\\le x} \\lambda(n) = o(x)',
      '\\]',
    ].join('\n'))
    expect(container.querySelector('pre code')?.textContent).toBe('const x = 1')
    expect(container.querySelectorAll('th')).toHaveLength(2)
    expect(container.querySelector('td')?.textContent).toBe('1')
    const math = container.querySelector('.katex-display, .katex')
    expect(math).not.toBeNull()
    expect(container.textContent).not.toContain('\\sum_{n\\le x}')
  })

  it('renders inline math delimiters in both escaped and plain forms', () => {
    render('设 \\(\\lambda(n)\\) 与 $\\mu(n)$ 为乘性函数。')
    const nodes = container.querySelectorAll('.katex')
    expect(nodes.length).toBeGreaterThanOrEqual(2)
    expect(container.textContent).not.toContain('\\lambda')
  })

  it('does not inject raw html', () => {
    render('<img src=x onerror=alert(1)>')
    expect(container.querySelector('img')).toBeNull()
  })
})
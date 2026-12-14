/** @vitest-environment jsdom */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConsultView } from '../../src/client/ConsultView.tsx'
import type { PublicState } from '../../src/host/types.ts'

const brief: PublicState['briefs'][number] = {
  id: 'b1',
  version: 1,
  status: 'pending',
  createdAt: '2026-11-30T00:00:00.000Z',
  items: [
    { id: 'R1', quote: '回填期间业务可读', quoteVerified: 'found' },
  ],
}

const baseState: PublicState = {
  ok: true,
  briefs: [brief],
  activeBriefId: undefined,
  consults: [],
  counters: { planReview: 0, blocked: 0, userChat: 0 },
  relay: { baseUrl: 'https://api.zgonline.top/v1', model: 'gpt-6.2-sol' },
}

let container: HTMLDivElement
let root: Root
let fetchMock: ReturnType<typeof vi.fn>

function response(value: unknown): Response {
  return new Response(JSON.stringify(value), { status: 200, headers: { 'content-type': 'application/json' } })
}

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
  vi.restoreAllMocks()
})

describe('ConsultView', () => {
  it('renders the brief and posts approval', async () => {
    fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/brief/approve')) return response({ ok: true })
      if (url.includes('/state')) return response(baseState)
      return response({ ok: true })
    })
    globalThis.fetch = fetchMock as unknown as typeof fetch

    await act(async () => {
      root.render(<ConsultView sessionId="s1" />)
    })
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 30)) })

    expect(container.textContent).toContain('任务书 v1')
    expect(container.textContent).toContain('回填期间业务可读')
    const approve = [...container.querySelectorAll('button')].find(button => button.textContent === '批准')
    expect(approve).toBeTruthy()

    await act(async () => {
      approve!.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    })
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)) })

    const calls = fetchMock.mock.calls.map(call => String(call[0]))
    expect(calls.some(url => url.includes('/brief/approve'))).toBe(true)
  })

  it('renders a completed consult answer from the thread route', async () => {
    const consult = {
      id: 'c1',
      kind: 'plan_review',
      status: 'completed',
      createdAt: '2026-11-30T00:00:00.000Z',
      updatedAt: '2026-11-30T00:01:00.000Z',
      initiatedBy: 'model',
      reasoningEffort: 'low',
      briefVersion: 1,
      planDigest: 'abc',
      findings: [{ severity: 'warn', issue: '延迟未测' }],
      answer: '结论：先测切读延迟。',
      toolCallsUsed: 0,
      questionsUsed: 0,
      fileBytes: 0,
      activeMs: 0,
      messages: [
        { role: 'user', content: '请复核这份迁移计划。', at: '2026-11-30T00:00:00.000Z' },
        { role: 'assistant', content: '结论：先测切读延迟。\n[WARN] 延迟未测', at: '2026-11-30T00:01:00.000Z' },
      ],
    }
    fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/thread')) return response({ ok: true, consult })
      if (url.includes('/state')) return response({ ...baseState, briefs: [], consults: [consult] })
      return response({ ok: true })
    })
    globalThis.fetch = fetchMock as unknown as typeof fetch

    await act(async () => { root.render(<ConsultView sessionId="s1" />) })
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 40)) })

    expect(container.textContent).toContain('施工员')
    expect(container.textContent).toContain('先测切读延迟')
    expect(container.textContent).toContain('延迟未测')
    expect(container.textContent).toContain('思考强度：low')
  })
})

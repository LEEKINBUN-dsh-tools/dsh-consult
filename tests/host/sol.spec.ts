import { describe, expect, it, vi } from 'vitest'
import { resumeConsult, startConsult, type SolDeps } from '../../src/host/sol.ts'
import type { ChatResult } from '../../src/host/relay.ts'
import { DEFAULT_CONFIG } from '../../src/host/config.ts'
import type { Consult } from '../../src/host/types.ts'

const NOW = '2026-11-30T00:00:00.000Z'

function makeConsult(): Consult {
  return {
    id: 'c1',
    kind: 'plan_review',
    status: 'running',
    createdAt: NOW,
    updatedAt: NOW,
    initiatedBy: 'model',
    findings: [],
    toolCallsUsed: 0,
    questionsUsed: 0,
    fileBytes: 0,
    activeMs: 0,
    messages: [],
  }
}

function deps(chat: SolDeps['chat'], readFile = vi.fn(() => ({ path: 'src/a.ts', bytes: 6, text: 'hello\n' }))): SolDeps {
  return { chat, now: () => NOW, wallClock: () => Date.parse(NOW), readFile }
}

describe('sol loop', () => {
  it('reads a file, then completes with findings', async () => {
    const queue: ChatResult[] = [
      { content: '', toolCalls: [{ id: 't1', type: 'function', function: { name: 'read_file', arguments: '{"path":"src/a.ts"}' } }] },
      { content: '[WARN] 延迟未测\n[BLOCKER] R2 缺失', toolCalls: [] },
    ]
    const chat = vi.fn(async () => queue.shift() as ChatResult)
    const readFile = vi.fn(() => ({ path: 'src/a.ts', bytes: 6, text: 'hello\n' }))
    const consult = makeConsult()
    await startConsult(consult, DEFAULT_CONFIG, deps(chat, readFile), 'packet')
    expect(consult.status).toBe('completed')
    expect(consult.answer).toContain('[BLOCKER]')
    expect(consult.findings.map(f => f.severity)).toEqual(['warn', 'blocker'])
    expect(readFile).toHaveBeenCalledWith('src/a.ts', DEFAULT_CONFIG.maxFileBytes)
    expect(consult.fileBytes).toBe(6)
    expect(consult.toolCallsUsed).toBe(1)
  })

  it('suspends on ask_user and resumes after the answer', async () => {
    const queue: ChatResult[] = [
      { content: '', toolCalls: [{ id: 't1', type: 'function', function: { name: 'ask_user', arguments: '{"question":"切读延迟测过吗？","options":["测过","没测"]}' } }] },
      { content: '结论：先测延迟。', toolCalls: [] },
    ]
    const chat = vi.fn(async () => queue.shift() as ChatResult)
    const consult = makeConsult()
    await startConsult(consult, DEFAULT_CONFIG, deps(chat), 'packet')
    expect(consult.status).toBe('awaiting_user')
    expect(consult.pendingQuestion?.text).toContain('延迟')
    await resumeConsult(consult, DEFAULT_CONFIG, deps(chat), '没测')
    expect(consult.status).toBe('completed')
    expect(consult.answer).toContain('先测延迟')
    expect(consult.messages.some(m => m.role === 'tool' && m.toolCallId === 't1')).toBe(true)
  })

  it('stops after the tool-call cap', async () => {
    const chat = vi.fn(async () => ({
      content: '',
      toolCalls: [{ id: `t${Math.random()}`, type: 'function', function: { name: 'read_file', arguments: '{"path":"src/a.ts"}' } }],
    } as ChatResult))
    const consult = makeConsult()
    const config = { ...DEFAULT_CONFIG, maxToolCalls: 2 }
    await startConsult(consult, config, deps(chat), 'packet')
    expect(consult.status).toBe('failed')
    expect(consult.error).toContain('上限')
  })

  it('rejects multiple tool calls in one message but keeps going', async () => {
    const queue: ChatResult[] = [
      {
        content: '',
        toolCalls: [
          { id: 'a', type: 'function', function: { name: 'read_file', arguments: '{"path":"src/a.ts"}' } },
          { id: 'b', type: 'function', function: { name: 'read_file', arguments: '{"path":"src/a.ts"}' } },
        ],
      },
      { content: 'done', toolCalls: [] },
    ]
    const chat = vi.fn(async () => queue.shift() as ChatResult)
    const consult = makeConsult()
    await startConsult(consult, DEFAULT_CONFIG, deps(chat), 'packet')
    expect(consult.status).toBe('completed')
    expect(consult.toolCallsUsed).toBe(2)
    expect(consult.messages.some(m => m.role === 'tool' && m.content.includes('一次只允许一个工具调用'))).toBe(true)
  })

  it('carries the remaining active budget across a resume', async () => {
    const consult = makeConsult()
    consult.activeMs = 9000
    const config = { ...DEFAULT_CONFIG, consultTimeoutMs: 10000, requestTimeoutMs: 10000 }
    let fakeNow = 0
    const durations = [600, 200]
    const timeouts: number[] = []
    const queue: ChatResult[] = [
      { content: '', toolCalls: [{ id: 't1', type: 'function', function: { name: 'ask_user', arguments: '{"question":"继续？"}' } }] },
      { content: 'done', toolCalls: [] },
    ]
    const chat = vi.fn(async (_messages: unknown, _tools: unknown, timeoutMs: number) => {
      timeouts.push(timeoutMs)
      fakeNow += durations[timeouts.length - 1] ?? 0
      return queue.shift() as ChatResult
    })
    const deps2: SolDeps = {
      chat,
      now: () => NOW,
      clock: () => fakeNow,
      wallClock: () => Date.parse(NOW),
      readFile: vi.fn(() => ({ path: 'src/a.ts', bytes: 6, text: 'hello\n' })),
    }
    await startConsult(consult, config, deps2, 'packet')
    expect(consult.status).toBe('awaiting_user')
    expect(timeouts[0]).toBe(1000)
    await resumeConsult(consult, config, deps2, '继续')
    expect(consult.status).toBe('completed')
    expect(timeouts[1]).toBe(400)
    expect(consult.activeMs).toBe(9800)
  })

  it('keeps the partial answer when the relay stream breaks', async () => {
    const error = Object.assign(new Error('传输中断 9m0s：other side closed'), { code: 'STREAM_INTERRUPTED', partial: '半份回答' })
    const chat = vi.fn(async () => {
      throw error
    })
    const consult = makeConsult()
    await startConsult(consult, DEFAULT_CONFIG, deps(chat), 'packet')
    expect(consult.status).toBe('interrupted')
    expect(consult.answer).toBe('半份回答')
    expect(consult.error).toContain('已保留')
    expect(consult.progress).toBeUndefined()
  })

  it('fails without an answer when nothing arrived', async () => {
    const chat = vi.fn(async () => {
      throw Object.assign(new Error('中转站网关 504（等待 20m0s）'), { code: 'GATEWAY_TIMEOUT' })
    })
    const consult = makeConsult()
    await startConsult(consult, DEFAULT_CONFIG, deps(chat), 'packet')
    expect(consult.status).toBe('failed')
    expect(consult.answer).toBeUndefined()
    expect(consult.error).toContain('504')
  })
})
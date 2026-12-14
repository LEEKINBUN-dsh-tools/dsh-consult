import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { RelayError, relayChat, type ChatMessage, type RelayProgress } from '../../src/host/relay.ts'
import { DEFAULT_CONFIG, type ConsultConfig } from '../../src/host/config.ts'

const MESSAGES: ChatMessage[] = [{ role: 'user', content: 'ping' }]

function sse(events: unknown[]): string {
  const lines = events.map(event => `data: ${JSON.stringify(event)}`)
  lines.push('data: [DONE]')
  return lines.join('\n\n') + '\n\n'
}

const TOOL_SSE = sse([
  { choices: [{ delta: { role: 'assistant' } }] },
  { choices: [{ delta: { reasoning_content: '想一想' } }] },
  { choices: [{ delta: { content: '你好' } }] },
  { choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_1', function: { name: 'read_file', arguments: '{"pa' } }] } }] },
  { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: 'th":"a"}' } }] } }] },
  { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
  { usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } },
])

let server: http.Server
let base = ''
let hits = 0
let flakyHits = 0

beforeAll(async () => {
  process.env.TEST_SOL_KEY = 'sk-test-key'
  server = http.createServer((req, res) => {
    hits += 1
    if (req.url === '/chat/completions') {
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.end(TOOL_SSE)
      return
    }
    if (req.url === '/cut/chat/completions') {
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.write('data: {"choices":[{"delta":{"content":"半"}}]}\n\n')
      setTimeout(() => res.destroy(), 30)
      return
    }
    if (req.url === '/flaky/chat/completions') {
      flakyHits += 1
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      if (flakyHits === 1) {
        res.end('data: {"error":{"message":"upstream interrupted"}}\n\n')
        return
      }
      res.end(sse([{ choices: [{ delta: { content: '重试成功' }, finish_reason: 'stop' }] }]))
      return
    }
    if (req.url === '/errmid/chat/completions') {
      res.writeHead(200, { 'content-type': 'text/event-stream' })
      res.write('data: {"choices":[{"delta":{"content":"半个回答"}}]}\n\n')
      res.end('data: {"error":{"message":"upstream interrupted"}}\n\n')
      return
    }
    if (req.url === '/gateway/chat/completions') {
      res.writeHead(504, { 'content-type': 'text/html' })
      res.end('<html><head><title>504 Gateway Time-out</title></head><body>nginx/1.18.0</body></html>')
      return
    }
    if (req.url === '/json/chat/completions') {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }))
      return
    }
    res.writeHead(404).end()
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()))
})

function configAt(root: string, extra: Partial<ConsultConfig> = {}): ConsultConfig {
  return {
    ...DEFAULT_CONFIG,
    relayBaseUrl: `${base}${root}`,
    apiKeyEnv: 'TEST_SOL_KEY',
    apiKeyFile: 'unused',
    requestTimeoutMs: 15_000,
    idleTimeoutMs: 15_000,
    consultTimeoutMs: 60_000,
    stream: true,
    ...extra,
  }
}

describe('relay streaming', () => {
  it('parses content, tool-call deltas and usage from SSE', async () => {
    const progress: RelayProgress[] = []
    const result = await relayChat(configAt(''), MESSAGES, [], 15_000, undefined, p => progress.push({ ...p }))
    expect(result.content).toBe('你好')
    expect(result.toolCalls).toHaveLength(1)
    expect(result.toolCalls[0].id).toBe('call_1')
    expect(result.toolCalls[0].function.name).toBe('read_file')
    expect(result.toolCalls[0].function.arguments).toBe('{"path":"a"}')
    expect(result.usage).toEqual({ prompt: 10, completion: 5, total: 15 })
    expect(result.finish).toBe('tool_calls')
    expect(progress.some(p => p.phase === 'headers')).toBe(true)
    expect(progress.some(p => p.phase === 'streaming' && p.chars > 0)).toBe(true)
    expect(progress[progress.length - 1].chars).toBe(2)
    expect(progress[progress.length - 1].reasoningChars).toBe(3)
  })

  it('keeps partial text when the stream is cut', async () => {
    let error: RelayError | null = null
    try {
      await relayChat(configAt('/cut'), MESSAGES, [], 15_000)
    } catch (caught) {
      error = caught as RelayError
    }
    expect(error).toBeInstanceOf(RelayError)
    expect(error?.code).toBe('STREAM_INTERRUPTED')
    expect(error?.partial).toBe('半')
  })

  it('retries once when the relay reports interruption before any content', async () => {
    flakyHits = 0
    const result = await relayChat(configAt('/flaky'), MESSAGES, [], 15_000)
    expect(result.content).toBe('重试成功')
    expect(flakyHits).toBe(2)
  })

  it('keeps partial text and does not retry when the interruption follows content', async () => {
    let error: RelayError | null = null
    try {
      await relayChat(configAt('/errmid'), MESSAGES, [], 15_000)
    } catch (caught) {
      error = caught as RelayError
    }
    expect(error?.code).toBe('STREAM_ERROR')
    expect(error?.partial).toBe('半个回答')
    expect(error?.message).toContain('中转站报告中断')
  })

  it('reports a gateway 504 as GATEWAY_TIMEOUT without retrying', async () => {
    hits = 0
    let error: RelayError | null = null
    try {
      await relayChat(configAt('/gateway'), MESSAGES, [], 15_000)
    } catch (caught) {
      error = caught as RelayError
    }
    expect(error?.code).toBe('GATEWAY_TIMEOUT')
    expect(error?.message).toContain('504')
    expect(hits).toBe(1)
  })

  it('still parses a plain JSON body when the relay ignores stream', async () => {
    const result = await relayChat(configAt('/json', { stream: true }), MESSAGES, [], 15_000)
    expect(result.content).toBe('ok')
    expect(result.usage?.total).toBe(2)
  })

  it('sends reasoning_effort only when configured', async () => {
    const bodies: string[] = []
    const capture = http.createServer((req, res) => {
      let body = ''
      req.on('data', chunk => (body += chunk))
      req.on('end', () => {
        bodies.push(body)
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        res.end(sse([{ choices: [{ delta: { content: 'x' }, finish_reason: 'stop' }] }]))
      })
    })
    await new Promise<void>(resolve => capture.listen(0, '127.0.0.1', resolve))
    const port = (capture.address() as AddressInfo).port
    try {
      const cfg = configAt('', { relayBaseUrl: `http://127.0.0.1:${port}`, reasoningEffort: 'low' })
      await relayChat(cfg, MESSAGES, [], 15_000)
      expect(JSON.parse(bodies[0]).reasoning_effort).toBe('low')
      await relayChat(configAt('', { relayBaseUrl: `http://127.0.0.1:${port}` }), MESSAGES, [], 15_000)
      expect(JSON.parse(bodies[1]).reasoning_effort).toBeUndefined()
      expect(JSON.parse(bodies[1]).stream).toBe(true)
    } finally {
      await new Promise<void>(resolve => capture.close(() => resolve()))
    }
  })
})




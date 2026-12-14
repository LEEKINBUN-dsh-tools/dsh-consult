import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { apply } from '../../src/host/index.ts'

let server: http.Server
let base = ''

function sse(content: string): string {
  return [
    `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: 'stop' }] })}`,
    `data: ${JSON.stringify({ usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 } })}`,
    'data: [DONE]',
  ].join('\n\n') + '\n\n'
}

beforeAll(async () => {
  process.env.TEST_BG_KEY = 'sk-test'
  server = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    setTimeout(() => res.end(sse('后台回答')), 400)
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})

afterAll(async () => {
  await new Promise<void>(resolve => server.close(() => resolve()))
})

function fakeCtx(): { ctx: never; definitions: Array<{ name: string; execute: (args: unknown, exec: unknown) => Promise<string> }> } {
  const definitions: Array<{ name: string; execute: (args: unknown, exec: unknown) => Promise<string> }> = []
  const ctx = {
    get(name: string) {
      if (name === 'tools') return { register(tool: never) { definitions.push(tool); return () => {} }, guard() { return () => {} } }
      if (name === 'webServer') return { register() { return () => {} } }
      if (name === 'systemPrompt') return { section() {} }
      return false
    },
    effect(fn: () => unknown) { const value = fn(); return typeof value === 'function' ? value : () => {} },
  }
  return { ctx: ctx as never, definitions }
}

describe('background consult', () => {
  it('returns immediately and finishes in the background', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'consult-bg-'))
    try {
      const { ctx, definitions } = fakeCtx()
      apply(ctx, {
        dataDir: dir,
        relayBaseUrl: base,
        apiKeyEnv: 'TEST_BG_KEY',
        apiKeyFile: 'unused',
        stream: true,
        consultTimeoutMs: 60_000,
        requestTimeoutMs: 60_000,
        idleTimeoutMs: 60_000,
      })
      const consult = definitions.find(tool => tool.name === 'consult_sol')!
      const get = definitions.find(tool => tool.name === 'get_consult')!
      const exec = { agent: { session: { header: { id: 'sess-bg', cwd: dir } } } }

      const started = Date.now()
      const raw = JSON.parse(await consult.execute({
        kind: 'chat',
        question: '测试后台',
        context: '这是一条用于后台会诊测试的上下文，长度超过四十个字符，足以通过校验；不需要真实回答质量。',
        background: true,
      }, exec))
      expect(Date.now() - started).toBeLessThan(300)
      expect(raw.background).toBe(true)
      expect(raw.status).toBe('running')

      await new Promise(resolve => setTimeout(resolve, 900))
      const after = JSON.parse(await get.execute({ consultId: raw.consultId }, exec))
      expect(after.status).toBe('completed')
      expect(after.answer).toBe('后台回答')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('rejects background for plan_review', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'consult-bg-'))
    try {
      const { ctx, definitions } = fakeCtx()
      apply(ctx, { dataDir: dir, relayBaseUrl: base, apiKeyEnv: 'TEST_BG_KEY', apiKeyFile: 'unused' })
      const consult = definitions.find(tool => tool.name === 'consult_sol')!
      const exec = { agent: { session: { header: { id: 'sess-bg2', cwd: dir } } } }
      const raw = JSON.parse(await consult.execute({ kind: 'plan_review', background: true, brief_version: 1, plan: '# x' }, exec))
      expect(raw.ok).toBe(false)
      expect(raw.error).toContain('background')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
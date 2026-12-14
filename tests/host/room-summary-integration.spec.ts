import { createServer } from 'node:http'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { apply } from '../../src/host/index.ts'

function fakeCtx() {
  const definitions: Array<{ name: string; execute: (args: unknown, exec: unknown) => Promise<unknown> }> = []
  const ctx = {
    get(name: string) {
      if (name === 'tools') return { register(tool: { name: string; execute: (args: unknown, exec: unknown) => Promise<unknown> }) { definitions.push(tool); return () => {} }, guard() { return () => {} } }
      if (name === 'webServer') return { register() { return () => {} } }
      if (name === 'systemPrompt') return { section() {} }
      return false
    },
    effect(fn: () => unknown) { const value = fn(); return typeof value === 'function' ? value : () => {} },
  }
  return { ctx, definitions }
}

describe('room summary in chat packets', () => {
  it('adds prior consult Q/A to the next chat packet, not the first', async () => {
    const bodies: string[] = []
    const server = createServer((req, res) => {
      let body = ''
      req.on('data', chunk => { body += String(chunk) })
      req.on('end', () => {
        bodies.push(body)
        res.writeHead(200, { 'content-type': 'application/json' })
        res.end(JSON.stringify({
          choices: [{ message: { content: '第一轮答案：先回填，再切读。' }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
        }))
      })
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', () => resolve()))
    const port = (server.address() as { port: number }).port
    const dir = mkdtempSync(join(tmpdir(), 'dsh-consult-summary-'))
    const keyFile = join(dir, 'key.txt')
    writeFileSync(keyFile, 'sk-test-1234567890123456', 'utf8')
    try {
      const { ctx, definitions } = fakeCtx()
      apply(ctx, {
        dataDir: dir,
        apiKeyFile: keyFile,
        relayBaseUrl: `http://127.0.0.1:${port}/v1`,
        relayModel: 'mock',
      })
      const consult = definitions.find(tool => tool.name === 'consult_sol')
      expect(consult).toBeTruthy()
      const exec = { agent: { session: { header: { id: 's-summary', cwd: dir } } } }
      const first = JSON.parse(await consult!.execute({
        kind: 'chat',
        question: '第一问：先切读还是先回填？',
        context: '我们在迁移 1.2 万份日志，任务书 R1 要求回填期间业务可读，R2 要求窗口不超过两小时；计划是双写 → 回填 → 切读。',
      }, exec) as string)
      expect(first.ok).toBe(true)
      const second = JSON.parse(await consult!.execute({
        kind: 'chat',
        question: '第二问：那回退顺序呢？',
        context: '沿上一问的迁移计划，回退要保证旧表仍可读，且窗口不超过两小时；回退触发点和切回顺序也要说明。',
      }, exec) as string)
      expect(second.ok).toBe(true)
      expect(bodies).toHaveLength(2)
      const firstPacket = JSON.parse(bodies[0]).messages[1].content as string
      const secondPacket = JSON.parse(bodies[1]).messages[1].content as string
      expect(firstPacket).not.toContain('本会话最近会诊')
      expect(secondPacket).toContain('本会话最近会诊')
      expect(secondPacket).toContain('第一问')
      expect(secondPacket).toContain('第一轮答案')
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()))
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
import { describe, expect, it, vi } from 'vitest'
import { registerRoutes } from '../../src/host/routes.ts'
import { RoomStore } from '../../src/host/store.ts'
import { DEFAULT_CONFIG } from '../../src/host/config.ts'
import { newBrief } from '../../src/host/brief.ts'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const NOW = '2026-11-30T00:00:00.000Z'

function makeServer() {
  const handlers = new Map<string, (req: any, res: any) => Promise<void>>()
  const server = {
    register(route: { path: string; handler: (req: any, res: any) => Promise<void> }) {
      handlers.set(route.path, route.handler)
      return () => { handlers.delete(route.path) }
    },
  }
  return { server, handlers }
}

function makeReq(method: string, url: string, body?: string) {
  const handlers = new Map<string, Array<(chunk?: Buffer) => void>>()
  const req = {
    method,
    url,
    headers: {},
    on(event: string, fn: (chunk?: Buffer) => void) {
      const list = handlers.get(event) ?? []
      list.push(fn)
      handlers.set(event, list)
    },
  }
  queueMicrotask(() => {
    if (body !== undefined) for (const fn of handlers.get('data') ?? []) fn(Buffer.from(body, 'utf8'))
    for (const fn of handlers.get('end') ?? []) fn()
  })
  return req
}

function makeRes() {
  const out = { status: 0, headers: {} as Record<string, string>, body: '' }
  const res = {
    writeHead(status: number, headers?: Record<string, string>) {
      out.status = status
      out.headers = headers ?? {}
    },
    end(chunk?: string) {
      out.body = chunk ?? ''
    },
  }
  return { res, out }
}

describe('routes', () => {
  it('serves state and approves a pending brief', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dsh-consult-routes-'))
    try {
      const store = new RoomStore(dir)
      const room = store.getSync('s1')
      const brief = newBrief(room, [{ id: 'R1', quote: '不停写', quoteVerified: 'found' }], NOW)
      store.save(room)
      const { server, handlers } = makeServer()
      registerRoutes(server as never, {
        store,
        config: DEFAULT_CONFIG,
        now: () => NOW,
        onAnswer: vi.fn(),
        onUserChat: () => ({ ok: true }),
      })

      const state = makeRes()
      await handlers.get('/dsh-consult/state')!(makeReq('GET', '/dsh-consult/state?sessionId=s1'), state.res)
      expect(state.out.status).toBe(200)
      const parsed = JSON.parse(state.out.body)
      expect(parsed.ok).toBe(true)
      expect(parsed.briefs[0].id).toBe(brief.id)

      const approve = makeRes()
      await handlers.get('/dsh-consult/brief/approve')!(
        makeReq('POST', '/dsh-consult/brief/approve', JSON.stringify({ sessionId: 's1', briefId: brief.id })),
        approve.res,
      )
      expect(approve.out.status).toBe(200)
      expect(store.getSync('s1').briefs[0].status).toBe('approved')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('starts a user chat through the ask route', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'dsh-consult-routes-'))
    try {
      const store = new RoomStore(dir)
      const onUserChat = vi.fn(() => ({ ok: true as const }))
      const { server, handlers } = makeServer()
      registerRoutes(server as never, {
        store,
        config: DEFAULT_CONFIG,
        now: () => NOW,
        onAnswer: vi.fn(),
        onUserChat,
      })
      const res = makeRes()
      await handlers.get('/dsh-consult/ask')!(
        makeReq('POST', '/dsh-consult/ask', JSON.stringify({ sessionId: 's1', text: '看看这个' })),
        res.res,
      )
      expect(res.out.status).toBe(202)
      expect(onUserChat).toHaveBeenCalledWith('s1', '看看这个')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
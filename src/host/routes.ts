/** Same-origin JSON routes for the 会诊 tab. The routes expose no key and no
 * other session's data; the page gets exactly its own room. */
import { existsSync, readFileSync } from 'node:fs'
import { join, normalize } from 'node:path'
import type { ConsultConfig } from './config.ts'
import type { RoomStore } from './store.ts'
import { approveBrief, rejectBrief } from './brief.ts'
import { publicConsult, type Consult, type PublicState } from './types.ts'

interface WebServerLike {
  register(route: { kind: 'exact' | 'prefix'; path: string; handler: (req: ReqLike, res: ResLike) => void | Promise<void> }): () => void
}

interface ReqLike {
  method?: string
  url?: string
  headers: Record<string, string | string[] | undefined>
  on(event: string, fn: (chunk?: Buffer) => void): void
}

interface ResLike {
  writeHead(status: number, headers?: Record<string, string>): void
  end(chunk?: string | Buffer): void
}

export interface RouteDeps {
  store: RoomStore
  config: ConsultConfig
  now: () => string
  /** Directory holding katex.css and fonts/, served under /dsh-consult/assets. */
  assetsDir?: string
  onAnswer: (sessionId: string, consultId: string, text: string) => void
  onUserChat: (sessionId: string, text: string) => { ok: true } | { ok: false; error: string }
}

function json(res: ResLike, status: number, value: unknown): void {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(JSON.stringify(value))
}

function sameOrigin(req: ReqLike): boolean {
  const origin = req.headers.origin
  if (typeof origin !== 'string' || origin === '') return true
  return /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin)
}

function readJson(req: ReqLike): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks: Buffer[] = []
    req.on('data', (chunk) => {
      if (!chunk) return
      size += chunk.length
      if (size > 262_144) {
        reject(new Error('body too large'))
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8')
        const value = text === '' ? {} : JSON.parse(text)
        resolve(value && typeof value === 'object' ? value as Record<string, unknown> : {})
      } catch {
        reject(new Error('invalid json'))
      }
    })
    req.on('error', () => reject(new Error('read error')))
  })
}

function stateOf(deps: RouteDeps, room: ReturnType<RoomStore['getSync']>): PublicState {
  return {
    ok: true,
    briefs: room.briefs,
    activeBriefId: room.activeBriefId,
    consults: room.consults.map(publicConsult),
    counters: room.counters,
    relay: { baseUrl: deps.config.relayBaseUrl, model: deps.config.relayModel },
  }
}

export function registerRoutes(webServer: WebServerLike, deps: RouteDeps): Array<() => void> {
  const { store } = deps
  const getRoom = (url: URL): { sessionId: string; room: ReturnType<RoomStore['getSync']> } | null => {
    const sessionId = url.searchParams.get('sessionId') ?? ''
    if (sessionId === '') return null
    return { sessionId, room: store.getSync(sessionId) }
  }

  const state = async (req: ReqLike, res: ResLike): Promise<void> => {
    if (req.method !== 'GET') return json(res, 405, { ok: false, error: 'GET only' })
    if (!sameOrigin(req)) return json(res, 403, { ok: false, error: 'origin denied' })
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const got = getRoom(url)
    if (!got) return json(res, 400, { ok: false, error: 'sessionId required' })
    json(res, 200, stateOf(deps, got.room))
  }

  const thread = async (req: ReqLike, res: ResLike): Promise<void> => {
    if (req.method !== 'GET') return json(res, 405, { ok: false, error: 'GET only' })
    if (!sameOrigin(req)) return json(res, 403, { ok: false, error: 'origin denied' })
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const got = getRoom(url)
    if (!got) return json(res, 400, { ok: false, error: 'sessionId required' })
    const id = url.searchParams.get('consultId') ?? ''
    const consult = got.room.consults.find(c => c.id === id)
    if (!consult) return json(res, 404, { ok: false, error: 'consult not found' })
    json(res, 200, { ok: true, consult })
  }

  const approve = async (req: ReqLike, res: ResLike): Promise<void> => {
    if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'POST only' })
    if (!sameOrigin(req)) return json(res, 403, { ok: false, error: 'origin denied' })
    try {
      const body = await readJson(req)
      const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
      const briefId = typeof body.briefId === 'string' ? body.briefId : ''
      if (sessionId === '' || briefId === '') return json(res, 400, { ok: false, error: 'sessionId/briefId required' })
      const result = store.mutate(sessionId, room => approveBrief(room, briefId, deps.now()))
      if (!result.ok) return json(res, 409, result)
      json(res, 200, { ok: true, brief: result.brief })
    } catch (error) {
      json(res, 400, { ok: false, error: (error as Error).message })
    }
  }

  const reject = async (req: ReqLike, res: ResLike): Promise<void> => {
    if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'POST only' })
    if (!sameOrigin(req)) return json(res, 403, { ok: false, error: 'origin denied' })
    try {
      const body = await readJson(req)
      const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
      const briefId = typeof body.briefId === 'string' ? body.briefId : ''
      const reason = typeof body.reason === 'string' ? body.reason : ''
      if (sessionId === '' || briefId === '') return json(res, 400, { ok: false, error: 'sessionId/briefId required' })
      const result = store.mutate(sessionId, room => rejectBrief(room, briefId, reason, deps.now()))
      if (!result.ok) return json(res, 409, result)
      json(res, 200, { ok: true, brief: result.brief })
    } catch (error) {
      json(res, 400, { ok: false, error: (error as Error).message })
    }
  }

  const ask = async (req: ReqLike, res: ResLike): Promise<void> => {
    if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'POST only' })
    if (!sameOrigin(req)) return json(res, 403, { ok: false, error: 'origin denied' })
    try {
      const body = await readJson(req)
      const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
      const text = typeof body.text === 'string' ? body.text.trim() : ''
      const consultId = typeof body.consultId === 'string' ? body.consultId : ''
      if (sessionId === '' || text === '') return json(res, 400, { ok: false, error: 'sessionId/text required' })
      if (consultId !== '') {
        const room = store.getSync(sessionId)
        const consult = room.consults.find(c => c.id === consultId)
        if (!consult) return json(res, 404, { ok: false, error: 'consult not found' })
        if (consult.status !== 'awaiting_user') return json(res, 409, { ok: false, error: `consult status is ${consult.status}` })
        deps.onAnswer(sessionId, consultId, text)
        return json(res, 202, { ok: true, accepted: true })
      }
      const result = deps.onUserChat(sessionId, text)
      if (!result.ok) return json(res, 409, result)
      json(res, 202, { ok: true, accepted: true })
    } catch (error) {
      json(res, 400, { ok: false, error: (error as Error).message })
    }
  }

  const ASSET_PREFIX = '/dsh-consult/assets/'
  const MIME: Record<string, string> = {
    '.css': 'text/css; charset=utf-8',
    '.woff2': 'font/woff2',
    '.woff': 'font/woff',
    '.ttf': 'font/ttf',
  }

  const assets = async (req: ReqLike, res: ResLike): Promise<void> => {
    if (req.method !== 'GET') return json(res, 405, { ok: false, error: 'GET only' })
    const dir = deps.assetsDir
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    if (!dir || !url.pathname.startsWith(ASSET_PREFIX)) return json(res, 404, { ok: false, error: 'not found' })
    const rel = decodeURIComponent(url.pathname.slice(ASSET_PREFIX.length))
    if (rel === '' || rel.includes('..') || rel.includes('\\')) return json(res, 404, { ok: false, error: 'not found' })
    const root = normalize(dir)
    const file = normalize(join(root, rel))
    if (!file.startsWith(root) || !existsSync(file)) return json(res, 404, { ok: false, error: 'not found' })
    const ext = file.slice(file.lastIndexOf('.'))
    res.writeHead(200, {
      'content-type': MIME[ext] ?? 'application/octet-stream',
      'cache-control': 'public, max-age=86400',
    })
    res.end(readFileSync(file))
  }

  const routes: Array<{ kind: 'exact' | 'prefix'; path: string; handler: (req: ReqLike, res: ResLike) => Promise<void> }> = [
    { kind: 'prefix', path: '/dsh-consult/assets', handler: assets },
    { kind: 'exact', path: '/dsh-consult/state', handler: state },
    { kind: 'exact', path: '/dsh-consult/thread', handler: thread },
    { kind: 'exact', path: '/dsh-consult/brief/approve', handler: approve },
    { kind: 'exact', path: '/dsh-consult/brief/reject', handler: reject },
    { kind: 'exact', path: '/dsh-consult/ask', handler: ask },
  ]
  return routes.map(route => webServer.register(route))
}

export type { Consult }
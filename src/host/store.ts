/** Per-session sidecar storage. The room record is the single source of truth
 * for briefs, consults and the side conversation; the main session log only
 * carries the ordinary tool call/result that references a consult id. */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import type { Consult, RoomState } from './types.ts'
import { freshRoom } from './types.ts'

const MAX_CONSULTS = 50
const MAX_MESSAGES = 200
const MAX_ANSWER_CHARS = 40_000
const MAX_SIDECAR_BYTES = 4 * 1024 * 1024

export function resolveDshHome(config: { dataDir?: string } = {}): string {
  const explicit = process.env.DSH_HOME
  if (typeof explicit === 'string' && explicit.trim() !== '') return explicit.trim()
  return join(homedir(), '.dsh')
}

export function defaultDataDir(config: { dataDir?: string } = {}): string {
  if (config.dataDir) return config.dataDir
  return join(resolveDshHome(config), 'plugin-data', 'dsh-consult', 'sessions')
}

export function sessionKey(sessionId: string): string {
  return createHash('sha256').update(sessionId, 'utf8').digest('hex').slice(0, 32)
}

export function trimRoom(room: RoomState): RoomState {
  const consults = room.consults.slice(-MAX_CONSULTS).map(c => trimConsult(c))
  const briefs = room.briefs.slice(-MAX_CONSULTS)
  return { ...room, consults, briefs }
}

function trimConsult(c: Consult): Consult {
  const messages = c.messages.slice(-MAX_MESSAGES)
  const answer = typeof c.answer === 'string' && c.answer.length > MAX_ANSWER_CHARS ? c.answer.slice(0, MAX_ANSWER_CHARS) + '\n…[truncated]' : c.answer
  return { ...c, messages, answer }
}

function validRoom(value: unknown, sessionId: string, now: string): RoomState | null {
  if (!value || typeof value !== 'object') return null
  const r = value as Partial<RoomState>
  if (r.version !== 1 || typeof r.sessionId !== 'string') return null
  if (!Array.isArray(r.briefs) || !Array.isArray(r.consults)) return null
  if (!r.counters || typeof r.counters.planReview !== 'number' || typeof r.counters.blocked !== 'number') return null
  const consults = (r.consults as Consult[]).map(c => ({
    ...c,
    activeMs: typeof c.activeMs === 'number' ? c.activeMs : 0,
    ...(c.status === 'running'
      ? { status: 'interrupted' as const, error: c.error ?? '宿主重启，会诊中断', updatedAt: now, activeSince: undefined }
      : {}),
  }))
  return {
    ...freshRoom(sessionId, now),
    ...r,
    consults,
    sessionId,
    counters: {
      planReview: r.counters.planReview,
      blocked: r.counters.blocked,
      userChat: typeof r.counters.userChat === 'number' ? r.counters.userChat : 0,
    },
    updatedAt: typeof r.updatedAt === 'string' ? r.updatedAt : now,
  }
}

export class RoomStore {
  readonly dir: string
  private readonly cache = new Map<string, RoomState>()
  private readonly warnings: string[] = []

  constructor(dataDir: string) {
    this.dir = dataDir
  }

  pathFor(sessionId: string): string {
    return join(this.dir, `${sessionKey(sessionId)}.json`)
  }

  getSync(sessionId: string): RoomState {
    const cached = this.cache.get(sessionId)
    if (cached) return cached
    const now = new Date().toISOString()
    const file = this.pathFor(sessionId)
    if (!existsSync(file)) {
      const room = freshRoom(sessionId, now)
      this.cache.set(sessionId, room)
      return room
    }
    try {
      const raw = readFileSync(file, 'utf8')
      if (raw.length > MAX_SIDECAR_BYTES) throw new Error('sidecar too large')
      const parsed = validRoom(JSON.parse(raw), sessionId, now)
      if (!parsed) throw new Error('invalid sidecar shape')
      const room = trimRoom(parsed)
      this.cache.set(sessionId, room)
      return room
    } catch (error) {
      this.warnings.push(`${sessionId}: ${(error as Error).message}`)
      const room = freshRoom(sessionId, now)
      this.cache.set(sessionId, room)
      return room
    }
  }

  save(room: RoomState): void {
    const trimmed = trimRoom(room)
    this.cache.set(room.sessionId, trimmed)
    mkdirSync(this.dir, { recursive: true })
    const file = this.pathFor(room.sessionId)
    const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`
    writeFileSync(tmp, JSON.stringify(trimmed, null, 2), { encoding: 'utf8', mode: 0o600 })
    renameSync(tmp, file)
  }

  /** Synchronous mutation so quota reservation and brief approval cannot race
   * an await. Callers do slow relay work only after this returns. */
  mutate<T>(sessionId: string, fn: (room: RoomState) => T): T {
    const room = this.getSync(sessionId)
    const result = fn(room)
    room.updatedAt = new Date().toISOString()
    this.save(room)
    return result
  }

  drop(sessionId: string): void {
    this.cache.delete(sessionId)
  }

  recentWarnings(): string[] {
    return this.warnings.slice(-20)
  }
}

/** Read the user's recent messages for quote verification. Best effort: the
 * session event shape is inspected at runtime; callers mark `unavailable` when
 * this cannot be read. */
export function recentUserText(agent: unknown, limit = 30): string | null {
  try {
    const session = (agent as { session?: { events?: unknown[] } } | undefined)?.session
    const events = session?.events
    if (!Array.isArray(events)) return null
    const texts: string[] = []
    for (const event of events.slice(-200)) {
      const e = event as { type?: string; data?: { message?: { content?: unknown } } }
      if (e.type !== 'user/message') continue
      const content = e.data?.message?.content
      if (typeof content === 'string') texts.push(content)
      else if (Array.isArray(content)) {
        for (const block of content) {
          const b = block as { type?: string; text?: string }
          if (b.type === 'text' && typeof b.text === 'string') texts.push(b.text)
        }
      }
    }
    return texts.slice(-limit).join('\n')
  } catch {
    return null
  }
}

/** Best-effort session id from a tool execution. Returns null rather than a
 * guessed id when the shape is unfamiliar. */
export function sessionIdOf(exec: unknown): string | null {
  try {
    const e = exec as {
      sessionId?: string
      agent?: { session?: { header?: { id?: string }; id?: string } }
    }
    if (typeof e.sessionId === 'string' && e.sessionId !== '') return e.sessionId
    const agent = e.agent
    const id = agent?.session?.header?.id
    if (typeof id === 'string' && id !== '') return id
    const alt = agent?.session?.id
    if (typeof alt === 'string' && alt !== '') return alt
    return null
  } catch {
    return null
  }
}

/** Best-effort workspace root from the tool execution. */
export function workspaceRootOf(exec: unknown, fallback?: string): string {
  try {
    const agent = (exec as { agent?: { session?: { header?: { cwd?: string } }; cwd?: string } } | undefined)?.agent
    const fromHeader = agent?.session?.header?.cwd
    if (typeof fromHeader === 'string' && fromHeader !== '') return fromHeader
    const fromAgent = agent?.cwd
    if (typeof fromAgent === 'string' && fromAgent !== '') return fromAgent
  } catch {
    /* fall through */
  }
  if (typeof fallback === 'string' && fallback !== '') return fallback
  return process.cwd()
}

export function ensureDataDir(dir: string): void {
  mkdirSync(dir, { recursive: true })
}

export function sidecarDirOf(config: { dataDir?: string }): string {
  return defaultDataDir(config)
}

export { dirname }
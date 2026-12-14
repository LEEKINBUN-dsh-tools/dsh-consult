import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { RoomStore, sessionKey } from '../../src/host/store.ts'
import { newBrief } from '../../src/host/brief.ts'

let dir = ''

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'dsh-consult-store-'))
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

describe('RoomStore', () => {
  it('persists and reloads a room by session id', () => {
    const store = new RoomStore(dir)
    const room = store.getSync('session-a')
    newBrief(room, [{ id: 'R1', quote: 'a', quoteVerified: 'found' }], '2026-11-30T00:00:00.000Z')
    store.save(room)
    const second = new RoomStore(dir)
    const loaded = second.getSync('session-a')
    expect(loaded.briefs).toHaveLength(1)
    expect(loaded.briefs[0].items[0].quote).toBe('a')
  })

  it('falls back to a fresh room on corrupt files', () => {
    const file = join(dir, `${sessionKey('session-b')}.json`)
    writeFileSync(file, '{ broken', 'utf8')
    const store = new RoomStore(dir)
    const room = store.getSync('session-b')
    expect(room.briefs).toHaveLength(0)
    expect(room.sessionId).toBe('session-b')
  })

  it('mutates and saves atomically', () => {
    const store = new RoomStore(dir)
    const value = store.mutate('session-c', room => {
      room.counters.planReview += 1
      return room.counters.planReview
    })
    expect(value).toBe(1)
    expect(store.getSync('session-c').counters.planReview).toBe(1)
  })

  it('marks a stale running consult as interrupted on reload', () => {
    const store = new RoomStore(dir)
    const room = store.getSync('session-d')
    room.consults.push({
      id: 'c1',
      kind: 'chat',
      status: 'running',
      createdAt: '2026-11-30T00:00:00.000Z',
      updatedAt: '2026-11-30T00:00:00.000Z',
      initiatedBy: 'user',
      findings: [],
      toolCallsUsed: 0,
      questionsUsed: 0,
      fileBytes: 0,
      messages: [],
    })
    store.save(room)
    const second = new RoomStore(dir)
    const loaded = second.getSync('session-d')
    expect(loaded.consults[0].status).toBe('interrupted')
    expect(loaded.consults[0].error).toContain('中断')
  })
})
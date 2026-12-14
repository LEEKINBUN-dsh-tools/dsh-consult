import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { RoomStore } from '../../src/host/store.ts'
import { registerGuard } from '../../src/host/guard.ts'
import { DEFAULT_CONFIG } from '../../src/host/config.ts'
import { newBrief, approveBrief } from '../../src/host/brief.ts'
import { digestPlan } from '../../src/host/review.ts'
import type { Consult } from '../../src/host/types.ts'

const NOW = '2026-11-30T00:00:00.000Z'
const PLAN = '# 计划\n\n## 回填\n不停写。'

let dir = ''
let store: RoomStore

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'dsh-consult-guard-'))
  store = new RoomStore(dir)
})

afterEach(() => {
  rmSync(dir, { recursive: true, force: true })
})

function capture(enforcePlanReview = true): { guard: (exec: unknown) => string | undefined } {
  let callback: ((exec: unknown) => string | undefined) | undefined
  const tools = { guard: (fn: (exec: unknown) => string | undefined) => { callback = fn; return () => undefined } }
  registerGuard(tools, store, { ...DEFAULT_CONFIG, enforcePlanReview })
  return { guard: (exec) => callback!(exec) }
}

function exec(plan = PLAN): unknown {
  return {
    name: 'exit_plan_mode',
    arguments: { plan },
    agent: { session: { header: { id: 's1' } } },
  }
}

describe('exit_plan_mode guard', () => {
  it('does not gate a session that never used the brief flow', () => {
    const { guard } = capture()
    expect(guard(exec())).toBeUndefined()
  })

  it('denies a pending brief and allows an approved one', () => {
    const room = store.getSync('s1')
    const brief = newBrief(room, [{ id: 'R1', quote: '不停写', quoteVerified: 'found' }], NOW)
    store.save(room)
    const { guard } = capture(false)
    expect(guard(exec())).toContain('尚未')
    store.mutate('s1', r => approveBrief(r, brief.id, NOW))
    expect(guard(exec())).toBeUndefined()
  })

  it('requires a matching completed review when enforcement is on', () => {
    const room = store.getSync('s1')
    const brief = newBrief(room, [{ id: 'R1', quote: '不停写', quoteVerified: 'found' }], NOW)
    approveBrief(room, brief.id, NOW)
    store.save(room)
    const { guard } = capture()
    expect(guard(exec())).toContain('会诊室复核')
    const consult: Consult = {
      id: 'c1',
      kind: 'plan_review',
      status: 'completed',
      createdAt: NOW,
      updatedAt: NOW,
      initiatedBy: 'model',
      briefVersion: brief.version,
      planDigest: digestPlan(PLAN),
      findings: [],
      toolCallsUsed: 0,
      questionsUsed: 0,
      fileBytes: 0,
      messages: [],
    }
    store.mutate('s1', r => { r.consults.push(consult) })
    expect(guard(exec())).toBeUndefined()
    store.mutate('s1', r => { r.consults[0].findings = [{ severity: 'blocker', issue: 'R2' }] })
    expect(guard(exec())).toContain('BLOCKER')
    expect(guard(exec(PLAN + '\nchanged'))).toContain('会诊室复核')
  })
})
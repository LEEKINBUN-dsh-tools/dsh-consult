import { describe, expect, it } from 'vitest'
import { freshRoom, type Consult } from '../../src/host/types.ts'
import { buildRoomSummary } from '../../src/host/room-summary.ts'

const NOW = '2026-11-30T00:00:00.000Z'

function consult(id: string, createdAt: string, kind: Consult['kind'], question: string, answer: string, status: Consult['status'] = 'completed'): Consult {
  return {
    id,
    kind,
    status,
    createdAt,
    updatedAt: createdAt,
    initiatedBy: 'model',
    findings: [],
    toolCallsUsed: 0,
    questionsUsed: 0,
    fileBytes: 0,
    activeMs: 0,
    messages: [],
    question,
    answer,
  }
}

describe('buildRoomSummary', () => {
  it('takes only the last N completed consults and caps the total', () => {
    const room = freshRoom('s1', NOW)
    room.consults.push(
      consult('c1', '2026-11-30T01:00:00.000Z', 'chat', 'q1', 'a1'),
      consult('c2', '2026-11-30T02:00:00.000Z', 'plan_review', 'q2', 'a2'),
      consult('c3', '2026-11-30T03:00:00.000Z', 'blocked', 'q3', 'a3'),
      consult('c4', '2026-11-30T04:00:00.000Z', 'chat', 'q4', 'a4', 'failed'),
    )
    const summary = buildRoomSummary(room, 2, 500)
    expect(summary).toContain('q2')
    expect(summary).toContain('q3')
    expect(summary).not.toContain('q1')
    expect(summary).not.toContain('q4')
    expect(summary.length).toBeLessThanOrEqual(500)
  })

  it('truncates long answers and skips empty ones', () => {
    const room = freshRoom('s1', NOW)
    room.consults.push(
      consult('c1', '2026-11-30T01:00:00.000Z', 'chat', 'long', 'x'.repeat(2000)),
      consult('c2', '2026-11-30T02:00:00.000Z', 'chat', 'empty', '   '),
    )
    const summary = buildRoomSummary(room, 3, 2000)
    expect(summary).toContain('long')
    expect(summary).toContain('…')
    expect(summary).not.toContain('empty')
    expect(summary.length).toBeLessThanOrEqual(2000)
  })
})
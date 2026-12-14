import { describe, expect, it } from 'vitest'
import {
  approvedBrief,
  approveBrief,
  newBrief,
  rejectBrief,
  validateBriefItems,
  verifyQuote,
} from '../../src/host/brief.ts'
import { freshRoom } from '../../src/host/types.ts'

const NOW = '2026-11-30T00:00:00.000Z'

describe('brief', () => {
  it('verifies quotes and rejects invalid items', () => {
    expect(verifyQuote('无损迁移', '计划：无损迁移，可回滚')).toBe('found')
    expect(verifyQuote('无损迁移', '别的内容')).toBe('not-found')
    expect(verifyQuote('无损迁移', null)).toBe('unavailable')
    expect(validateBriefItems([], 'x').ok).toBe(false)
    expect(validateBriefItems([{ id: '1bad', quote: 'x' }], 'x').ok).toBe(false)
    expect(validateBriefItems([{ id: 'R1', quote: '' }], 'x').ok).toBe(false)
    const ok = validateBriefItems([{ id: 'R1', quote: '无损迁移' }, { id: 'R2', quote: '可回滚' }], '需要无损迁移，可回滚')
    expect(ok.ok).toBe(true)
    if (ok.ok) {
      expect(ok.items).toHaveLength(2)
      expect(ok.items[0].quoteVerified).toBe('found')
    }
  })

  it('creates pending versions and supersedes older pending ones', () => {
    const room = freshRoom('s1', NOW)
    const items = [{ id: 'R1', quote: 'a', quoteVerified: 'found' as const }]
    const first = newBrief(room, items, NOW)
    expect(first.status).toBe('pending')
    const second = newBrief(room, items, NOW)
    expect(second.version).toBe(2)
    expect(room.briefs.find(b => b.id === first.id)?.status).toBe('superseded')
    expect(room.briefs.find(b => b.id === first.id)?.supersededBy).toBe(second.id)
  })

  it('approves only the current pending revision and exposes the active brief', () => {
    const room = freshRoom('s1', NOW)
    const brief = newBrief(room, [{ id: 'R1', quote: 'a', quoteVerified: 'found' }], NOW)
    const approved = approveBrief(room, brief.id, NOW)
    expect(approved.ok).toBe(true)
    expect(room.activeBriefId).toBe(brief.id)
    expect(approvedBrief(room)?.id).toBe(brief.id)
    const again = approveBrief(room, brief.id, NOW)
    expect(again.ok).toBe(false)
  })

  it('rejects with a reason and leaves no active brief', () => {
    const room = freshRoom('s1', NOW)
    const brief = newBrief(room, [{ id: 'R1', quote: 'a', quoteVerified: 'found' }], NOW)
    const rejected = rejectBrief(room, brief.id, '少了验收标准', NOW)
    expect(rejected.ok).toBe(true)
    expect(brief.status).toBe('rejected')
    expect(brief.rejectReason).toBe('少了验收标准')
    expect(approvedBrief(room)).toBeUndefined()
  })
})
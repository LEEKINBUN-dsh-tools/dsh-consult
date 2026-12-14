import { describe, expect, it } from 'vitest'
import { canConsume, consume, dedupeLookup, dedupeStore } from '../../src/host/quota.ts'
import { DEFAULT_CONFIG } from '../../src/host/config.ts'
import { freshRoom } from '../../src/host/types.ts'

const NOW = '2026-11-30T00:00:00.000Z'

describe('quota', () => {
  it('keeps plan_review and blocked budgets separate', () => {
    const room = freshRoom('s1', NOW)
    const config = { ...DEFAULT_CONFIG, planReviewLimit: 1, blockedLimit: 2 }
    expect(canConsume(room, config, 'plan_review').ok).toBe(true)
    consume(room, 'plan_review')
    expect(canConsume(room, config, 'plan_review').ok).toBe(false)
    expect(canConsume(room, config, 'blocked').ok).toBe(true)
    consume(room, 'blocked')
    consume(room, 'blocked')
    expect(canConsume(room, config, 'blocked').ok).toBe(false)
  })

  it('dedupes within the ttl and expires after it', () => {
    const map = new Map<string, { at: number; consultId: string }>()
    dedupeStore(map, 'k', 'c1', 1000)
    expect(dedupeLookup(map, 'k', 5000, 2000)).toBe('c1')
    expect(dedupeLookup(map, 'k', 500, 2000)).toBeUndefined()
  })
})
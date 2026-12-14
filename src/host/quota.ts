/** Separate, atomically-reserved consult budgets. A blocked consult can never
 * exhaust the plan-review reservation. */
import type { RoomState } from './types.ts'
import type { ConsultConfig } from './config.ts'

export type BudgetKind = 'plan_review' | 'blocked'

export function quotaLimit(config: ConsultConfig, kind: BudgetKind): number {
  return kind === 'plan_review' ? config.planReviewLimit : config.blockedLimit
}

export function quotaUsed(room: RoomState, kind: BudgetKind): number {
  return kind === 'plan_review' ? room.counters.planReview : room.counters.blocked
}

export function canConsume(room: RoomState, config: ConsultConfig, kind: BudgetKind): { ok: true } | { ok: false; error: string } {
  const used = quotaUsed(room, kind)
  const limit = quotaLimit(config, kind)
  if (used >= limit) return { ok: false, error: `${kind} 的会诊额度已用完（${used}/${limit}）` }
  return { ok: true }
}

export function consume(room: RoomState, kind: BudgetKind): void {
  if (kind === 'plan_review') room.counters.planReview += 1
  else room.counters.blocked += 1
}

export interface DedupeEntry {
  at: number
  consultId: string
}

export function dedupeLookup(
  map: Map<string, DedupeEntry>,
  key: string,
  ttlMs: number,
  now: number,
): string | undefined {
  const hit = map.get(key)
  if (!hit) return undefined
  if (now - hit.at > ttlMs) {
    map.delete(key)
    return undefined
  }
  return hit.consultId
}

export function dedupeStore(map: Map<string, DedupeEntry>, key: string, consultId: string, now: number): void {
  map.set(key, { at: now, consultId })
  if (map.size > 500) {
    const oldest = [...map.entries()].sort((a, b) => a[1].at - b[1].at).slice(0, map.size - 400)
    for (const [k] of oldest) map.delete(k)
  }
}
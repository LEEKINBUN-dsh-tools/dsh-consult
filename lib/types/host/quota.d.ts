/** Separate, atomically-reserved consult budgets. A blocked consult can never
 * exhaust the plan-review reservation. */
import type { RoomState } from './types.ts';
import type { ConsultConfig } from './config.ts';
export type BudgetKind = 'plan_review' | 'blocked';
export declare function quotaLimit(config: ConsultConfig, kind: BudgetKind): number;
export declare function quotaUsed(room: RoomState, kind: BudgetKind): number;
export declare function canConsume(room: RoomState, config: ConsultConfig, kind: BudgetKind): {
    ok: true;
} | {
    ok: false;
    error: string;
};
export declare function consume(room: RoomState, kind: BudgetKind): void;
export interface DedupeEntry {
    at: number;
    consultId: string;
}
export declare function dedupeLookup(map: Map<string, DedupeEntry>, key: string, ttlMs: number, now: number): string | undefined;
export declare function dedupeStore(map: Map<string, DedupeEntry>, key: string, consultId: string, now: number): void;

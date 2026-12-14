import type { Attempt, Brief, Consult, Finding, RoomState, TraceItem } from './types.ts';
export declare const HARD_WALLS: readonly ["permission", "credential", "irreversible"];
export type HardWall = (typeof HARD_WALLS)[number];
export declare function normalizePlan(plan: string): string;
export declare function digestPlan(plan: string): string;
export interface TraceValidation {
    ok: boolean;
    error?: string;
    trace?: TraceItem[];
}
export declare function validateTrace(brief: Brief, plan: string, raw: unknown): TraceValidation;
export interface AttemptValidation {
    ok: boolean;
    error?: string;
    attempts?: Attempt[];
    hardWall?: HardWall;
    userOverride?: boolean;
}
export declare function validateAttempts(raw: unknown, hardWall: unknown, userQuote: unknown, recentText: string | null, min: number): AttemptValidation;
export declare function parseFindings(answer: string): Finding[];
export declare function hasBlocker(findings: Finding[]): boolean;
export declare function latestReview(room: RoomState, briefVersion: number, planDigest: string): Consult | undefined;
export declare function quotaKey(kind: 'plan_review' | 'blocked', briefVersion: number | undefined, digest: string | undefined): string;

import type { Brief, BriefItem, QuoteVerification, RoomState } from './types.ts';
export interface BriefItemInput {
    id: string;
    quote: string;
    interpretation?: string;
}
export interface BriefValidationError {
    ok: false;
    error: string;
}
export type BriefValidation = {
    ok: true;
    items: BriefItem[];
} | BriefValidationError;
export declare function validateBriefItems(raw: unknown, recentText: string | null): BriefValidation;
export declare function verifyQuote(quote: string, recentText: string | null): QuoteVerification;
export declare function newBrief(room: RoomState, items: BriefItem[], now: string): Brief;
export declare function approveBrief(room: RoomState, briefId: string, now: string): {
    ok: true;
    brief: Brief;
} | BriefValidationError;
export declare function rejectBrief(room: RoomState, briefId: string, reason: string, now: string): {
    ok: true;
    brief: Brief;
} | BriefValidationError;
export declare function approvedBrief(room: RoomState): Brief | undefined;
export declare function briefPacket(brief: Brief): string;
export declare function tracePacket(trace: Array<{
    requirement_id: string;
    section: string;
    how: string;
    verification: string;
}>): string;

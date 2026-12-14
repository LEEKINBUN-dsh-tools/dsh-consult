import { dirname } from 'node:path';
import type { RoomState } from './types.ts';
export declare function resolveDshHome(config?: {
    dataDir?: string;
}): string;
export declare function defaultDataDir(config?: {
    dataDir?: string;
}): string;
export declare function sessionKey(sessionId: string): string;
export declare function trimRoom(room: RoomState): RoomState;
export declare class RoomStore {
    readonly dir: string;
    private readonly cache;
    private readonly warnings;
    constructor(dataDir: string);
    pathFor(sessionId: string): string;
    getSync(sessionId: string): RoomState;
    save(room: RoomState): void;
    /** Synchronous mutation so quota reservation and brief approval cannot race
     * an await. Callers do slow relay work only after this returns. */
    mutate<T>(sessionId: string, fn: (room: RoomState) => T): T;
    drop(sessionId: string): void;
    recentWarnings(): string[];
}
/** Read the user's recent messages for quote verification. Best effort: the
 * session event shape is inspected at runtime; callers mark `unavailable` when
 * this cannot be read. */
export declare function recentUserText(agent: unknown, limit?: number): string | null;
/** Best-effort session id from a tool execution. Returns null rather than a
 * guessed id when the shape is unfamiliar. */
export declare function sessionIdOf(exec: unknown): string | null;
/** Best-effort workspace root from the tool execution. */
export declare function workspaceRootOf(exec: unknown, fallback?: string): string;
export declare function ensureDataDir(dir: string): void;
export declare function sidecarDirOf(config: {
    dataDir?: string;
}): string;
export { dirname };

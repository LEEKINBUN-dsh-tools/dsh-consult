/** The bounded, read-only Sol loop. Sol may read files and ask the user or the
 * caller; it never gets a write/execute tool. Caps are counted across resumes. */
import type { ConsultConfig } from './config.ts';
import type { ChatMessage, ChatResult, RelayProgress, SolToolDefinition } from './relay.ts';
import type { Consult, Finding } from './types.ts';
export interface SolDeps {
    chat: (messages: ChatMessage[], tools: SolToolDefinition[], timeoutMs: number, signal?: AbortSignal, onProgress?: (progress: RelayProgress) => void, effort?: ConsultConfig['reasoningEffort']) => Promise<ChatResult>;
    now: () => string;
    readFile: (requested: string, maxBytes: number) => {
        path: string;
        bytes: number;
        text: string;
    };
    /** Called (throttled) when relay progress changes, so the host can persist it. */
    onProgress?: (consult: Consult) => void;
    /** Monotonic clock for the cumulative active budget; defaults to Date.now. */
    clock?: () => number;
    /** Wall clock for the separate user-wait expiry; defaults to Date.now. */
    wallClock?: () => number;
}
export declare function startConsult(consult: Consult, config: ConsultConfig, deps: SolDeps, packet: string, signal?: AbortSignal): Promise<void>;
export declare function startUserChat(consult: Consult, config: ConsultConfig, deps: SolDeps, text: string, signal?: AbortSignal): Promise<void>;
export declare function resumeConsult(consult: Consult, config: ConsultConfig, deps: SolDeps, answer: string, signal?: AbortSignal): Promise<void>;
export declare function makeFindings(answer: string): Finding[];

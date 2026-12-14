import { Agent } from 'undici';
import type { ConsultConfig } from './config.ts';
export interface ToolCall {
    id: string;
    type: 'function';
    function: {
        name: string;
        arguments: string;
    };
}
export interface ChatMessage {
    role: 'system' | 'user' | 'assistant' | 'tool';
    content: string;
    tool_calls?: ToolCall[];
    tool_call_id?: string;
}
export interface SolToolDefinition {
    type: 'function';
    function: {
        name: string;
        description: string;
        parameters: Record<string, unknown>;
    };
}
export interface ChatResult {
    content: string;
    toolCalls: ToolCall[];
    usage?: {
        prompt: number;
        completion: number;
        total: number;
    };
    finish?: string;
}
/** Live shape of one relay request, pushed while the SSE body streams. */
export interface RelayProgress {
    phase: 'connecting' | 'headers' | 'streaming';
    /** Raw bytes received from the relay (SSE frames included). */
    bytes: number;
    /** Answer characters parsed so far. */
    chars: number;
    /** Reasoning characters the relay chose to forward (delta.reasoning_content). */
    reasoningChars: number;
    elapsedMs: number;
}
export type RelayProgressHandler = (progress: RelayProgress) => void;
export declare class RelayError extends Error {
    readonly code: string;
    readonly status?: number | undefined;
    /** Partial answer text, when the stream broke after some tokens arrived. */
    readonly partial?: string;
    readonly bytes?: number;
    constructor(code: string, message: string, status?: number | undefined, extra?: {
        partial?: string;
        bytes?: number;
    });
}
/** Node's global fetch is undici with a 300s headersTimeout. A non-streaming
 * relay sends headers only after the model finishes, so long consults were
 * failing as UND_ERR_HEADERS_TIMEOUT before our own AbortSignal. This Agent
 * raises the undici-level headers/body timeouts to match the consult budget.
 * With streaming the body timeout is an idle gap between frames, not a total. */
export declare const relayAgent: Agent;
export declare function resolveApiKey(config: ConsultConfig): string;
export declare function relayChat(config: ConsultConfig, messages: ChatMessage[], tools: SolToolDefinition[], timeoutMs: number, signal?: AbortSignal, onProgress?: RelayProgressHandler): Promise<ChatResult>;

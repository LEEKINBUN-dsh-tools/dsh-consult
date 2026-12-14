/** Configuration defaults and validation. The host plugin deliberately exports
 * no Config schema: it accepts the row's plain object and merges defaults, so
 * the bundle does not depend on the Loader's schema machinery. */
export interface ConsultConfig {
    relayBaseUrl: string;
    relayModel: string;
    apiKeyEnv: string;
    apiKeyFile: string;
    /** Stream SSE frames so progress is visible and partial answers survive a cut. */
    stream: boolean;
    /** Optional reasoning_effort hint; empty keeps the relay default. */
    reasoningEffort?: 'minimal' | 'low' | 'medium' | 'high';
    requestTimeoutMs: number;
    /** Abort only when the relay goes silent this long after the last byte. */
    idleTimeoutMs: number;
    consultTimeoutMs: number;
    maxAnswerTokens: number;
    planReviewLimit: number;
    blockedLimit: number;
    attemptsMin: number;
    enforceBriefApproval: boolean;
    enforcePlanReview: boolean;
    maxFileBytes: number;
    maxTotalFileBytes: number;
    maxToolCalls: number;
    maxQuestions: number;
    askUserTimeoutMs: number;
    userChatLimit: number;
    roomSummaryLimit: number;
    roomSummaryChars: number;
    dataDir?: string;
    workspaceRoot?: string;
}
export declare const DEFAULT_CONFIG: ConsultConfig;
export declare function resolveConfig(raw: unknown): ConsultConfig;

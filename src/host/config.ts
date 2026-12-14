/** Configuration defaults and validation. The host plugin deliberately exports
 * no Config schema: it accepts the row's plain object and merges defaults, so
 * the bundle does not depend on the Loader's schema machinery. */

export interface ConsultConfig {
  relayBaseUrl: string
  relayModel: string
  apiKeyEnv: string
  apiKeyFile: string
  /** Stream SSE frames so progress is visible and partial answers survive a cut. */
  stream: boolean
  /** Optional reasoning_effort hint; empty keeps the relay default. */
  reasoningEffort?: 'minimal' | 'low' | 'medium' | 'high'
  requestTimeoutMs: number
  /** Abort only when the relay goes silent this long after the last byte. */
  idleTimeoutMs: number
  consultTimeoutMs: number
  maxAnswerTokens: number
  planReviewLimit: number
  blockedLimit: number
  attemptsMin: number
  enforceBriefApproval: boolean
  enforcePlanReview: boolean
  maxFileBytes: number
  maxTotalFileBytes: number
  maxToolCalls: number
  maxQuestions: number
  askUserTimeoutMs: number
  userChatLimit: number
  roomSummaryLimit: number
  roomSummaryChars: number
  dataDir?: string
  workspaceRoot?: string
}

export const DEFAULT_CONFIG: ConsultConfig = {
  relayBaseUrl: 'https://api.zgonline.top/v1',
  relayModel: 'gpt-6.2-sol',
  apiKeyEnv: 'SOL_API_KEY',
  apiKeyFile: 'D:\\Chrome Download\\apikey.txt',
  stream: true,
  reasoningEffort: undefined,
  requestTimeoutMs: 3_600_000,
  idleTimeoutMs: 1_800_000,
  consultTimeoutMs: 3_600_000,
  maxAnswerTokens: 1400,
  planReviewLimit: 2,
  blockedLimit: 3,
  attemptsMin: 2,
  enforceBriefApproval: true,
  enforcePlanReview: false,
  maxFileBytes: 262_144,
  maxTotalFileBytes: 1_048_576,
  maxToolCalls: 8,
  maxQuestions: 3,
  askUserTimeoutMs: 1_800_000,
  userChatLimit: 20,
  roomSummaryLimit: 3,
  roomSummaryChars: 2000,
}

function positiveInt(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback
}

function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

function str(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : fallback
}

function effort(value: unknown): ConsultConfig['reasoningEffort'] {
  return value === 'minimal' || value === 'low' || value === 'medium' || value === 'high' ? value : undefined
}

export function resolveConfig(raw: unknown): ConsultConfig {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return {
    relayBaseUrl: str(r.relayBaseUrl, DEFAULT_CONFIG.relayBaseUrl).replace(/\/+$/, ''),
    relayModel: str(r.relayModel, DEFAULT_CONFIG.relayModel),
    apiKeyEnv: str(r.apiKeyEnv, DEFAULT_CONFIG.apiKeyEnv),
    apiKeyFile: str(r.apiKeyFile, DEFAULT_CONFIG.apiKeyFile),
    stream: bool(r.stream, DEFAULT_CONFIG.stream),
    reasoningEffort: effort(r.reasoningEffort),
    requestTimeoutMs: positiveInt(r.requestTimeoutMs, DEFAULT_CONFIG.requestTimeoutMs),
    idleTimeoutMs: positiveInt(r.idleTimeoutMs, DEFAULT_CONFIG.idleTimeoutMs),
    consultTimeoutMs: positiveInt(r.consultTimeoutMs, DEFAULT_CONFIG.consultTimeoutMs),
    maxAnswerTokens: positiveInt(r.maxAnswerTokens, DEFAULT_CONFIG.maxAnswerTokens),
    planReviewLimit: positiveInt(r.planReviewLimit, DEFAULT_CONFIG.planReviewLimit),
    blockedLimit: positiveInt(r.blockedLimit, DEFAULT_CONFIG.blockedLimit),
    attemptsMin: positiveInt(r.attemptsMin, DEFAULT_CONFIG.attemptsMin),
    enforceBriefApproval: bool(r.enforceBriefApproval, DEFAULT_CONFIG.enforceBriefApproval),
    enforcePlanReview: bool(r.enforcePlanReview, DEFAULT_CONFIG.enforcePlanReview),
    maxFileBytes: positiveInt(r.maxFileBytes, DEFAULT_CONFIG.maxFileBytes),
    maxTotalFileBytes: positiveInt(r.maxTotalFileBytes, DEFAULT_CONFIG.maxTotalFileBytes),
    maxToolCalls: positiveInt(r.maxToolCalls, DEFAULT_CONFIG.maxToolCalls),
    maxQuestions: positiveInt(r.maxQuestions, DEFAULT_CONFIG.maxQuestions),
    askUserTimeoutMs: positiveInt(r.askUserTimeoutMs, DEFAULT_CONFIG.askUserTimeoutMs),
    userChatLimit: positiveInt(r.userChatLimit, DEFAULT_CONFIG.userChatLimit),
    roomSummaryLimit: positiveInt(r.roomSummaryLimit, DEFAULT_CONFIG.roomSummaryLimit),
    roomSummaryChars: positiveInt(r.roomSummaryChars, DEFAULT_CONFIG.roomSummaryChars),
    dataDir: typeof r.dataDir === 'string' && r.dataDir.trim() !== '' ? r.dataDir.trim() : undefined,
    workspaceRoot: typeof r.workspaceRoot === 'string' && r.workspaceRoot.trim() !== '' ? r.workspaceRoot.trim() : undefined,
  }
}
/** dsh-consult host-side data model. Kept dependency-free so unit tests can
 * exercise the gates without loading the DSH runtime. */

export type BriefStatus = 'pending' | 'approved' | 'rejected' | 'superseded'
export type QuoteVerification = 'found' | 'not-found' | 'unavailable'

export interface BriefItem {
  id: string
  /** The user's verbatim words. Never rewritten by the host or the model. */
  quote: string
  /** Optional restatement for the trace; the quote stays authoritative. */
  interpretation?: string
  quoteVerified: QuoteVerification
}

export interface Brief {
  id: string
  version: number
  items: BriefItem[]
  status: BriefStatus
  createdAt: string
  decidedAt?: string
  rejectReason?: string
  supersededBy?: string
}

export interface TraceItem {
  requirement_id: string
  section: string
  how: string
  verification: string
}

export interface Attempt {
  hypothesis: string
  action: string
  result: string
  evidence: string
}

export type ConsultKind = 'plan_review' | 'blocked' | 'chat'
export type ConsultStatus =
  | 'running'
  | 'awaiting_user'
  | 'awaiting_caller'
  | 'completed'
  | 'failed'
  | 'timeout'
  | 'interrupted'

export interface Finding {
  severity: 'blocker' | 'warn' | 'info'
  issue: string
}

export interface PendingQuestion {
  id: string
  text: string
  options?: string[]
  askedAt: string
  toolCallId: string
}

export interface SolToolCall {
  id: string
  name: string
  arguments: string
}

export interface ThreadMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
  at: string
  toolName?: string
  toolCallId?: string
  toolCalls?: SolToolCall[]
}

export interface Usage {
  prompt: number
  completion: number
  total: number
}

/** Live relay progress for a running consult; cleared once it settles. */
export interface ConsultProgress {
  phase: 'connecting' | 'headers' | 'streaming'
  bytes: number
  chars: number
  /** Reasoning characters the relay forwarded; usually zero until the answer starts. */
  reasoningChars: number
  elapsedMs: number
  at: string
}

export interface Consult {
  id: string
  kind: ConsultKind
  status: ConsultStatus
  createdAt: string
  updatedAt: string
  initiatedBy: 'model' | 'user'
  briefVersion?: number
  planDigest?: string
  question?: string
  answer?: string
  findings: Finding[]
  error?: string
  usage?: Usage
  attempts?: Attempt[]
  symptom?: string
  pendingQuestion?: PendingQuestion
  /** Caps are counted across resumes, not per model round. */
  toolCallsUsed: number
  questionsUsed: number
  fileBytes: number
  /** Active model/tool time consumed across all segments; user wait is excluded. */
  activeMs: number
  /** ISO start of the currently running segment, if any; cleared between segments. */
  activeSince?: string
  /** Per-consult reasoning effort override; empty uses the global config. */
  reasoningEffort?: 'minimal' | 'low' | 'medium' | 'high'
  /** Live relay progress while the current segment is running. */
  progress?: ConsultProgress
  /** The Sol conversation. The tab reads it through the thread route. */
  messages: ThreadMessage[]
}

export interface RoomCounters {
  planReview: number
  blocked: number
  userChat: number
}

export interface RoomState {
  version: 1
  sessionId: string
  briefs: Brief[]
  activeBriefId?: string
  consults: Consult[]
  counters: RoomCounters
  updatedAt: string
}

export interface PublicConsult {
  id: string
  kind: ConsultKind
  status: ConsultStatus
  createdAt: string
  updatedAt: string
  briefVersion?: number
  planDigest?: string
  question?: string
  answer?: string
  findings: Finding[]
  error?: string
  pendingQuestion?: PendingQuestion
  activeMs: number
  activeSince?: string
  reasoningEffort?: 'minimal' | 'low' | 'medium' | 'high'
  usage?: Usage
  progress?: ConsultProgress
}

export interface PublicState {
  ok: true
  briefs: Brief[]
  activeBriefId?: string
  consults: PublicConsult[]
  counters: RoomCounters
  relay: { baseUrl: string; model: string }
}

export function freshRoom(sessionId: string, now: string): RoomState {
  return {
    version: 1,
    sessionId,
    briefs: [],
    consults: [],
    counters: { planReview: 0, blocked: 0, userChat: 0 },
    updatedAt: now,
  }
}

export function publicConsult(c: Consult): PublicConsult {
  return {
    id: c.id,
    kind: c.kind,
    status: c.status,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    briefVersion: c.briefVersion,
    planDigest: c.planDigest,
    question: c.question,
    answer: c.answer,
    findings: c.findings,
    error: c.error,
    pendingQuestion: c.pendingQuestion,
    activeMs: c.activeMs ?? 0,
    activeSince: c.activeSince,
    reasoningEffort: c.reasoningEffort,
    usage: c.usage,
    progress: c.progress,
  }
}




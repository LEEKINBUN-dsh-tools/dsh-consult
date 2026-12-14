/** Structural gates for plan review: digest binding, trace completeness and
 * the blocked-consult "scar tissue" rule. These are checks, not semantic proof;
 * the user still reviews the side-by-side brief and plan. */
import { createHash } from 'node:crypto'
import type { Attempt, Brief, Consult, Finding, RoomState, TraceItem } from './types.ts'

export const HARD_WALLS = ['permission', 'credential', 'irreversible'] as const
export type HardWall = (typeof HARD_WALLS)[number]

export function normalizePlan(plan: string): string {
  return plan.replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '').trim()
}

export function digestPlan(plan: string): string {
  return createHash('sha256').update(normalizePlan(plan), 'utf8').digest('hex')
}

export interface TraceValidation {
  ok: boolean
  error?: string
  trace?: TraceItem[]
}

export function validateTrace(brief: Brief, plan: string, raw: unknown): TraceValidation {
  if (!Array.isArray(raw)) return { ok: false, error: 'trace 必须是数组' }
  const normalized = normalizePlan(plan).toLowerCase()
  const byId = new Map(brief.items.map(item => [item.id, item]))
  const seen = new Set<string>()
  const trace: TraceItem[] = []
  for (const entry of raw) {
    const e = (entry ?? {}) as Record<string, unknown>
    const requirement_id = typeof e.requirement_id === 'string' ? e.requirement_id.trim() : ''
    const section = typeof e.section === 'string' ? e.section.trim() : ''
    const how = typeof e.how === 'string' ? e.how.trim() : ''
    const verification = typeof e.verification === 'string' ? e.verification.trim() : ''
    if (!byId.has(requirement_id)) return { ok: false, error: `对照表引用了不存在的任务书条目：${requirement_id || '(空)'}` }
    if (seen.has(requirement_id)) return { ok: false, error: `对照表条目重复：${requirement_id}` }
    if (section === '' || how === '' || verification === '') {
      return { ok: false, error: `${requirement_id} 的 section/how/verification 不能为空` }
    }
    if (!normalized.includes(section.toLowerCase())) {
      return { ok: false, error: `${requirement_id} 的 section「${section}」在计划正文中找不到` }
    }
    seen.add(requirement_id)
    trace.push({ requirement_id, section, how, verification })
  }
  const missing = brief.items.filter(item => !seen.has(item.id)).map(item => item.id)
  if (missing.length > 0) return { ok: false, error: `对照表缺少任务书条目：${missing.join(', ')}` }
  return { ok: true, trace }
}

export interface AttemptValidation {
  ok: boolean
  error?: string
  attempts?: Attempt[]
  hardWall?: HardWall
  userOverride?: boolean
}

export function validateAttempts(
  raw: unknown,
  hardWall: unknown,
  userQuote: unknown,
  recentText: string | null,
  min: number,
): AttemptValidation {
  const quote = typeof userQuote === 'string' ? userQuote.trim() : ''
  if (quote !== '' && recentText !== null && recentText.includes(quote)) {
    return { ok: true, userOverride: true, hardWall: validHardWall(hardWall) }
  }
  const wall = validHardWall(hardWall)
  if (wall) return { ok: true, hardWall: wall }
  if (!Array.isArray(raw)) return { ok: false, error: 'attempts 必须是数组' }
  if (raw.length < min) return { ok: false, error: `blocked 需要至少 ${min} 次不同假设的尝试` }
  const attempts: Attempt[] = []
  const hypotheses = new Set<string>()
  for (const entry of raw) {
    const e = (entry ?? {}) as Record<string, unknown>
    const hypothesis = typeof e.hypothesis === 'string' ? e.hypothesis.trim() : ''
    const action = typeof e.action === 'string' ? e.action.trim() : ''
    const result = typeof e.result === 'string' ? e.result.trim() : ''
    const evidence = typeof e.evidence === 'string' ? e.evidence.trim() : ''
    if (hypothesis === '' || action === '' || result === '' || evidence === '') {
      return { ok: false, error: '每条 attempt 都要有 hypothesis/action/result/evidence' }
    }
    const key = hypothesis.toLowerCase()
    if (hypotheses.has(key)) return { ok: false, error: `attempts 的假设重复：${hypothesis}` }
    hypotheses.add(key)
    attempts.push({ hypothesis, action, result, evidence })
  }
  return { ok: true, attempts }
}

function validHardWall(value: unknown): HardWall | undefined {
  return typeof value === 'string' && (HARD_WALLS as readonly string[]).includes(value) ? (value as HardWall) : undefined
}

export function parseFindings(answer: string): Finding[] {
  const findings: Finding[] = []
  for (const line of answer.split(/\r?\n/)) {
    const trim = line.trim()
    const blocker = /^\[BLOCKER\]\s*(.+)$/i.exec(trim)
    if (blocker) {
      findings.push({ severity: 'blocker', issue: blocker[1].trim() })
      continue
    }
    const warn = /^\[WARN\]\s*(.+)$/i.exec(trim)
    if (warn) findings.push({ severity: 'warn', issue: warn[1].trim() })
  }
  return findings
}

export function hasBlocker(findings: Finding[]): boolean {
  return findings.some(f => f.severity === 'blocker')
}

export function latestReview(room: RoomState, briefVersion: number, planDigest: string): Consult | undefined {
  return room.consults
    .filter(c => c.kind === 'plan_review' && c.status === 'completed' && c.briefVersion === briefVersion && c.planDigest === planDigest)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
}

export function quotaKey(kind: 'plan_review' | 'blocked', briefVersion: number | undefined, digest: string | undefined): string {
  return `${kind}:${briefVersion ?? ''}:${digest ?? ''}`
}
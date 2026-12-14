/** Task brief: the user's verbatim core requirements. The model can propose a
 * version; only the user's UI approval makes it authoritative. */
import { randomUUID } from 'node:crypto'
import type { Brief, BriefItem, QuoteVerification, RoomState } from './types.ts'

export interface BriefItemInput {
  id: string
  quote: string
  interpretation?: string
}

export interface BriefValidationError {
  ok: false
  error: string
}

export type BriefValidation = { ok: true; items: BriefItem[] } | BriefValidationError

const ID_RE = /^[A-Za-z][A-Za-z0-9_-]{0,31}$/

export function validateBriefItems(raw: unknown, recentText: string | null): BriefValidation {
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, error: 'items 必须是非空数组' }
  if (raw.length > 30) return { ok: false, error: 'items 最多 30 条' }
  const items: BriefItem[] = []
  const seen = new Set<string>()
  for (const entry of raw) {
    const e = (entry ?? {}) as Record<string, unknown>
    const id = typeof e.id === 'string' ? e.id.trim() : ''
    const quote = typeof e.quote === 'string' ? e.quote.trim() : ''
    if (!ID_RE.test(id)) return { ok: false, error: `条目 id 不合法：${id || '(空)'}` }
    if (seen.has(id)) return { ok: false, error: `条目 id 重复：${id}` }
    if (quote === '') return { ok: false, error: `${id} 的 quote 为空` }
    if (quote.length > 4000) return { ok: false, error: `${id} 的 quote 超过 4000 字` }
    const interpretation = typeof e.interpretation === 'string' && e.interpretation.trim() !== ''
      ? e.interpretation.trim()
      : undefined
    seen.add(id)
    items.push({ id, quote, interpretation, quoteVerified: verifyQuote(quote, recentText) })
  }
  return { ok: true, items }
}

export function verifyQuote(quote: string, recentText: string | null): QuoteVerification {
  if (recentText === null) return 'unavailable'
  return recentText.includes(quote) ? 'found' : 'not-found'
}

export function newBrief(room: RoomState, items: BriefItem[], now: string): Brief {
  const version = room.briefs.reduce((max, b) => Math.max(max, b.version), 0) + 1
  const brief: Brief = {
    id: `b${version}-${randomUUID().slice(0, 8)}`,
    version,
    items,
    status: 'pending',
    createdAt: now,
  }
  for (const old of room.briefs) {
    if (old.status === 'pending') {
      old.status = 'superseded'
      old.supersededBy = brief.id
    }
  }
  room.briefs.push(brief)
  room.activeBriefId = undefined
  return brief
}

export function approveBrief(room: RoomState, briefId: string, now: string): { ok: true; brief: Brief } | BriefValidationError {
  const brief = room.briefs.find(b => b.id === briefId)
  if (!brief) return { ok: false, error: '任务书版本不存在' }
  if (brief.status !== 'pending') return { ok: false, error: `任务书状态为 ${brief.status}，不能批准` }
  brief.status = 'approved'
  brief.decidedAt = now
  room.activeBriefId = brief.id
  for (const old of room.briefs) {
    if (old.id !== brief.id && old.status === 'approved') old.status = 'superseded'
  }
  return { ok: true, brief }
}

export function rejectBrief(room: RoomState, briefId: string, reason: string, now: string): { ok: true; brief: Brief } | BriefValidationError {
  const brief = room.briefs.find(b => b.id === briefId)
  if (!brief) return { ok: false, error: '任务书版本不存在' }
  if (brief.status !== 'pending') return { ok: false, error: `任务书状态为 ${brief.status}，不能驳回` }
  brief.status = 'rejected'
  brief.decidedAt = now
  brief.rejectReason = reason || undefined
  return { ok: true, brief }
}

export function approvedBrief(room: RoomState): Brief | undefined {
  if (room.activeBriefId) {
    const active = room.briefs.find(b => b.id === room.activeBriefId && b.status === 'approved')
    if (active) return active
  }
  return room.briefs.filter(b => b.status === 'approved').sort((a, b) => b.version - a.version)[0]
}

export function briefPacket(brief: Brief): string {
  const lines = [`任务书 v${brief.version}（用户已批准；以下为原文，不得改写）：`]
  for (const item of brief.items) {
    const note = item.interpretation ? `（模型复述：${item.interpretation}）` : ''
    lines.push(`- ${item.id}: 「${item.quote}」${note}`)
  }
  return lines.join('\n')
}

export function tracePacket(trace: Array<{ requirement_id: string; section: string; how: string; verification: string }>): string {
  const lines = ['对照表（每条 R 必须对应计划的真实段落）：']
  for (const t of trace) {
    lines.push(`- ${t.requirement_id} → ${t.section}｜怎么落实：${t.how}｜怎么验证：${t.verification}`)
  }
  return lines.join('\n')
}
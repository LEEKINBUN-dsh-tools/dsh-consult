/** A bounded summary of the session's recent completed consults, prepended to
 * chat packets so Sol has continuity without turning the room into a chat
 * thread. Different sessions never share a room, so this never crosses them. */
import type { RoomState } from './types.ts'

const KIND_LABEL: Record<string, string> = {
  plan_review: '计划复核',
  blocked: '卡住求助',
  chat: '用户询问',
}

export function buildRoomSummary(room: RoomState, limit: number, maxChars: number): string {
  const done = room.consults
    .filter(c => c.status === 'completed' && (c.answer ?? '').trim() !== '')
    .slice(-limit)
  const lines: string[] = []
  for (const consult of done) {
    const kind = KIND_LABEL[consult.kind] ?? consult.kind
    const question = (consult.question ?? consult.symptom ?? '').replace(/\s+/g, ' ').trim().slice(0, 180) || '(无问题)'
    const full = (consult.answer ?? '').replace(/\s+/g, ' ').trim()
    const answer = full.slice(0, 600)
    lines.push(`- [${kind}] ${consult.createdAt.slice(0, 16).replace('T', ' ')} 问：${question}`)
    lines.push(`  答（摘要）：${answer}${full.length > 600 ? '…' : ''}`)
    if (lines.join('\n').length >= maxChars) break
  }
  return lines.join('\n').slice(0, maxChars)
}
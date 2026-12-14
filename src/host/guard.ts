/** Hard gate on exit_plan_mode. The brief approval gate is on by default; the
 * plan-review gate is opt-in, so the default remains the user's chosen soft
 * review. The guard is synchronous and reads the in-memory room. */
import type { ConsultConfig } from './config.ts'
import type { RoomStore } from './store.ts'
import { sessionIdOf } from './store.ts'
import { approvedBrief } from './brief.ts'
import { digestPlan, hasBlocker, latestReview } from './review.ts'
import { GUARD_BRIEF_MESSAGE } from './prompt.ts'

interface ToolsLike {
  guard(guard: (exec: unknown) => string | undefined): () => void
}

interface ExecLike {
  name?: string
  arguments?: unknown
  args?: unknown
  input?: unknown
}

function argsOf(exec: unknown): Record<string, unknown> {
  const e = exec as ExecLike
  const raw = e.arguments ?? e.args ?? e.input
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : {}
    } catch {
      return {}
    }
  }
  return raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
}

export function registerGuard(tools: ToolsLike, store: RoomStore, config: ConsultConfig): () => void {
  return tools.guard((exec) => {
    const e = exec as ExecLike
    if (e.name !== 'exit_plan_mode') return undefined
    const sessionId = sessionIdOf(exec)
    if (!sessionId) return undefined
    const room = store.getSync(sessionId)
    // A session that never used the brief flow is not gated: the plugin is
    // installed profile-wide and must not break ordinary plan mode.
    if (room.briefs.length === 0) return undefined
    const brief = approvedBrief(room)
    if (!brief) {
      return config.enforceBriefApproval ? GUARD_BRIEF_MESSAGE : undefined
    }
    if (!config.enforcePlanReview) return undefined
    const args = argsOf(exec)
    const plan = typeof args.plan === 'string' ? args.plan : ''
    if (plan.trim() === '') return '计划正文为空，不能提交。'
    const digest = digestPlan(plan)
    const review = latestReview(room, brief.version, digest)
    if (!review) {
      return '这份计划还没有通过会诊室复核（或复核后计划已改动）。先调用 consult_sol({kind:\'plan_review\'})，按 [BLOCKER] 修改后再提交。'
    }
    if (hasBlocker(review.findings)) {
      return '会诊室对这份计划仍有 [BLOCKER]；先解决并重新会诊，再提交计划。'
    }
    return undefined
  })
}
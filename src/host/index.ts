/** dsh-consult host plugin: brief, plan-review and blocked consults against a
 * private OpenAI-compatible relay, plus the routes the 会诊 tab reads. No DSH
 * provider is registered; the session log only sees ordinary tool calls. */
import { randomUUID } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import { DEFAULT_CONFIG, resolveConfig, type ConsultConfig } from './config.ts'
import { RoomStore, defaultDataDir, recentUserText, sessionIdOf, workspaceRootOf } from './store.ts'
import { approvedBrief, briefPacket, newBrief, tracePacket, validateBriefItems } from './brief.ts'
import { digestPlan, quotaKey, validateAttempts, validateTrace, latestReview, hasBlocker } from './review.ts'
import { canConsume, consume, dedupeLookup, dedupeStore, type DedupeEntry } from './quota.ts'
import { redact } from './redact.ts'
import { readWorkspaceFile } from './read-file.ts'
import { registerGuard } from './guard.ts'
import { registerRoutes } from './routes.ts'
import { buildRoomSummary } from './room-summary.ts'
import { CONSULT_POLICY, CONSULT_SKILL } from './prompt.ts'
import { relayAgent, relayChat, resolveApiKey, type ChatMessage, type RelayProgress, type SolToolDefinition } from './relay.ts'
import { resumeConsult, startConsult, startUserChat, type SolDeps } from './sol.ts'
import type { Consult, ConsultKind, PublicConsult, RoomState } from './types.ts'
import { publicConsult } from './types.ts'

export const name = 'dsh-consult'
export const inject = ['tools', 'webServer', 'systemPrompt']

const textOut = {
  schema: { type: 'string' },
  render: (_args: unknown, value: unknown) => [{ type: 'text', text: String(value) }],
}

function nowIso(): string {
  return new Date().toISOString()
}

function makeConsult(kind: ConsultKind, at: string, extra: Partial<Consult> = {}): Consult {
  return {
    id: `c-${Date.now().toString(36)}-${randomUUID().slice(0, 6)}`,
    kind,
    status: 'running',
    createdAt: at,
    updatedAt: at,
    initiatedBy: 'model',
    findings: [],
    toolCallsUsed: 0,
    questionsUsed: 0,
    fileBytes: 0,
    activeMs: 0,
    messages: [],
    ...extra,
  }
}

function summary(consult: Consult): Record<string, unknown> {
  return {
    ok: consult.status !== 'failed' && consult.status !== 'timeout',
    consultId: consult.id,
    kind: consult.kind,
    status: consult.status,
    briefVersion: consult.briefVersion,
    planDigest: consult.planDigest,
    answer: consult.answer,
    findings: consult.findings,
    pendingQuestion: consult.pendingQuestion,
    error: consult.error,
    usage: consult.usage,
    activeMs: consult.activeMs ?? 0,
    reasoningEffort: consult.reasoningEffort,
    progress: consult.progress,
  }
}

function errorJson(message: string): string {
  return JSON.stringify({ ok: false, error: message })
}

function parseJsonObject(text: string): Record<string, unknown> {
  try {
    const value = JSON.parse(text)
    return value && typeof value === 'object' ? value as Record<string, unknown> : {}
  } catch {
    return {}
  }
}

function resultTextOf(result: unknown): string {
  const r = result as { content?: Array<{ type?: string; text?: string }> }
  return r.content?.find(block => block.type === 'text')?.text ?? ''
}

function solCallTitle(args: unknown): string {
  const a = (args ?? {}) as Record<string, unknown>
  const kind = a.kind === 'plan_review'
    ? '计划复核'
    : a.kind === 'blocked'
      ? '卡住求助'
      : a.kind === 'chat'
        ? '用户询问'
        : '会诊'
  return `Sol 会诊 · ${kind}`
}

export function apply(ctx: Context, rawConfig?: unknown): void {
  const config: ConsultConfig = resolveConfig(rawConfig ?? DEFAULT_CONFIG)
  const store = new RoomStore(defaultDataDir(config))
  const roots = new Map<string, string>()
  const dedupe = new Map<string, DedupeEntry>()
  const tools = ctx.get('tools', false) as { register?: (tool: unknown) => () => void; guard?: (g: (exec: unknown) => string | undefined) => () => void } | false
  const webServer = ctx.get('webServer', false) as { register?: (route: unknown) => () => void } | false
  const systemPrompt = ctx.get('systemPrompt', false) as { section?: (section: unknown) => unknown } | false
  const skills = ctx.get('skills', false) as { register?: (skill: unknown) => () => void } | false

  const rootFor = (sessionId: string, exec?: unknown): string => {
    const fromExec = exec ? workspaceRootOf(exec, config.workspaceRoot) : undefined
    const root = fromExec ?? roots.get(sessionId) ?? config.workspaceRoot ?? process.cwd()
    roots.set(sessionId, root)
    return root
  }

  const solDeps = (root: string, persist?: () => void): SolDeps => ({
    chat: (
      messages: ChatMessage[],
      solTools: SolToolDefinition[],
      timeoutMs: number,
      signal?: AbortSignal,
      onProgress?: (progress: RelayProgress) => void,
      effort?: ConsultConfig['reasoningEffort'],
    ) =>
      relayChat({ ...config, reasoningEffort: effort ?? config.reasoningEffort }, messages, solTools, timeoutMs, signal, onProgress),
    now: nowIso,
    readFile: (requested: string, maxBytes: number) => readWorkspaceFile(root, requested, maxBytes),
    onProgress: persist
      ? () => {
        try {
          persist()
        } catch {
          /* progress persistence must never break the consult */
        }
      }
      : undefined,
  })

  const saveRoom = (sessionId: string): void => {
    store.save(store.getSync(sessionId))
  }

  const planPacket = (brief: ReturnType<typeof approvedBrief>, plan: string, trace: ReturnType<typeof validateTrace>['trace'], question: string): string => {
    const lines: string[] = ['[会诊单]', '类型: plan_review', '']
    if (brief) lines.push(briefPacket(brief), '')
    lines.push('计划草稿:', plan.trim(), '')
    if (trace) lines.push(tracePacket(trace), '')
    if (question.trim() !== '') lines.push('具体问题:', question.trim(), '')
    lines.push('期望: 先逐条核对任务书（覆盖/弱化/冲突/缺失），再指出工程风险；阻断项用 [BLOCKER]，警告用 [WARN]。')
    return lines.join('\n')
  }

  const blockedPacket = (input: {
    symptom: string
    error: string
    attempts: Array<{ hypothesis: string; action: string; result: string; evidence: string }>
    hardWall?: string
    question: string
  }): string => {
    const lines: string[] = ['[会诊单]', '类型: blocked', '', `症状: ${input.symptom}`, '']
    lines.push('已试:')
    for (const attempt of input.attempts) {
      lines.push(`- 假设: ${attempt.hypothesis}`)
      lines.push(`  动作: ${attempt.action}`)
      lines.push(`  结果: ${attempt.result}`)
      lines.push(`  证据: ${attempt.evidence}`)
    }
    if (input.error.trim() !== '') lines.push('', `报错原文: ${input.error}`)
    if (input.hardWall) lines.push('', `硬墙: ${input.hardWall}`)
    if (input.question.trim() !== '') lines.push('', `具体问题: ${input.question}`)
    lines.push('', '期望: 给出新假设/下一步验证；不要重复已试过的方案。')
    return lines.join('\n')
  }

  const guardArgs = (exec: unknown): Record<string, unknown> => {
    const e = exec as { arguments?: unknown; args?: unknown; input?: unknown }
    const raw = e.arguments ?? e.args ?? e.input
    if (typeof raw === 'string') {
      try {
        const value = JSON.parse(raw)
        return value && typeof value === 'object' ? value as Record<string, unknown> : {}
      } catch {
        return {}
      }
    }
    return raw && typeof raw === 'object' ? raw as Record<string, unknown> : {}
  }

  if (tools && typeof tools.register === 'function') {
    const proposeBrief = {
      name: 'propose_brief',
      description: '把用户的核心要求原文（逐条，不改写）提交为任务书，等待用户在「会诊」页签批准。用户批准前不能发起 plan_review。只在用户给出明确需求/核心要求后调用。',
      parameters: {
        type: 'object',
        properties: {
          items: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string', description: '稳定编号，如 R1、R2。' },
                quote: { type: 'string', description: '用户原话，逐字引用；不要改写。' },
                interpretation: { type: 'string', description: '可选的模型复述，供对照表使用；quote 才是权威。' },
              },
              required: ['id', 'quote'],
              additionalProperties: false,
            },
          },
          note: { type: 'string', description: '可选说明。' },
        },
        required: ['items'],
        additionalProperties: false,
      },
      output: textOut,
      execute: async (args: unknown, exec: unknown): Promise<string> => {
        const sessionId = sessionIdOf(exec)
        if (!sessionId) return errorJson('无法识别当前会话')
        const a = (args ?? {}) as Record<string, unknown>
        const recent = recentUserText((exec as { agent?: unknown }).agent)
        const validated = validateBriefItems(a.items, recent)
        if (!validated.ok) return errorJson(validated.error)
        const at = nowIso()
        const brief = store.mutate(sessionId, room => newBrief(room, validated.items, at))
        rootFor(sessionId, exec)
        return JSON.stringify({
          ok: true,
          briefId: brief.id,
          version: brief.version,
          status: brief.status,
          items: brief.items,
          instruction: '请用户在「会诊」页签批准任务书；批准前不要调用 consult_sol 的 plan_review。',
        })
      },
    }

    const consultTool = {
      name: 'consult_sol',
      description: '向会诊室的只读外部模型发起一次咨询。kind=chat 用于用户明确说“询问 Sol / 问一下 GPT”的直接问题：必须给 question + 至少 40 字的 context（背景/事实/文件/数字/证据），不要只发一句问题；kind=plan_review 在计划交用户审批前使用，必须带已批准任务书、计划正文和 R→段落对照表；kind=blocked 在已有至少 2 次不同假设的失败证据后使用。对方只读、不能执行；意见是意见，采纳与否要写理由。',
      presentCall: (args: unknown) => {
        const a = (args ?? {}) as Record<string, unknown>
        return {
          card: 'generic',
          kind: 'other',
          title: solCallTitle(args),
          rawInput: typeof a.question === 'string' && a.question.trim() !== '' ? { question: a.question } : undefined,
        }
      },
      presentResult: (args: unknown, result: unknown) => {
        const parsed = parseJsonObject(resultTextOf(result))
        const answer = typeof parsed.answer === 'string' ? parsed.answer : ''
        const error = typeof parsed.error === 'string' ? parsed.error : ''
        const status = typeof parsed.status === 'string' ? parsed.status : ''
        const effort = typeof parsed.reasoningEffort === 'string' ? parsed.reasoningEffort : ''
        const findings = Array.isArray(parsed.findings)
          ? parsed.findings.map((finding) => {
            const f = (finding ?? {}) as Record<string, unknown>
            return `[${typeof f.severity === 'string' ? f.severity : 'info'}] ${typeof f.issue === 'string' ? f.issue : ''}`
          }).join('\n')
          : ''
        const text = [status !== '' ? `状态：${status}` : '', effort !== '' ? `思考强度：${effort}` : '', error !== '' ? `错误：${error}` : '', findings, answer].filter(Boolean).join('\n\n')
        return {
          card: 'generic',
          title: solCallTitle(args),
          content: [{ type: 'text', text: (text || resultTextOf(result)).slice(0, 2000) }],
        }
      },
      parameters: {
        type: 'object',
        properties: {
          kind: { type: 'string', enum: ['plan_review', 'blocked', 'chat'], description: '咨询类型；chat 是用户明确指定的直接询问。' },
          brief_version: { type: 'number', description: 'plan_review 必填：已批准任务书版本号。' },
          plan: { type: 'string', description: 'plan_review 必填：计划草稿全文（Markdown，以 # 开头）。' },
          trace: {
            type: 'array',
            description: 'plan_review 必填：每条任务书条目的对照。',
            items: {
              type: 'object',
              properties: {
                requirement_id: { type: 'string' },
                section: { type: 'string', description: '计划正文里出现的段落/短语；会做存在性校验。' },
                how: { type: 'string' },
                verification: { type: 'string' },
              },
              required: ['requirement_id', 'section', 'how', 'verification'],
              additionalProperties: false,
            },
          },
          question: { type: 'string', description: 'chat 必填：要 Sol 判断的具体问题/决策；不能只有一句“怎么办”。' },
          context: { type: 'string', description: 'chat 必填：当前任务、相关事实/文件路径/数字/证据、背景；至少 40 字，让 Sol 有足够信息判断。' },
          constraints: { type: 'string', description: 'chat 可选：用户的约束/红线/不能改的目标。' },
          tried: { type: 'string', description: 'chat 可选：已经试过或已经排除的方案、结果、报错。' },
          expected: { type: 'string', description: 'chat 可选：希望 Sol 回答的形状（判断/风险/替代/需要补的证据）。' },
          symptom: { type: 'string', description: 'blocked 必填：症状。' },
          attempts: {
            type: 'array',
            description: 'blocked 必填：至少 2 条不同假设的尝试。',
            items: {
              type: 'object',
              properties: {
                hypothesis: { type: 'string' },
                action: { type: 'string' },
                result: { type: 'string' },
                evidence: { type: 'string' },
              },
              required: ['hypothesis', 'action', 'result', 'evidence'],
              additionalProperties: false,
            },
          },
          error: { type: 'string', description: 'blocked 必填：原始报错。' },
          hard_wall: { type: 'string', enum: ['permission', 'credential', 'irreversible'], description: '可选：不可绕过的硬墙。' },
          user_quote: { type: 'string', description: '可选：用户明确要求“现在就问”的原话；会校验是否在最近消息中。' },
          background: { type: 'boolean', description: '可选（仅 chat）：true = 立即返回、会诊在后台继续，之后用 get_consult 取结果；适合要跑很久的问题。' },
          reasoning_effort: { type: 'string', enum: ['minimal', 'low', 'medium', 'high'], description: '可选（仅 chat）：本次会诊的思考强度；不填用默认。low/minimal 能明显缩短长时间思考。' },
          follow_up: {
            type: 'object',
            description: '可选：回答 Sol 的 ask_caller 问题。',
            properties: {
              consultId: { type: 'string' },
              answer: { type: 'string' },
            },
            required: ['consultId', 'answer'],
            additionalProperties: false,
          },
        },
        required: ['kind'],
        additionalProperties: false,
      },
      output: textOut,
      execute: async (args: unknown, exec: unknown): Promise<string> => {
        const sessionId = sessionIdOf(exec)
        if (!sessionId) return errorJson('无法识别当前会话')
        const a = (args ?? {}) as Record<string, unknown>
        const room = store.getSync(sessionId)
        const at = nowIso()
        const root = rootFor(sessionId, exec)
        const key = (() => {
          try { return resolveApiKey(config) } catch { return '' }
        })()

        if (a.follow_up && typeof a.follow_up === 'object') {
          const f = a.follow_up as Record<string, unknown>
          const consult = room.consults.find(c => c.id === f.consultId)
          if (!consult) return errorJson('会诊不存在')
          if (consult.status !== 'awaiting_caller') return errorJson(`会诊状态为 ${consult.status}，不接受施工员回答`)
          const answer = typeof f.answer === 'string' ? f.answer.trim() : ''
          if (answer === '') return errorJson('answer 为空')
          await resumeConsult(consult, config, solDeps(root, () => store.save(room)), answer, (exec as { signal?: AbortSignal }).signal)
          store.save(room)
          return JSON.stringify(summary(consult))
        }

        const kind = a.kind === 'blocked' ? 'blocked' : a.kind === 'plan_review' ? 'plan_review' : a.kind === 'chat' ? 'chat' : null
        if (!kind) return errorJson('kind 必须是 plan_review、blocked 或 chat')
        const question = typeof a.question === 'string' ? a.question : ''
        if (a.background === true && kind !== 'chat') {
          return errorJson('background 目前只支持 chat；plan_review 和 blocked 必须等结果。')
        }

        if (kind === 'chat') {
          const chatQuestion = question.trim()
          const chatContext = typeof a.context === 'string' ? a.context.trim() : ''
          const chatConstraints = typeof a.constraints === 'string' ? a.constraints.trim() : ''
          const chatTried = typeof a.tried === 'string' ? a.tried.trim() : ''
          const chatExpected = typeof a.expected === 'string' ? a.expected.trim() : ''
          if (chatQuestion === '') return errorJson('question 为空（直接询问必填）')
          if (chatContext.length < 40) {
            return errorJson('chat 的 context 太短：请把当前任务、相关事实/文件/数字/证据、约束写进 context（至少 40 字），不要只发一句问题。')
          }
          if (room.counters.userChat >= config.userChatLimit) {
            return errorJson(`用户询问额度已用完（${config.userChatLimit} 次）`)
          }
          const packet = redact([
            '[会诊单]',
            '类型: chat（用户指定询问）',
            '',
            `目标/背景:\n${chatContext}`,
            chatConstraints !== '' ? `\n约束:\n${chatConstraints}` : '',
            chatTried !== '' ? `\n已试/已知:\n${chatTried}` : '',
            (() => {
              const roomSummary = buildRoomSummary(room, config.roomSummaryLimit, config.roomSummaryChars)
              return roomSummary !== '' ? `\n本会话最近会诊（摘要，供连续性参考；不是新任务书）:\n${roomSummary}` : ''
            })(),
            `\n具体问题:\n${chatQuestion}`,
            `\n期望:\n${chatExpected !== '' ? chatExpected : '给出判断 + 理由 + 风险/替代；信息不足时说明缺什么证据。'}`,
          ].filter(Boolean).join('\n'), key ? [key] : []).text
          const effort = a.reasoning_effort === 'minimal' || a.reasoning_effort === 'low' || a.reasoning_effort === 'medium' || a.reasoning_effort === 'high'
            ? a.reasoning_effort
            : undefined
          if (a.reasoning_effort !== undefined && effort === undefined) {
            return errorJson('reasoning_effort 必须是 minimal、low、medium 或 high')
          }
          const background = a.background === true
          const consult = store.mutate(sessionId, r => {
            r.counters.userChat += 1
            const c = makeConsult('chat', at, { initiatedBy: 'user', question: chatQuestion, reasoningEffort: effort })
            r.consults.push(c)
            return c
          })
          const run = startUserChat(consult, config, solDeps(root, () => store.save(room)), packet, (exec as { signal?: AbortSignal }).signal)
          if (background) {
            void run
              .then(() => {
                try { store.save(room) } catch { /* persist failure only affects display */ }
              })
              .catch((error) => {
                consult.status = 'failed'
                consult.error = (error as Error).message || '中转站调用失败'
                consult.updatedAt = nowIso()
                try { store.save(room) } catch { /* ignore */ }
              })
            return JSON.stringify({
              ...summary(consult),
              background: true,
              note: '已转到后台，会诊独立继续；你可以继续别的工作，稍后用 get_consult 取结果，或在「会诊」页签看进度。',
            })
          }
          await run
          store.save(room)
          return JSON.stringify(summary(consult))
        }

        if (kind === 'plan_review') {
          const brief = approvedBrief(room)
          if (!brief) return errorJson('任务书尚未批准；先 propose_brief，并让用户在会诊页签批准')
          if (typeof a.brief_version !== 'number' || a.brief_version !== brief.version) {
            return errorJson(`brief_version 必须是当前已批准版本 ${brief.version}`)
          }
          const plan = typeof a.plan === 'string' ? a.plan : ''
          if (plan.trim() === '') return errorJson('plan 为空')
          if (!/^#\s+/m.test(plan)) return errorJson('plan 必须以 # 标题开头（与 exit_plan_mode 的要求一致）')
          const traceResult = validateTrace(brief, plan, a.trace)
          if (!traceResult.ok) return errorJson(traceResult.error ?? '对照表不合法')
          const digest = digestPlan(plan)
          const dedupeKey = quotaKey('plan_review', brief.version, digest)
          const cachedId = dedupeLookup(dedupe, dedupeKey, 10 * 60_000, Date.now())
          if (cachedId) {
            const existing = room.consults.find(c => c.id === cachedId)
            if (existing) return JSON.stringify(summary(existing))
          }
          const budget = canConsume(room, config, 'plan_review')
          if (!budget.ok) return errorJson(budget.error)
          const consult = store.mutate(sessionId, r => {
            consume(r, 'plan_review')
            const c = makeConsult('plan_review', at, { briefVersion: brief.version, planDigest: digest, question })
            r.consults.push(c)
            return c
          })
          const packet = redact(planPacket(brief, plan, traceResult.trace, question), key ? [key] : []).text
          await startConsult(consult, config, solDeps(root, () => store.save(room)), packet, (exec as { signal?: AbortSignal }).signal)
          store.save(room)
          if (consult.status === 'completed' || consult.status === 'awaiting_user' || consult.status === 'awaiting_caller') {
            dedupeStore(dedupe, dedupeKey, consult.id, Date.now())
          }
          return JSON.stringify(summary(consult))
        }

        const symptom = typeof a.symptom === 'string' ? a.symptom.trim() : ''
        if (symptom === '') return errorJson('symptom 为空')
        const attemptsResult = validateAttempts(a.attempts, a.hard_wall, a.user_quote, recentUserText((exec as { agent?: unknown }).agent), config.attemptsMin)
        if (!attemptsResult.ok) return errorJson(attemptsResult.error ?? 'attempts 不合法')
        const errorText = typeof a.error === 'string' ? a.error.trim() : ''
        if (errorText === '' && !attemptsResult.hardWall) return errorJson('error 为空（硬墙例外除外）')
        const budget = canConsume(room, config, 'blocked')
        if (!budget.ok) return errorJson(budget.error)
        const attempts = attemptsResult.attempts ?? []
        const dedupeKey = quotaKey('blocked', briefVersion(room), digestPlan(JSON.stringify({ symptom, errorText, attempts })))
        const cachedId = dedupeLookup(dedupe, dedupeKey, 60_000, Date.now())
        if (cachedId) {
          const existing = room.consults.find(c => c.id === cachedId)
          if (existing) return JSON.stringify(summary(existing))
        }
        const consult = store.mutate(sessionId, r => {
          consume(r, 'blocked')
          const c = makeConsult('blocked', at, { symptom, attempts, question })
          r.consults.push(c)
          return c
        })
        const packet = redact(blockedPacket({
          symptom,
          error: errorText,
          attempts,
          hardWall: attemptsResult.hardWall,
          question,
        }), key ? [key] : []).text
        await startConsult(consult, config, solDeps(root, () => store.save(room)), packet, (exec as { signal?: AbortSignal }).signal)
        store.save(room)
        if (consult.status === 'completed' || consult.status === 'awaiting_user' || consult.status === 'awaiting_caller') {
          dedupeStore(dedupe, dedupeKey, consult.id, Date.now())
        }
        return JSON.stringify(summary(consult))
      },
    }

    const getConsult = {
      name: 'get_consult',
      description: '按 consultId 读取会诊当前状态/结论（用于 consult_sol 返回 awaiting_user/awaiting_caller 之后，或用户旁聊后取回）。只读。',
      parameters: {
        type: 'object',
        properties: { consultId: { type: 'string' } },
        required: ['consultId'],
        additionalProperties: false,
      },
      output: textOut,
      execute: async (args: unknown, exec: unknown): Promise<string> => {
        const sessionId = sessionIdOf(exec)
        if (!sessionId) return errorJson('无法识别当前会话')
        const id = typeof (args as Record<string, unknown>)?.consultId === 'string' ? String((args as Record<string, unknown>).consultId) : ''
        const consult = store.getSync(sessionId).consults.find(c => c.id === id)
        if (!consult) return errorJson('会诊不存在')
        return JSON.stringify({ ...summary(consult), messages: consult.messages.slice(-40) })
      },
    }

    for (const tool of [proposeBrief, consultTool, getConsult]) {
      try {
        const dispose = tools.register(tool)
        ctx.effect(() => dispose, `dsh-consult tool ${tool.name}`)
      } catch (error) {
        console.log(`[dsh-consult] tool ${tool.name} register failed: ${(error as Error).message}`)
      }
    }
  }

  if (webServer && typeof webServer.register === 'function') {
    const onAnswer = (sessionId: string, consultId: string, text: string): void => {
      const room = store.getSync(sessionId)
      const consult = room.consults.find(c => c.id === consultId)
      if (!consult) return
      const root = roots.get(sessionId) ?? config.workspaceRoot ?? process.cwd()
      void resumeConsult(consult, config, solDeps(root, () => store.save(room)), text)
        .then(() => saveRoom(sessionId))
        .catch((error) => {
          consult.status = 'failed'
          consult.error = (error as Error).message
          consult.updatedAt = nowIso()
          saveRoom(sessionId)
        })
    }

    const onUserChat = (sessionId: string, text: string): { ok: true } | { ok: false; error: string } => {
      const room = store.getSync(sessionId)
      if (room.counters.userChat >= config.userChatLimit) return { ok: false, error: `旁聊额度已用完（${config.userChatLimit} 次）` }
      const at = nowIso()
      const consult = store.mutate(sessionId, r => {
        r.counters.userChat += 1
        const c = makeConsult('chat', at, { initiatedBy: 'user', question: text })
        r.consults.push(c)
        return c
      })
      const root = roots.get(sessionId) ?? config.workspaceRoot ?? process.cwd()
      void startUserChat(consult, config, solDeps(root, () => store.save(room)), text)
        .then(() => saveRoom(sessionId))
        .catch((error) => {
          consult.status = 'failed'
          consult.error = (error as Error).message
          consult.updatedAt = nowIso()
          saveRoom(sessionId)
        })
      return { ok: true }
    }

    try {
      const disposers = registerRoutes(webServer as never, {
        store,
        config,
        assetsDir: fileURLToPath(new URL('./katex/', import.meta.url)),
        now: nowIso,
        onAnswer,
        onUserChat,
      })
      for (const dispose of disposers) ctx.effect(() => dispose, 'dsh-consult route')
    } catch (error) {
      console.log(`[dsh-consult] route register failed: ${(error as Error).message}`)
    }
  }

  if (systemPrompt && typeof systemPrompt.section === 'function') {
    try {
      systemPrompt.section({ name: 'consult:policy', order: 600, text: () => CONSULT_POLICY })
    } catch (error) {
      console.log(`[dsh-consult] policy section failed: ${(error as Error).message}`)
    }
  }

  if (skills && typeof skills.register === 'function') {
    try {
      const dispose = skills.register({
        name: 'dsh-consult',
        description: '当用户说「询问 Sol / 问一下 GPT / 让 Sol 看看 / 会诊一下」，或计划交付前、执行卡住需要只读外部模型复核时使用。',
        whenToUse: '用户提到 Sol/GPT 会诊、第二意见、计划复核，或明确说“现在就问”。',
        body: CONSULT_SKILL,
      })
      ctx.effect(() => dispose, 'dsh-consult skill')
      console.log('[dsh-consult] skill registered: dsh-consult')
    } catch (error) {
      console.log(`[dsh-consult] skill register failed: ${(error as Error).message}`)
    }
  }

  if (tools && typeof tools.guard === 'function') {
    try {
      const dispose = registerGuard(tools as never, store, config)
      ctx.effect(() => dispose, 'dsh-consult guard')
    } catch (error) {
      console.log(`[dsh-consult] guard register failed: ${(error as Error).message}`)
    }
  }

  console.log(`[dsh-consult] host ready: model=${config.relayModel} data=${store.dir}`)
  ctx.effect(() => () => { void relayAgent.close() }, 'dsh-consult relay agent')
}

function briefVersion(room: RoomState): number | undefined {
  return approvedBrief(room)?.version
}

export type { PublicConsult }


/** Minimal OpenAI-compatible relay client. No DSH LLM provider is registered;
 * the plugin owns this private line. The key is resolved at call time and
 * never logged. */
import { readFileSync } from 'node:fs'
import { Agent, fetch as undiciFetch } from 'undici'
import type { ConsultConfig } from './config.ts'
import { redact } from './redact.ts'

export interface ToolCall {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool'
  content: string
  tool_calls?: ToolCall[]
  tool_call_id?: string
}

export interface SolToolDefinition {
  type: 'function'
  function: {
    name: string
    description: string
    parameters: Record<string, unknown>
  }
}

export interface ChatResult {
  content: string
  toolCalls: ToolCall[]
  usage?: { prompt: number; completion: number; total: number }
  finish?: string
}

/** Live shape of one relay request, pushed while the SSE body streams. */
export interface RelayProgress {
  phase: 'connecting' | 'headers' | 'streaming'
  /** Raw bytes received from the relay (SSE frames included). */
  bytes: number
  /** Answer characters parsed so far. */
  chars: number
  /** Reasoning characters the relay chose to forward (delta.reasoning_content). */
  reasoningChars: number
  elapsedMs: number
}

export type RelayProgressHandler = (progress: RelayProgress) => void

export class RelayError extends Error {
  /** Partial answer text, when the stream broke after some tokens arrived. */
  readonly partial?: string
  readonly bytes?: number
  constructor(
    readonly code: string,
    message: string,
    readonly status?: number,
    extra?: { partial?: string; bytes?: number },
  ) {
    super(message)
    this.name = 'RelayError'
    this.partial = extra?.partial
    this.bytes = extra?.bytes
  }
}

/** Node's global fetch is undici with a 300s headersTimeout. A non-streaming
 * relay sends headers only after the model finishes, so long consults were
 * failing as UND_ERR_HEADERS_TIMEOUT before our own AbortSignal. This Agent
 * raises the undici-level headers/body timeouts to match the consult budget.
 * With streaming the body timeout is an idle gap between frames, not a total. */
export const relayAgent = new Agent({
  headersTimeout: 1_800_000,
  bodyTimeout: 1_800_000,
  connectTimeout: 60_000,
})

export function resolveApiKey(config: ConsultConfig): string {
  const fromEnv = process.env[config.apiKeyEnv]
  if (typeof fromEnv === 'string' && fromEnv.trim() !== '') return fromEnv.trim()
  try {
    const raw = readFileSync(config.apiKeyFile, 'utf8').trim()
    if (raw === '') throw new Error('empty')
    const match = /sk-[A-Za-z0-9_-]+/.exec(raw)
    return match ? match[0] : raw.split(/\r?\n/)[0].trim()
  } catch {
    throw new RelayError('MISSING_CREDENTIAL', `没有找到中转站 key：环境变量 ${config.apiKeyEnv} 或文件 ${config.apiKeyFile}`)
  }
}

interface ParsedChoice {
  content?: string | null
  tool_calls?: ToolCall[]
  finish_reason?: string
  message?: { content?: string | null; tool_calls?: ToolCall[] }
}

interface ParsedBody {
  choices?: ParsedChoice[]
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number }
}

function usageOf(parsed: ParsedBody): ChatResult['usage'] {
  return {
    prompt: parsed.usage?.prompt_tokens ?? 0,
    completion: parsed.usage?.completion_tokens ?? 0,
    total: parsed.usage?.total_tokens ?? 0,
  }
}

function jsonResult(text: string, key: string): ChatResult {
  let parsed: ParsedBody
  try {
    parsed = JSON.parse(text) as ParsedBody
  } catch {
    throw new RelayError('BAD_RESPONSE', redact(text.slice(0, 500), [key]).text)
  }
  const choice = parsed.choices?.[0]
  if (!choice) throw new RelayError('BAD_RESPONSE', '响应没有 choices')
  const message = choice.message ?? {}
  return {
    content: typeof message.content === 'string' ? message.content : '',
    toolCalls: Array.isArray(message.tool_calls) ? message.tool_calls : [],
    usage: usageOf(parsed),
    finish: choice.finish_reason,
  }
}

function fmtElapsed(ms: number): string {
  const s = Math.round(ms / 1000)
  return s >= 60 ? `${Math.floor(s / 60)}m${s % 60}s` : `${s}s`
}

export async function relayChat(
  config: ConsultConfig,
  messages: ChatMessage[],
  tools: SolToolDefinition[],
  timeoutMs: number,
  signal?: AbortSignal,
  onProgress?: RelayProgressHandler,
): Promise<ChatResult> {
  const key = resolveApiKey(config)
  const stream = config.stream !== false
  const body: Record<string, unknown> = {
    model: config.relayModel,
    messages,
    temperature: 0.2,
    max_tokens: config.maxAnswerTokens,
  }
  if (tools.length > 0) {
    body.tools = tools
    body.tool_choice = 'auto'
  }
  if (stream) {
    body.stream = true
    body.stream_options = { include_usage: true }
  }
  if (config.reasoningEffort) body.reasoning_effort = config.reasoningEffort

  const attempt = async (): Promise<ChatResult> => {
    const started = Date.now()
    let bytes = 0
    let content = ''
    let reasoning = ''
    let timeoutKind: 'total' | 'idle' | null = null

    const controller = new AbortController()
    const onOuterAbort = (): void => controller.abort()
    if (signal) {
      if (signal.aborted) controller.abort()
      else signal.addEventListener('abort', onOuterAbort, { once: true })
    }
    const totalTimer = setTimeout(() => {
      if (timeoutKind === null) timeoutKind = 'total'
      controller.abort()
    }, timeoutMs)
    let idleTimer = setTimeout(() => {
      if (timeoutKind === null) timeoutKind = 'idle'
      controller.abort()
    }, config.idleTimeoutMs)
    const bumpIdle = (): void => {
      clearTimeout(idleTimer)
      idleTimer = setTimeout(() => {
        if (timeoutKind === null) timeoutKind = 'idle'
        controller.abort()
      }, config.idleTimeoutMs)
    }
    const clearTimers = (): void => {
      clearTimeout(totalTimer)
      clearTimeout(idleTimer)
    }

    onProgress?.({ phase: 'connecting', bytes: 0, chars: 0, reasoningChars: 0, elapsedMs: 0 })

    let response: Awaited<ReturnType<typeof undiciFetch>>
    try {
      response = await undiciFetch(`${config.relayBaseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${key}`,
        },
        body: JSON.stringify(body),
        signal: controller.signal,
        dispatcher: relayAgent,
      })
    } catch (error) {
      clearTimers()
      const e = error as { message?: string; cause?: { code?: string; message?: string } }
      const elapsed = fmtElapsed(Date.now() - started)
      if (signal?.aborted) throw new RelayError('CANCELLED', '会诊被取消')
      if (timeoutKind === 'idle') {
        throw new RelayError('TIMEOUT_IDLE', `中转站 ${elapsed} 没有任何响应（空闲超时）`, undefined, { bytes: 0 })
      }
      if (timeoutKind === 'total') {
        throw new RelayError('TIMEOUT', `中转站 ${elapsed} 仍无完整响应（单次请求超时）`, undefined, { bytes: 0 })
      }
      const detail = e.cause?.code ? ` (${e.cause.code})` : e.cause?.message ? ` (${e.cause.message.slice(0, 120)})` : ''
      throw new RelayError('NETWORK', redact(`${e.message || 'relay request failed'}${detail}`, [key]).text, undefined, { bytes: 0 })
    }

    const contentType = String(response.headers.get('content-type') ?? '')

    if (!response.ok) {
      clearTimers()
      const text = await response.text().catch(() => '')
      const safe = redact(text.slice(0, 2000), [key]).text
      const elapsed = fmtElapsed(Date.now() - started)
      if (response.status === 504) {
        throw new RelayError(
          'GATEWAY_TIMEOUT',
          `中转站网关 504（等待 ${elapsed}）：上游一直没有返回任何内容，nginx 已掐断连接。` +
            '请求本身已经送达中转站，服务器端可能仍在计算，但这条连接拿不到结果了。',
          response.status,
          { bytes: 0 },
        )
      }
      throw new RelayError(`HTTP_${response.status}`, `${elapsed} 后返回 HTTP ${response.status}：${safe}`, response.status, { bytes: 0 })
    }

    if (!stream || !contentType.includes('text/event-stream') || !response.body) {
      clearTimers()
      const text = await response.text()
      bytes = Buffer.byteLength(text)
      onProgress?.({ phase: 'streaming', bytes, chars: text.length, reasoningChars: 0, elapsedMs: Date.now() - started })
      return jsonResult(text, key)
    }

    onProgress?.({ phase: 'headers', bytes: 0, chars: 0, reasoningChars: 0, elapsedMs: Date.now() - started })

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    const toolMap = new Map<number, { id?: string; name?: string; args: string }>()
    let buffer = ''
    let finish: string | undefined
    let usage: ChatResult['usage']
    let sawDone = false

    const consume = (payload: string): void => {
      if (payload === '[DONE]') {
        sawDone = true
        return
      }
      let evt: {
        error?: { message?: string } | string
        choices?: Array<{
          delta?: { content?: string | null; reasoning_content?: string | null; tool_calls?: Array<{ index?: number; id?: string; function?: { name?: string; arguments?: string } }> }
          finish_reason?: string
        }>
        usage?: ParsedBody['usage']
      }
      try {
        evt = JSON.parse(payload)
      } catch {
        return
      }
      if (evt.error) {
        const message = typeof evt.error === 'string' ? evt.error : evt.error.message ?? 'relay stream error'
        throw new RelayError(
          'STREAM_ERROR',
          `中转站报告中断 ${fmtElapsed(Date.now() - started)}（已收到 ${content.length} 字）：${redact(String(message).slice(0, 500), [key]).text}`,
          undefined,
          { partial: content, bytes },
        )
      }
      const choice = evt.choices?.[0]
      const delta = choice?.delta
      if (delta) {
        if (typeof delta.content === 'string' && delta.content !== '') content += delta.content
        if (typeof delta.reasoning_content === 'string' && delta.reasoning_content !== '') reasoning += delta.reasoning_content
        for (const tc of delta.tool_calls ?? []) {
          const index = typeof tc.index === 'number' ? tc.index : 0
          const current = toolMap.get(index) ?? { args: '' }
          if (typeof tc.id === 'string' && tc.id !== '') current.id = tc.id
          if (tc.function?.name) current.name = tc.function.name
          if (typeof tc.function?.arguments === 'string') current.args += tc.function.arguments
          toolMap.set(index, current)
        }
        onProgress?.({ phase: 'streaming', bytes, chars: content.length, reasoningChars: reasoning.length, elapsedMs: Date.now() - started })
      }
      if (typeof choice?.finish_reason === 'string' && choice.finish_reason !== '') finish = choice.finish_reason
      if (evt.usage) usage = usageOf({ usage: evt.usage })
    }

    try {
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        if (value) {
          bytes += value.byteLength
          bumpIdle()
        }
        buffer += decoder.decode(value, { stream: true })
        let index: number
        while ((index = buffer.indexOf('\n')) >= 0) {
          const rawLine = buffer.slice(0, index)
          buffer = buffer.slice(index + 1)
          const line = rawLine.replace(/\r$/, '').trim()
          if (line === '' || line.startsWith(':') || !line.startsWith('data:')) continue
          consume(line.slice(5).trim())
        }
      }
      if (buffer.trim() !== '' && buffer.trim().startsWith('data:')) consume(buffer.trim().slice(5).trim())
    } catch (error) {
      clearTimers()
      if (error instanceof RelayError) throw error
      const e = error as { message?: string; code?: string }
      const elapsed = fmtElapsed(Date.now() - started)
      if (signal?.aborted) throw new RelayError('CANCELLED', '会诊被取消', undefined, { partial: content, bytes })
      if (timeoutKind === 'idle') {
        throw new RelayError('TIMEOUT_IDLE', `中转站 ${elapsed} 没有新内容（空闲超时）`, undefined, { partial: content, bytes })
      }
      if (timeoutKind === 'total') {
        throw new RelayError('TIMEOUT', `中转站 ${elapsed} 仍未传完（单次请求超时）`, undefined, { partial: content, bytes })
      }
      const code = e.code ? ` (${e.code})` : ''
      throw new RelayError(
        content !== '' ? 'STREAM_INTERRUPTED' : 'NETWORK',
        redact(`传输中断 ${elapsed}${code}：${e.message || '连接被关闭'}`, [key]).text,
        undefined,
        { partial: content, bytes },
      )
    } finally {
      clearTimers()
      if (signal) signal.removeEventListener('abort', onOuterAbort)
      try {
        reader.releaseLock()
      } catch {
        // reader already released by the runtime
      }
    }

    const toolCalls: ToolCall[] = [...toolMap.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([index, acc]) => ({
        id: acc.id ?? `call_${index}`,
        type: 'function' as const,
        function: { name: acc.name ?? '', arguments: acc.args === '' ? '{}' : acc.args },
      }))

    const finished = finish !== undefined || sawDone || usage !== undefined
    if (!finished && content === '' && toolCalls.length === 0) {
      throw new RelayError(
        'STREAM_INTERRUPTED',
        `连接在 ${fmtElapsed(Date.now() - started)} 时被关闭，且没有收到任何内容`,
        undefined,
        { bytes },
      )
    }
    if (!finished) {
      throw new RelayError(
        content !== '' ? 'STREAM_INTERRUPTED' : 'GATEWAY_TIMEOUT',
        `流在 ${fmtElapsed(Date.now() - started)} 时提前结束（收到 ${content.length} 字）`,
        undefined,
        { partial: content, bytes },
      )
    }
    return { content, toolCalls, usage, finish }
  }

  for (let tryIndex = 0; tryIndex < 2; tryIndex += 1) {
    try {
      return await attempt()
    } catch (error) {
      const err = error as RelayError
      const emptyPayload = err instanceof RelayError && err.status === undefined && (err.partial ?? '') === '' && (err.bytes ?? 0) === 0
      const interruptedEmpty = err instanceof RelayError
        && err.status === undefined
        && (err.code === 'STREAM_ERROR' || err.code === 'STREAM_INTERRUPTED')
        && (err.partial ?? '') === ''
      // Retrying is only safe when nothing was delivered yet; a partial answer or
      // any tool frame means a retry could duplicate output or tool execution.
      const retryable = err instanceof RelayError && (emptyPayload || interruptedEmpty)
      if (!retryable || tryIndex === 1) throw err
      await new Promise(resolve => setTimeout(resolve, 800))
    }
  }
  throw new RelayError('NETWORK', 'relay request failed after retry')
}


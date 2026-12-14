import { useEffect, useMemo, useRef, useState } from 'react'
import { Markdown } from './markdown.tsx'
import type { Brief, Consult, PublicConsult, PublicState } from '../host/types.ts'

interface Props {
  sessionId: string
}

const S = {
  root: {
    height: '100%',
    minHeight: 0,
    display: 'flex',
    flexDirection: 'column',
    background: 'var(--dsw-alias-bg-base, #ffffff)',
    color: 'var(--dsw-alias-text-primary, #111827)',
    font: 'inherit',
  } as const,
  header: {
    display: 'flex',
    alignItems: 'baseline',
    gap: 10,
    padding: '10px 16px',
    borderBottom: '1px solid var(--dsw-alias-border-subtle, #e5e7eb)',
  } as const,
  title: { fontSize: 15, fontWeight: 600 } as const,
  sub: { fontSize: 12, color: 'var(--dsw-alias-text-secondary, #6b7280)' } as const,
  body: {
    flex: 1,
    minHeight: 0,
    overflow: 'auto',
    padding: '12px 16px',
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
  } as const,
  card: {
    border: '1px solid var(--dsw-alias-border-subtle, #e5e7eb)',
    borderRadius: 10,
    padding: '10px 12px',
    background: 'var(--dsw-alias-bg-elevated, #ffffff)',
  } as const,
  row: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } as const,
  chip: {
    fontSize: 11,
    lineHeight: '18px',
    padding: '0 6px',
    borderRadius: 9,
    border: '1px solid var(--dsw-alias-border-subtle, #e5e7eb)',
    color: 'var(--dsw-alias-text-secondary, #6b7280)',
  } as const,
  item: { fontSize: 14, lineHeight: 1.65, margin: '2px 0' } as const,
  quote: { color: 'var(--dsw-alias-text-primary, #111827)' } as const,
  note: { color: 'var(--dsw-alias-text-secondary, #6b7280)', fontSize: 12 } as const,
  warn: { color: 'var(--dsw-alias-warning, #b45309)', fontSize: 12 } as const,
  button: {
    fontSize: 12,
    padding: '4px 10px',
    borderRadius: 7,
    border: '1px solid var(--dsw-alias-border-subtle, #e5e7eb)',
    background: 'var(--dsw-alias-bg-base, #ffffff)',
    color: 'var(--dsw-alias-text-primary, #111827)',
    cursor: 'pointer',
  } as const,
  primary: {
    fontSize: 12,
    padding: '4px 10px',
    borderRadius: 7,
    border: '1px solid var(--dsw-alias-accent, #2563eb)',
    background: 'var(--dsw-alias-accent, #2563eb)',
    color: '#ffffff',
    cursor: 'pointer',
  } as const,
  consultRow: {
    display: 'flex',
    alignItems: 'baseline',
    gap: 8,
    padding: '7px 8px',
    borderRadius: 8,
    cursor: 'pointer',
    border: '1px solid transparent',
    fontSize: 13,
  } as const,
  consultRowActive: {
    border: '1px solid var(--dsw-alias-accent, #2563eb)',
    background: 'var(--dsw-alias-bg-elevated, #ffffff)',
  } as const,
  thread: {
    border: '1px solid var(--dsw-alias-border-subtle, #e5e7eb)',
    borderRadius: 10,
    padding: '10px 12px',
    background: 'var(--dsw-alias-bg-base, #ffffff)',
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
  } as const,
  msg: { fontSize: 'var(--dsh-content-font-size, 14px)' as const, lineHeight: 1.7, whiteSpace: 'pre-wrap' as const, wordBreak: 'break-word' as const },
  msgUser: { color: 'var(--dsw-alias-text-secondary, #374151)' } as const,
  msgTool: { fontSize: 11, color: 'var(--dsw-alias-text-secondary, #6b7280)' } as const,
  role: { fontSize: 11, fontWeight: 600, color: 'var(--dsw-alias-text-secondary, #6b7280)', marginBottom: 2 } as const,
  userBlock: {
    background: 'var(--dsw-alias-bg-elevated, #f8fafc)',
    border: '1px solid var(--dsw-alias-border-subtle, #e5e7eb)',
    borderRadius: 10,
    padding: '8px 10px',
  } as const,
  assistantBlock: { padding: '2px 0 4px' } as const,
  toolBlock: {
    borderTop: '1px solid var(--dsw-alias-border-subtle, #e5e7eb)',
    padding: '4px 0',
  } as const,
  pre: {
    margin: '4px 0 0',
    padding: 8,
    borderRadius: 6,
    background: 'var(--dsw-alias-bg-elevated, #f8fafc)',
    border: '1px solid var(--dsw-alias-border-subtle, #e5e7eb)',
    maxHeight: 240,
    overflow: 'auto',
    whiteSpace: 'pre-wrap' as const,
    fontFamily: 'var(--ds-font-family-code, ui-monospace, monospace)',
    fontSize: 11,
    lineHeight: 1.5,
  } as const,
  input: {
    width: '100%',
    boxSizing: 'border-box',
    minHeight: 64,
    resize: 'vertical' as const,
    fontSize: 14,
    lineHeight: 1.5,
    padding: '8px 10px',
    borderRadius: 8,
    border: '1px solid var(--dsw-alias-border-subtle, #e5e7eb)',
    background: 'var(--dsw-alias-bg-base, #ffffff)',
    color: 'var(--dsw-alias-text-primary, #111827)',
    font: 'inherit',
  } as const,
  error: {
    margin: '8px 16px 0',
    padding: '6px 10px',
    borderRadius: 8,
    background: 'var(--dsw-alias-error-bg, #fef2f2)',
    color: 'var(--dsw-alias-error, #b91c1c)',
    fontSize: 12,
    whiteSpace: 'pre-wrap' as const,
  } as const,
}

function statusLabel(status: string): string {
  switch (status) {
    case 'running': return '会诊中'
    case 'awaiting_user': return '等用户回答'
    case 'awaiting_caller': return '等施工员回答'
    case 'completed': return '已完成'
    case 'failed': return '失败'
    case 'timeout': return '超时'
    case 'interrupted': return '已中断'
    default: return status
  }
}

function kindLabel(kind: string): string {
  switch (kind) {
    case 'plan_review': return '计划复核'
    case 'blocked': return '卡住求助'
    case 'chat': return '用户询问'
    default: return kind
  }
}

function briefLabel(brief: Brief): string {
  switch (brief.status) {
    case 'pending': return '待批准'
    case 'approved': return '已批准'
    case 'rejected': return '已驳回'
    case 'superseded': return '已被新版本替代'
    default: return brief.status
  }
}

function elapsedLabel(consult: PublicConsult): string {
  const base = typeof consult.activeMs === 'number' ? consult.activeMs : 0
  const live = consult.activeSince ? Math.max(0, Date.now() - Date.parse(consult.activeSince)) : 0
  const seconds = Math.round((base + live) / 1000)
  return seconds >= 60 ? `${Math.floor(seconds / 60)}m ${seconds % 60}s` : `${seconds}s`
}

function progressLabel(consult: PublicConsult): string {
  const progress = consult.progress
  if (!progress) return ''
  if (progress.phase === 'connecting') return '已发出请求，等中转站接单'
  if (progress.phase === 'headers') return '中转站已接单，等模型首字节'
  const parts: string[] = []
  if (progress.reasoningChars > 0) parts.push(`思考 ${progress.reasoningChars} 字`)
  if (progress.chars > 0) parts.push(`正文 ${progress.chars} 字`)
  return parts.length > 0 ? `已收 ${parts.join(' · ')}` : '已连接，等模型开始输出'
}

async function getJson<T>(url: string): Promise<T> {
  const response = await fetch(url, { headers: { accept: 'application/json' } })
  const value = await response.json().catch(() => ({}))
  if (!response.ok || (value && (value as { ok?: boolean }).ok === false)) {
    throw new Error((value as { error?: string }).error || `HTTP ${response.status}`)
  }
  return value as T
}

async function postJson(url: string, body: unknown): Promise<void> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const value = await response.json().catch(() => ({}))
  if (!response.ok || (value && (value as { ok?: boolean }).ok === false)) {
    throw new Error((value as { error?: string }).error || `HTTP ${response.status}`)
  }
}

export function ConsultView({ sessionId }: Props): JSX.Element {
  const sid = String(sessionId)
  const [state, setState] = useState<PublicState | null>(null)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState('')
  const [thread, setThread] = useState<Consult | null>(null)
  const [answer, setAnswer] = useState('')
  const [busy, setBusy] = useState(false)
  const stateRef = useRef<PublicState | null>(null)
  stateRef.current = state

  useEffect(() => {
    let alive = true
    const load = async (): Promise<void> => {
      try {
        const next = await getJson<PublicState>(`/dsh-consult/state?sessionId=${encodeURIComponent(sid)}`)
        if (!alive) return
        setState(next)
        setError('')
        if (selected === '' && next.consults.length > 0) {
          setSelected(next.consults[next.consults.length - 1].id)
        }
      } catch (e) {
        if (alive) setError((e as Error).message)
      }
    }
    void load()
    const timer = setInterval(() => { void load() }, 2000)
    return () => { alive = false; clearInterval(timer) }
  }, [sid, selected])

  useEffect(() => {
    if (selected === '') { setThread(null); return }
    let alive = true
    const load = async (): Promise<void> => {
      try {
        const value = await getJson<{ ok: true; consult: Consult }>(`/dsh-consult/thread?sessionId=${encodeURIComponent(sid)}&consultId=${encodeURIComponent(selected)}`)
        if (alive) setThread(value.consult)
      } catch (e) {
        if (alive) setError((e as Error).message)
      }
    }
    void load()
    const timer = setInterval(() => { void load() }, 2000)
    return () => { alive = false; clearInterval(timer) }
  }, [sid, selected])

  const latestBrief = useMemo(() => {
    if (!state) return undefined
    const pending = [...state.briefs].reverse().find(b => b.status === 'pending')
    if (pending) return pending
    return [...state.briefs].reverse().find(b => b.status === 'approved')
  }, [state])

  const approve = async (briefId: string): Promise<void> => {
    setBusy(true)
    setError('')
    try {
      await postJson('/dsh-consult/brief/approve', { sessionId: sid, briefId })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const reject = async (briefId: string): Promise<void> => {
    const reason = window.prompt('驳回原因（可留空）：') ?? ''
    setBusy(true)
    setError('')
    try {
      await postJson('/dsh-consult/brief/reject', { sessionId: sid, briefId, reason })
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const sendAnswer = async (consultId: string): Promise<void> => {
    const text = answer.trim()
    if (text === '') return
    setBusy(true)
    setError('')
    try {
      await postJson('/dsh-consult/ask', { sessionId: sid, consultId, text })
      setAnswer('')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const pending = thread && thread.pendingQuestion && thread.status === 'awaiting_user' ? thread.pendingQuestion : undefined

  return (
    <div style={S.root}>
      <div style={S.header}>
        <span style={S.title}>会诊室</span>
        <span style={S.sub}>只读 · 不执行</span>
        {state && <span style={S.sub}>{state.relay.model} · {state.relay.baseUrl}</span>}
        {busy && <span style={S.sub}>处理中…</span>}
      </div>
      {error && <div style={S.error}>{error}</div>}
      <div style={S.body}>
        {!state && <div style={S.note}>加载中…</div>}
        {state && state.briefs.length === 0 && state.consults.length === 0 && (
          <div style={S.card}><div style={S.note}>等待主模型把任务书放进来；你也可以直接在下方问 Sol。</div></div>
        )}
        {latestBrief && (
          <div style={S.card}>
            <div style={S.row}>
              <strong>任务书 v{latestBrief.version}</strong>
              <span style={S.chip}>{briefLabel(latestBrief)}</span>
              {latestBrief.items.some(i => i.quoteVerified === 'not-found') && <span style={S.warn}>原话未在最近消息中找到，请核对</span>}
            </div>
            {latestBrief.items.map(item => (
              <div key={item.id} style={S.item}>
                <span style={S.chip}>{item.id}</span>{' '}
                <span style={S.quote}>「{item.quote}」</span>
                {item.interpretation && <div style={S.note}>复述：{item.interpretation}</div>}
              </div>
            ))}
            {latestBrief.status === 'pending' && (
              <div style={{ ...S.row, marginTop: 8 }}>
                <button style={S.primary} disabled={busy} onClick={() => { void approve(latestBrief.id) }}>批准</button>
                <button style={S.button} disabled={busy} onClick={() => { void reject(latestBrief.id) }}>驳回</button>
              </div>
            )}
            {latestBrief.status === 'approved' && <div style={S.note}>已批准；主模型可以发起计划复核。</div>}
            {latestBrief.status === 'rejected' && <div style={S.note}>已驳回{latestBrief.rejectReason ? `：${latestBrief.rejectReason}` : ''}。在对话里告诉主模型怎么改。</div>}
          </div>
        )}

        {state && state.consults.length > 0 && (
          <div style={S.card}>
            <strong style={{ fontSize: 13 }}>会诊记录</strong>
            <div style={{ marginTop: 6 }}>
              {[...state.consults].reverse().map(consult => (
                <div
                  key={consult.id}
                  style={selected === consult.id ? { ...S.consultRow, ...S.consultRowActive } : S.consultRow}
                  onClick={() => setSelected(consult.id)}
                  role="button"
                  tabIndex={0}
                >
                  <span style={S.chip}>{kindLabel(consult.kind)}</span>
                  <span style={{ fontSize: 12 }}>{statusLabel(consult.status)}</span>
                  <span style={S.note}>{new Date(consult.createdAt).toLocaleTimeString()}</span>
                  {consult.question && <span style={S.note}>{consult.question.slice(0, 60)}</span>}
                  {consult.status === 'running' && <span style={S.note}>已用 {elapsedLabel(consult)}{progressLabel(consult) ? ` · ${progressLabel(consult)}` : ''}</span>}
                  {consult.error && <span style={S.warn}>{consult.error.slice(0, 60)}</span>}
                </div>
              ))}
            </div>
          </div>
        )}

        {thread && (
          <div style={S.thread}>
            <div style={S.row}>
              <span style={S.note}>思考强度：{thread.reasoningEffort ?? '默认（由中转站决定）'}</span>
              <span style={S.note}>{statusLabel(thread.status)}</span>
              <span style={S.note}>已用 {elapsedLabel(thread)}</span>
              {thread.usage && thread.usage.completion > 0 && (
                <span style={S.note}>completion {thread.usage.completion.toLocaleString()} tokens</span>
              )}
            </div>
            {pending && (
              <div style={{ ...S.card, borderColor: 'var(--dsw-alias-accent, #2563eb)' }}>
                <div style={S.row}><strong>Sol 的问题</strong><span style={S.chip}>{statusLabel(thread.status)}</span></div>
                <div style={S.msg}>{pending.text}</div>
                {pending.options && pending.options.length > 0 && (
                  <div style={{ ...S.row, marginTop: 6 }}>
                    {pending.options.map(option => (
                      <button key={option} style={S.button} onClick={() => setAnswer(option)}>{option}</button>
                    ))}
                  </div>
                )}
                <textarea style={{ ...S.input, minHeight: 48, marginTop: 6 }} value={answer} onChange={e => setAnswer(e.target.value)} placeholder="回答 Sol…" />
                <div style={{ ...S.row, marginTop: 6 }}>
                  <button style={S.primary} disabled={busy || answer.trim() === ''} onClick={() => { void sendAnswer(thread.id) }}>回答</button>
                </div>
              </div>
            )}
            {(thread.messages ?? []).filter(message => message.role !== 'system').map((message, index) => {
              if (message.role === 'tool') {
                return (
                  <details key={index} style={S.toolBlock}>
                    <summary style={S.note}>工具结果{message.toolCallId ? ` · ${message.toolCallId}` : ''}</summary>
                    <pre style={S.pre}>{message.content.length > 6000 ? `${message.content.slice(0, 6000)}…` : message.content}</pre>
                  </details>
                )
              }
              const isUser = message.role === 'user'
              return (
                <div key={index} style={isUser ? S.userBlock : S.assistantBlock}>
                  <div style={S.role}>{isUser ? (thread.kind === 'chat' ? '询问包' : '施工员') : 'Sol'}</div>
                  <div style={S.msg}><Markdown text={message.content} /></div>
                  {message.toolCalls && message.toolCalls.length > 0 && (
                    <div style={S.note}>调用工具：{message.toolCalls.map(tool => tool.name).join('、')}</div>
                  )}
                </div>
              )
            })}
            {thread.status === 'running' && (
              <div style={S.note}>
                Sol 正在处理…{progressLabel(thread) ? ` ${progressLabel(thread)}` : ''}
                {typeof thread.progress?.elapsedMs === 'number' && thread.progress.elapsedMs > 0 ? `（本轮 ${Math.round(thread.progress.elapsedMs / 1000)}s）` : ''}
              </div>
            )}
            {thread.error && <div style={S.warn}>错误：{thread.error}</div>}
          </div>
        )}
      </div>
    </div>
  )
}

export default ConsultView

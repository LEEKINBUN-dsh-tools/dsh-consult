import { describe, expect, it } from 'vitest'
import {
  digestPlan,
  parseFindings,
  validateAttempts,
  validateTrace,
} from '../../src/host/review.ts'
import type { Brief } from '../../src/host/types.ts'

const brief: Brief = {
  id: 'b1',
  version: 1,
  status: 'approved',
  createdAt: '2026-11-30T00:00:00.000Z',
  items: [
    { id: 'R1', quote: '无损、可回滚', quoteVerified: 'found' },
    { id: 'R2', quote: '回填期间业务可读', quoteVerified: 'found' },
  ],
}

const plan = `# 迁移计划

## 双写
先双写。

## 回填
回填期间不停写，业务保持可读。

## 切读
切换读路径。`

describe('review', () => {
  it('normalizes and digests plans deterministically', () => {
    expect(digestPlan(plan)).toBe(digestPlan(plan.replace(/\n/g, '\r\n') + '\n\n'))
    expect(digestPlan(plan)).not.toBe(digestPlan(plan + '\nchange'))
  })

  it('requires every brief item and an existing plan section', () => {
    const ok = validateTrace(brief, plan, [
      { requirement_id: 'R1', section: '回填', how: '不停写', verification: '监控' },
      { requirement_id: 'R2', section: '回填', how: '可读', verification: '读检查' },
    ])
    expect(ok.ok).toBe(true)
    const missing = validateTrace(brief, plan, [
      { requirement_id: 'R1', section: '回填', how: 'x', verification: 'y' },
    ])
    expect(missing.ok).toBe(false)
    expect(missing.error).toContain('缺少')
    const unknown = validateTrace(brief, plan, [
      { requirement_id: 'R9', section: '回填', how: 'x', verification: 'y' },
    ])
    expect(unknown.ok).toBe(false)
    const badSection = validateTrace(brief, plan, [
      { requirement_id: 'R1', section: '不存在的段落', how: 'x', verification: 'y' },
      { requirement_id: 'R2', section: '回填', how: 'x', verification: 'y' },
    ])
    expect(badSection.ok).toBe(false)
  })

  it('requires distinct attempts with evidence, unless a hard wall or user override applies', () => {
    const attempts = [
      { hypothesis: '编码问题', action: '改 UTF-8', result: '仍失败', evidence: '日志 A' },
      { hypothesis: '路径大小写', action: '改路径', result: '仍失败', evidence: '日志 B' },
    ]
    expect(validateAttempts(attempts, undefined, undefined, null, 2).ok).toBe(true)
    expect(validateAttempts(attempts.slice(0, 1), undefined, undefined, null, 2).ok).toBe(false)
    expect(validateAttempts([attempts[0], attempts[0]], undefined, undefined, null, 2).ok).toBe(false)
    expect(validateAttempts([], 'permission', undefined, null, 2).ok).toBe(true)
    expect(validateAttempts([], undefined, '现在就问', '好，现在就问', 2).ok).toBe(true)
    expect(validateAttempts([], undefined, '现在就问', '别的内容', 2).ok).toBe(false)
  })

  it('parses [BLOCKER]/[WARN] lines only', () => {
    const findings = parseFindings('结论\n[BLOCKER] R4 被弱化\n[WARN] 未测延迟\n普通一行')
    expect(findings).toHaveLength(2)
    expect(findings[0].severity).toBe('blocker')
    expect(findings[1].severity).toBe('warn')
  })
})
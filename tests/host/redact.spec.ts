import { describe, expect, it } from 'vitest'
import { redact } from '../../src/host/redact.ts'

describe('redact', () => {
  it('redacts keys, bearer tokens, and explicit secrets', () => {
    const result = redact('key=sk-abcdefghijklmnop1234 Authorization: Bearer abc.def password=hunter2 and SECRETVALUE', ['SECRETVALUE'])
    expect(result.redacted).toBe(true)
    expect(result.text).not.toContain('sk-abcdefghijklmnop1234')
    expect(result.text).not.toContain('hunter2')
    expect(result.text).not.toContain('SECRETVALUE')
  })

  it('leaves ordinary text untouched', () => {
    const result = redact('计划：先双写再回填。')
    expect(result.redacted).toBe(false)
    expect(result.text).toBe('计划：先双写再回填。')
  })
})
/** Outbound redaction. Everything sent to the relay passes through here; the
 * relay key itself is never part of a packet, and error text is redacted too. */

const SECRET_PATTERNS: RegExp[] = [
  /sk-[A-Za-z0-9_-]{16,}/g,
  /Bearer\s+[A-Za-z0-9._-]+/gi,
  /(api[_-]?key|apikey|password|passwd|secret)\s*[:=]\s*[^\s,;]+/gi,
]

export interface RedactResult {
  text: string
  redacted: boolean
}

export function redact(text: string, extraSecrets: string[] = []): RedactResult {
  let out = text
  let redacted = false
  for (const secret of extraSecrets) {
    if (typeof secret !== 'string' || secret.length < 8) continue
    if (out.includes(secret)) {
      out = out.split(secret).join('[REDACTED]')
      redacted = true
    }
  }
  for (const pattern of SECRET_PATTERNS) {
    const next = out.replace(pattern, '[REDACTED]')
    if (next !== out) {
      out = next
      redacted = true
    }
  }
  return { text: out, redacted }
}
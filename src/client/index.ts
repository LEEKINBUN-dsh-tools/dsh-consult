/** Client half: one additive entry in the conversation view ring, next to the
 * Statistics tab. The component owns its own fetch; no session event is added. */
import type { Context } from '@deepseek-ai/cordis'
import { ConsultView } from './ConsultView.tsx'
import { NS, en, zh } from './locales.ts'

/** A distinct treatment for the one tool call that leaves the session: Sol.
 * Injected once at factory top level, tagged with id + data-plugin, guarded only
 * by our own id (PITFALLS #10). */
const STYLE_ID = 'dsh-consult-style'
const TOOL_STYLE = `
[data-tool="consult_sol"], [data-tool$="consult_sol"] {
  background: color-mix(in srgb, #8b5cf6 12%, transparent);
  border-left: 3px solid #8b5cf6;
  border-radius: 6px;
  padding-left: 8px;
}
[data-tool="consult_sol"] [class*="title"], [data-tool$="consult_sol"] [class*="title"] {
  color: #7c3aed;
  font-weight: 600;
}
`
if (typeof document !== 'undefined' && document.getElementById(STYLE_ID) === null) {
  const style = document.createElement('style')
  style.id = STYLE_ID
  style.dataset.plugin = 'dsh-consult'
  style.textContent = TOOL_STYLE
  document.head.appendChild(style)
}

/** KaTeX stylesheet + fonts, served by the host half under /dsh-consult/assets. */
const KATEX_CSS_ID = 'dsh-consult-katex'
if (typeof document !== 'undefined' && document.getElementById(KATEX_CSS_ID) === null) {
  const link = document.createElement('link')
  link.id = KATEX_CSS_ID
  link.rel = 'stylesheet'
  link.href = '/dsh-consult/assets/katex.css'
  link.dataset.plugin = 'dsh-consult'
  document.head.appendChild(link)
}

export const inject = ['slots', 'locale']

export function apply(ctx: Context): void {
  const c = ctx as unknown as {
    effect: (fn: () => unknown, label?: string) => void
    locale: {
      register: (ns: string, dictionaries: Record<string, Record<string, string>>) => () => void
      bind: (ns: string) => (key: string) => string
    }
    slots: {
      inject: (name: string, fn: () => unknown) => void
      register: (options: Record<string, unknown>, component: unknown) => unknown
    }
  }
  c.effect(() => c.locale.register(NS, { zh, en }), 'dsh-consult locales')
  const t = c.locale.bind(NS)
  c.slots.inject('conversation.view', () => c.slots.register({
    name: 'conversation.view',
    id: 'consult',
    order: 50,
    locale: NS,
    label: () => t('view.consult'),
    inject: (sessionId: string) => ({ sessionId }),
  }, ConsultView))
}
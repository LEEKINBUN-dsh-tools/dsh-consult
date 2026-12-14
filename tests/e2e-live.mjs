/** Live end-to-end of the host tool logic against the real relay. This is not
 * part of `pnpm test` (it spends real relay credits); run it manually:
 *   node tests/e2e-live.mjs
 * It proposes a brief, approves it in the sidecar, then runs a real plan_review
 * through the plugin's own tool implementation. */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../lib/index.js'

const sessionId = `e2e-${Date.now().toString(36)}`
const home = process.env.DSH_HOME || join(homedir(), '.dsh')
const file = join(home, 'plugin-data', 'dsh-consult', 'sessions', `${createHash('sha256').update(sessionId).digest('hex').slice(0, 32)}.json`)
const exec = { agent: { session: { header: { id: sessionId, cwd: 'E:\\dsh-plugins' } } } }

function fakeCtx() {
  const definitions = []
  const ctx = {
    get(name) {
      if (name === 'tools') return { register(tool) { definitions.push(tool); return () => {} }, guard() { return () => {} } }
      if (name === 'webServer') return { register() { return () => {} } }
      if (name === 'systemPrompt') return { section() {} }
      return false
    },
    effect(fn) { const value = fn(); return typeof value === 'function' ? value : () => {} },
  }
  return { ctx, definitions }
}

const first = fakeCtx()
apply(first.ctx, {})
const propose = first.definitions.find(tool => tool.name === 'propose_brief')
const briefResult = JSON.parse(await propose.execute({
  items: [
    { id: 'R1', quote: '回填期间业务可读', interpretation: '回填时业务照常读' },
    { id: 'R2', quote: '迁移窗口不超过 2 小时', interpretation: '总窗口 ≤ 2h' },
  ],
}, exec))
if (!briefResult.ok) throw new Error(`propose failed: ${briefResult.error}`)
console.log('BRIEF', briefResult.briefId, briefResult.version)

const room = JSON.parse(readFileSync(file, 'utf8'))
room.briefs.find(b => b.id === briefResult.briefId).status = 'approved'
room.briefs.find(b => b.id === briefResult.briefId).decidedAt = new Date().toISOString()
room.activeBriefId = briefResult.briefId
writeFileSync(file, JSON.stringify(room, null, 2), 'utf8')
console.log('APPROVED in sidecar', file)

const second = fakeCtx()
apply(second.ctx, {})
const consult = second.definitions.find(tool => tool.name === 'consult_sol')
const started = Date.now()
const result = JSON.parse(await consult.execute({
  kind: 'plan_review',
  brief_version: 1,
  plan: `# 迁移计划

## 回填
双写后回填；回填期间不停写，业务保持可读。

## 切换窗口
先切读影子表，再回填；总窗口预计 90 分钟。

## 验证
checksum 对账，抽样读延迟。`,
  trace: [
    { requirement_id: 'R1', section: '回填', how: '不停写，回填期间业务可读', verification: '抽样读延迟 + 错误率' },
    { requirement_id: 'R2', section: '切换窗口', how: '先切读再回填，预计 90 分钟', verification: '记录总耗时' },
  ],
  question: '回填期间是否必须停写？切读顺序有没有更安全的？',
}, exec))
console.log('CONSULT elapsedMs', Date.now() - started)
console.log('RESULT', JSON.stringify(result, null, 2))

const chatStarted = Date.now()
const chat = JSON.parse(await consult.execute({
  kind: 'chat',
  question: '回填期间业务需要可读，应该先切读影子表还是先回填？请只回答这个问题。',
  context: '我们在迁移 1.2 万份会话日志到新 schema，计划是双写 → 回填 → 切读。任务书 R1 要求回填期间业务可读，R2 要求迁移窗口不超过 2 小时；R3 不引入双主键。现有草稿写“先切读影子表，再回填”，预计 90 分钟，但没有定义读路径、窗口起止和回退点。',
  constraints: 'R1 回填期间业务可读；R2 窗口 ≤2 小时；R3 不引入双主键。',
  tried: '已考虑双写全量与增量追平，尚未跑全量；尚未验证切读瞬间的读延迟。',
  expected: '给出顺序判断、主要风险，以及需要补的证据。',
}, exec))
console.log('CHAT elapsedMs', Date.now() - chatStarted)
console.log('CHAT_RESULT', JSON.stringify(chat, null, 2))

const finalRoom = JSON.parse(readFileSync(file, 'utf8'))
const record = finalRoom.consults.find(c => c.id === result.consultId)
console.log('SIDECAR consult', record?.status, record?.findings, record?.usage)
if (existsSync(file)) rmSync(file)
console.log('CLEANED', file)
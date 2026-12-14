/** Live retest of the Lean 4 / Mathlib question that failed twice with
 * UND_ERR_HEADERS_TIMEOUT. Run manually; it spends relay credits and may take
 * several minutes. */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../lib/index.js'

const sessionId = `e2e-math-${Date.now().toString(36)}`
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

const context = `Lean 4/Mathlib 任务：证明重指标恒等式
T1n = Σ_{n∈Ioc x (2x)} Σ_{d∈n.divisors.filter(d≤U)} R n * F n * (μ d * log(n/d))
   = Σ_{d∈Icc 1 U} R d * μ d * Σ_{k∈Icc 1 (2x)}.filter(x<d*k ∧ d*k≤2x)} R k * log k * F (d*k)
其中 R 是完全乘性指示函数（已有 siftedR_mul : R(a*b)=R a * R b, a,b≥1），μ d 是实值系数。
已经试过用 Finset 相等（ext），失败：两侧二元组第一分量不同（左 (n,d)，右 (d,k)），必须用和的映射。
可用：Finset.sum_sigma、Finset.sum_bij、Nat.mem_divisors、Nat.mul_div_cancel'、Nat.div_mul_cancel、ArithmeticFunction 上的 add_apply/sub_apply。`

const question = `这条重指标在 Lean 里最稳的写法是什么？请给 sum_sigma + sum_bij 的具体四步（成员、单射、满射、值一致），每步指名要用的引理；特别说明 n=d*k 与 log(n/d)=log k 这两处怎么在 Lean 里对上。`

const expected = `给出可直接落地的证明骨架（sigma 化、sum_bij 的四个子目标各用什么引理/写法），并指出最容易失败的两处。`

const tried = `已经试过用 Finset 相等（ext），失败：两侧二元组第一分量不同（左 (n,d)，右 (d,k)），必须用和的映射。`

const constraints = `Lean 4 / Mathlib；给出可直接落地的证明骨架，不要泛泛而谈；特别说明 n=d*k 与 log(n/d)=log k 的对齐；点明最容易失败的两处。`

const { ctx, definitions } = fakeCtx()
apply(ctx, {})
const consult = definitions.find(tool => tool.name === 'consult_sol')
if (!consult) throw new Error('consult_sol tool not registered')

const started = Date.now()
const result = JSON.parse(await consult.execute({
  kind: 'chat',
  question,
  context,
  constraints,
  tried,
  expected,
}, exec))
console.log('ELAPSED_MS', Date.now() - started)
console.log('RESULT', JSON.stringify(result, null, 2))
const room = JSON.parse(readFileSync(file, 'utf8'))
const record = room.consults.find(c => c.id === result.consultId)
console.log('SIDECAR', JSON.stringify({
  status: record?.status,
  usage: record?.usage,
  toolCallsUsed: record?.toolCallsUsed,
  questionsUsed: record?.questionsUsed,
  fileBytes: record?.fileBytes,
  activeMs: record?.activeMs,
  messages: record?.messages?.length,
  toolNames: record?.messages?.filter(m => m.role === 'assistant').flatMap(m => (m.toolCalls || []).map(t => t.name)),
}, null, 2))
if (existsSync(file)) rmSync(file)
console.log('CLEANED')
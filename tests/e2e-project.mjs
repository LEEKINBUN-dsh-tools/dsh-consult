/** Live stability test of the long-context chat path: ask Sol how to improve
 * this project. Run manually (spends relay credits):
 *   node tests/e2e-project.mjs
 * The packet is deliberately long and points Sol at the real README/source so
 * read_file and the multi-round loop are exercised too. */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../lib/index.js'

const sessionId = `e2e-project-${Date.now().toString(36)}`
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

const context = `项目：dsh-consult（会诊室），一个装在 DeepSeek Harness（DSH）桌面端 profile 里的插件。源码在 E:\\dsh-plugins\\dsh-consult；你可以读 dsh-consult/README.zh.md、src/host/index.ts、src/client/ConsultView.tsx、src/host/sol.ts 核对，不要凭猜测。

目标：主模型在计划交用户审批前、执行卡住、或用户明确说“询问 Sol / 问一下 GPT”时，向中转站的只读模型 gpt-6.2-sol 咨询。用户的核心要求（R1..R7）是：
R1 流程必须是 1 用户提需求和基本想法 → 2 模型先用比喻复述 → 3 用户通过/修改 → 4 计划草稿成型；发给 Sol 的计划必须带用户核心观点，避免“计划更好了但丢掉一开始要求”。
R2 Sol 可以看文件、可以问用户或施工员几轮（有上限），但不能执行；权限要设好。
R3 允许模型自信地错；ds4.1 常低估自己、爱偷懒；要让模型先碰壁几次再问 Sol，而不是找不到直接问（用户直接指定除外）。
R4 在“统计”旁加一个会诊页签，样式复用主页面，只是回答模型和工具不同。
R5 不做手动模型切换；Sol 由插件直接调用中转站，不挂进 DSH 模型选择器。
R6 禁止闲聊。
R7 超时别太短；开始菜单快捷方式别藏。

当前实现（0.1.4）：
- Host：propose_brief（任务书原文，用户在页签批准）、consult_sol（kind=plan_review/blocked/chat）、get_consult；plan_review 必须带已批准任务书 + 计划正文 + R→段落→落实→验证 对照表；任务书/计划有版本和摘要绑定；exit_plan_mode 有 guard（任务书批准默认硬闸，计划复核默认软审 enforcePlanReview=false）。
- chat 路径要求 question + context（至少 40 字，背景/事实/文件/数字/证据）+ 可选 constraints/tried/expected；裸问题会被退回。
- Sol 工具：read_file（工作区内、只读、排除密钥/二进制/超大）、ask_user、ask_caller；最多 4 次工具、2 个问题；一次 POST 非流式，180s 单请求 / 300s 总会诊；网络错误重试一次并带 cause；宿主重启把 running 标成 interrupted。
- Client：conversation.view 加“会诊”页签（order 50，统计 40 之后）；任务书卡/批准/驳回、会诊记录、完整线程（询问包/Sol/工具结果）、Sol 问题卡；页签不再放通用输入框（避免和原生输入框叠）；字体用 --dsh-content-font-size；consult_sol 工具卡紫色左条+浅紫底。
- 已注册 embedded skill dsh-consult，触发词“询问 Sol / 问一下 GPT / 让 Sol 看看 / 会诊一下”；系统提示也有一条触发规则。
- 测试：30 个 vitest 全绿；typecheck/build 绿；安装为 profile 的 tarball 拷贝（不是 junction）；真实中转站实测 plan_review 16s 左右、chat 短问 3.8s、详细 chat 95.9s / completion 3,529 tokens。
- 已知问题/反馈：会诊记录之前只显示最终 answer（已改成完整线程）；之前页签有自己的输入框，和原生输入框叠（已删）；有两次 chat 失败是 fetch failed/120s 超时（已加 retry、cause、180s）；用户觉得之前问得太简单（已加 chat 询问包门槛）；计划复核默认软审，是否升硬闸还没数据；没有逐字流式；页签 2s 轮询；sidecar 按会话存，尚无清理/导出策略。`

const question = '这个项目下一步最该改进什么？请按优先级给出 3 件事，每件写清楚：要改什么、为什么现在改、风险、验收判据。不要泛泛而谈，也不要重复已经做完的。'

const constraints = `R1..R7 不变；不能加模型选择器；不能让 Sol 执行写/命令/浏览器；不能把会诊页签做成第二个主聊天输入框；禁止闲聊；Windows 桌面端；插件要保持可安装、可回滚。`

const tried = `已删掉页签自定义输入框；已加紫色工具卡；已加 embedded skill；已加 chat 询问包门槛（context≥40）；已加网络重试/cause/180s；已把 running 在重启后标 interrupted；已把页签改成完整线程并用宿主字体。`

const expected = `按优先级列 3 件，每件带具体改动点、风险、可观察的验收判据；最后可以附一个“现在不要做”的清单。`

const first = fakeCtx()
apply(first.ctx, {})
const consult = first.definitions.find(tool => tool.name === 'consult_sol')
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
const elapsed = Date.now() - started
console.log('ELAPSED_MS', elapsed)
console.log('RESULT', JSON.stringify(result, null, 2))

const room = JSON.parse(readFileSync(file, 'utf8'))
const record = room.consults.find(c => c.id === result.consultId)
console.log('SIDECAR', JSON.stringify({
  status: record?.status,
  usage: record?.usage,
  toolCallsUsed: record?.toolCallsUsed,
  questionsUsed: record?.questionsUsed,
  fileBytes: record?.fileBytes,
  messages: record?.messages?.length,
  toolNames: record?.messages?.filter(m => m.role === 'assistant').flatMap(m => (m.toolCalls || []).map(t => t.name)),
}, null, 2))
if (existsSync(file)) rmSync(file)
console.log('CLEANED')
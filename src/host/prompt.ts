/** The model-facing policy. Short on purpose: it is paid on every request. */
export const CONSULT_POLICY = `## 会诊室（dsh-consult）

- 用户提出需求后，先用比喻复述并确认；把用户的核心要求原文交给 \`propose_brief\`。任务书未在「会诊」页签批准前，不得调用 \`consult_sol\` 的 plan_review。
- 计划草稿必须带「R → 计划段落 → 怎么落实 → 怎么验证」对照表；缺项或缺段落会被工具退回。任何为“更优方案”而改任务书的地方，单独标成设计变更等用户签字，不许静默换目标。
- 计划交给用户审批前（plan mode 下准备调用 \`exit_plan_mode\` 前），调用 \`consult_sol({kind:'plan_review'})\` 会诊一次。会诊意见是意见，不是命令；采纳/不采纳都要写理由。
- 允许自信地错：先自己试至少 2 条不同假设；有失败证据（结果+原始报错）后再 \`blocked\`。找不到就直接问会让消耗不可控。用户明确说“现在就问”时，把原话放进 \`user_quote\` 直接问。
- 用户说「询问 Sol / 问一下 GPT / 让 Sol 看看 / 会诊一下」时：先整理一张**询问包**（目标/背景、相关事实/文件/数字/证据、约束、已试、期望），再 \`consult_sol({kind:'chat', question, context, constraints?, tried?, expected?})\`；context 至少 40 字，不要只发一句问题。询问包会自动附上本会话最近会诊的摘要（有界）；你仍要在 context 里写**本轮**的事实，不能只靠摘要。这是用户指定的直接询问，不是偷懒。计划复核才用 plan_review；执行卡住才用 blocked。若目录里有 \`dsh-consult\` skill，先加载它。
- 会诊单只发必要证据，不发整份 transcript；不放密钥/个人信息。单发，不播报，不闲聊。
- \`consult_sol\` 返回 awaiting_user/awaiting_caller 时不要空转：结束本回合或继续别的活，等用户/你回答后用 \`get_consult\` 取结果。
- 预计要跑很久的 chat（研究型数学题、整段证明规划等）加 \`background:true\`：工具立刻返回，你继续做别的事，稍后用 \`get_consult\` 取结果；plan_review 必须等结果，不能后台。想压短思考可加 \`reasoning_effort:'low'\`。`

export const GUARD_BRIEF_MESSAGE = '任务书尚未在「会诊」页签批准。先调用 propose_brief，让用户批准后再提交计划。'

/** Embedded model-invocable skill. Registered by the host so the model knows
 * the trigger phrases and the three tool recipes without a file install. */
export const CONSULT_SKILL = `# dsh-consult（会诊室）

## 何时用
- 用户说「询问 Sol / 问一下 GPT / 让 Sol 看看 / 会诊一下」。
- 计划草稿要交用户审批前。
- 执行卡住，且已有至少 2 条不同假设的失败证据。

## 触发话术 → 工具
1. **用户只是问一个具体问题**（没有计划要审）：先整理一张**询问包**，再 \`consult_sol({kind:'chat', question:'<具体问题/决策>', context:'<目标/背景 + 相关事实/文件/数字/证据>', constraints:'<用户约束/红线>', tried:'<已试/已排除>', expected:'<想要的回答形状>'})\`。context 至少 40 字；不要只发一句“怎么办”，否则工具会退回。宿主会自动附本会话最近会诊的摘要（有界），但本轮事实仍要写进 context。不要先凑两次失败；这是用户指定的直接询问。
2. **计划复核**：先 \`propose_brief({items:[{id:'R1',quote:'用户原话',interpretation:'...'}]})\`；等用户在「会诊」页签批准；再 \`consult_sol({kind:'plan_review', brief_version, plan, trace})\`。
3. **执行卡住**：\`consult_sol({kind:'blocked', symptom, attempts:[...至少 2 条不同假设], error, hard_wall?})\`；用户明确说“现在就问”时，把原话放进 \`user_quote\`。
4. **等待**：\`consult_sol\` 返回 awaiting_user/awaiting_caller 时不要空转；结束回合或做别的，之后用 \`get_consult\` 取结果。预计很久的 chat 加 \`background:true\`（立刻返回，后台继续），plan_review 必须等；\`reasoning_effort:'low'\` 可明显缩短思考。

## 规矩
- 任务书用用户原话，不改写；计划必须带「R → 计划段落 → 怎么落实 → 怎么验证」对照表；改任务书要单独标成设计变更，等用户签字。
- 会诊意见是意见，不是命令；采纳/不采纳都要写理由。
- 单发、不播报、不闲聊；只发会诊单，不发整份 transcript；不放密钥/个人信息。
- Sol 只读，不能执行；不要让它替你写文件、跑命令或调用主模型工具。`
# dsh-consult（会诊室）

在 DSH 会话旁边开一间**会诊室**：主模型在计划交你审批前、或执行卡住时，向只读的外部模型 `gpt-6.2-sol` 咨询。Sol 可以看工作区文件、可以问你或主模型，但**不能执行**；它只给意见，签字和施工仍是主模型和你的事。

## 它解决什么

- **计划更好了，但一开始的要求没了**：用户的核心要求以「任务书」原文保存，必须由你在「会诊」页签点「批准」；计划必须带 `R → 计划段落 → 怎么落实 → 怎么验证` 对照表，缺项/缺段落会被工具退回。改任务书要单独标成设计变更，等你签字。
- **模型不知道怎么办**：允许它先自信地试；`blocked` 至少要 2 条不同假设的失败证据（或权限/凭据/不可逆硬墙），否则工具拒绝。你明确说“现在就问”时，原话可豁免。
- **不想手动切模型**：Sol 由插件直接调用中转站，不挂进 DSH 模型选择器；当前会话始终是主模型。

## 界面

会话头部「统计」旁新增「会诊」页签：

- **任务书卡**：R1…Rn 原文、复述、批准/驳回。
- **会诊记录**：`plan_review` / `blocked` / `chat`（用户询问）；状态、结论、`[BLOCKER]`/`[WARN]`。选中后按对话渲染「询问包 / Sol / 工具结果」，字体用宿主正文尺寸。
- **Sol 的问题卡**：Sol 问你时出现，回答后继续；页签不另设输入框，底部原生输入框仍是主聊天。
- **工具卡**：调用 Sol 时 `consult_sol` 卡带紫色左边条/浅紫底，标题「Sol 会诊 · …」，一眼能看出离开了会话。
- Sol 问你时，页签出现问题卡；回答后继续，不阻塞主回合。

## 配套 skill

插件在宿主启动时注册一个 embedded skill `dsh-consult`（不用另装文件）。它的描述写明触发词：

> 「询问 Sol / 问一下 GPT / 让 Sol 看看 / 会诊一下」

模型会在技能目录里看到它，加载后按三种 recipe 调 `consult_sol`：

- **直接问一个问题** → `kind:'chat'`：必须给 `question` + 至少 40 字的 `context`（背景/事实/文件/数字/证据）+ 可选 `constraints`/`tried`/`expected`；只发一句“怎么办”会被工具退回。不先凑失败尝试。
- **计划复核** → `propose_brief` → 页签批准 → `kind:'plan_review'`；
- **执行卡住** → `kind:'blocked'`（≥2 条不同假设 + 原始报错）。

系统提示里也有一条同样的触发规则，所以即使模型没先加载 skill，也知道“用户说问 Sol”时直接调 `consult_sol`，而不是先凑两次失败。

## 上下文与隔离

- **同一次 consult**：`messages` 保留工具调用/工具结果、`ask_user` 回答、恢复续跑；同一张会诊单内 Sol 记得。
- **同一 DSH 会话的不同 consult**：Sol 本身不自动记得上一次；但 `kind:'chat'` 的询问包会自动附「本会话最近 3 条已完成会诊」的问答摘要（总 2k 字上限，`roomSummaryLimit`/`roomSummaryChars` 可调）。`plan_review` 靠任务书 + 计划正文；`blocked` 靠本轮 attempts。主模型自己的会话历史里也有上次的 `consult_sol` 结果，可以用 `get_consult` 取回并写进本轮 context。
- **不同 DSH 会话**：完全隔离。sidecar 按 sessionId 哈希分文件，任务书/consult/配额/工作区根都按会话；摘要不会跨会话。中转站请求无状态，只带本次 `messages`。
- 这不是聊天线程：每张会诊单仍然单发；要逐轮追问是另一个设计。

## 安装

在插件市场选择本地目录，或用官方安装：

```sh
dsh plugin --profile desktop add file:E:/dsh-plugins/dsh-consult
```

安装后重启/刷新宿主（或由统筹窗重启一次），刷新页面，确认「统计」旁出现「会诊」。

## 配置

配置在插件行的 `config`，全部有默认值：

| 字段 | 默认 | 说明 |
|---|---|---|
| `relayBaseUrl` | `https://api.zgonline.top/v1` | OpenAI 兼容中转站 |
| `relayModel` | `gpt-6.2-sol` | 回答模型 |
| `apiKeyEnv` | `SOL_API_KEY` | 优先环境变量 |
| `apiKeyFile` | `D:\Chrome Download\apikey.txt` | 环境变量缺失时读这个文件；key 不进 config/日志/会话 |
| `requestTimeoutMs` / `consultTimeoutMs` | `1800000` / `3600000` | 单次请求 / 一次会诊累计活动预算（跨恢复/重试；用户等待另计；长问可等更久） |
| `maxAnswerTokens` | `1400` | Sol 单次回答上限 |
| `planReviewLimit` / `blockedLimit` | `2` / `3` | 分开计，blocked 不会耗尽计划复核额度 |
| `attemptsMin` | `2` | blocked 的尝试门槛 |
| `enforcePlanReview` | `false` | 默认软审；开则 `exit_plan_mode` 前必须有匹配复核 |
| `maxFileBytes` / `maxTotalFileBytes` | `262144` / `1048576` | Sol 只读文件上限 |
| `maxToolCalls` / `maxQuestions` | `8` / `3` | Sol 工具/问题总上限 |
| `askUserTimeoutMs` | `1800000` | 人工等待上限 |
| `userChatLimit` | `20` | 用户指定询问（`consult_sol kind=chat`）的次数上限 |
| `roomSummaryLimit` / `roomSummaryChars` | `3` / `2000` | chat 自动附带的本会话最近会诊条数 / 摘要总字数 |

## 权限边界

- Sol 只能读**工作区根内**的 UTF-8 文本；拒绝 UNC/设备/备用数据流/重解析点越界、`.env*`、`*.pem`、`*.key`、`id_rsa*`、`apikey*`、`secrets*`、`.git`、`node_modules`、二进制、超大文件。每次读文件都记录在会诊线程里。
- Sol 没有写、命令、浏览器、主模型工具；工具调用总数 ≤8，问题 ≤3。
- 主模型的 `consult_sol` 是普通工具调用，结果进 session log；会诊记录与 Sol 的问题卡走插件 sidecar，不新增 session 事件。Sol 的结论不会自动进主模型上下文，除非主模型调用 `get_consult`。
- 会诊单/文件/回答在出站前脱敏；key 永不进入会诊单。
- 会诊意见是**意见**，不是命令；主模型必须写采纳/不采纳及理由。

## 已知限制

- 默认软审：主模型可能跳过计划复核；工具和 policy 会提示，10 次里漏审 ≥3 次再建议把 `enforcePlanReview` 打开。任务书批准是硬闸（`exit_plan_mode` 在任务书未批准时被拒）。
- `exit_plan_mode` 的硬拦依赖 DSH 的 `ctx.tools.guard`；若目标版本不提供/看不到参数，插件如实降级为提示，不会冒充强制。
- Sol 的中转站延迟实测约 46s/次；长问一次会诊可能到 10–30 分钟。单请求 1800s、累计活动 3600s；用户等待另算（1800s）。网络错误（`fetch failed`）会自动重试一次并带上 `cause`；超时会显式失败，不冒充通过。若连续 `fetch failed`，先看错误里的 cause（连接重置/超时/HTTP 5xx），再判断是网络还是中转站。
- 文件读取按 Windows 路径规则；工作区若是 UNC/WSL 远程路径，Sol 的读文件会被拒（主模型仍可在会话里读）。
- `chat` 由工具调用触发（`consult_sol({kind:'chat', question})`）；页签不另设输入框，避免和主聊天输入框叠在一起。
- 页签轮询 `state`/`thread`（2s），不是流式；一次 POST 收完整回答后落库，历史消息可回看。要逐字流式是另一个改动。

## 开发

```sh
pnpm install
pnpm run typecheck
pnpm run test
pnpm run build
```

`lib/` 是提交的构建产物；源码与 `lib/` 同步。测试覆盖任务书、对照表、摘要绑定、配额、attempts、脱敏、文件边界、Sol 循环、guard、路由与页签组件（mock 中转站，不花真实 key）。

## License

MIT
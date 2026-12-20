# 接口契约

本文是 **Host 半边**（`index.mjs` / `server/**`）与 **浏览器半边**（`client.js`）之间的唯一接口约定，同时供第三方集成参考。改动契约需同步更新本文件。

## 0. 运行形态

- DSH 插件包，通过 profile 的 `dsh.profile.bundles` 加载；`cordis.patch.yml` 插入 host 插件行。
- Host 入口 `index.mjs` 只做路由挂载与 owner 鉴权，`server/service.mjs` 协调存储、扫描、来源、模型和命令等领域模块。
- 浏览器半边由 `client/` 源码、`locales/en.mjs` 和共享的翻译、验收判定函数经零依赖 `scripts/build-client.mjs` 装配为随包分发的单文件 `client.js`，由 DSH 模块加载器直接加载（运行时无构建、零第三方依赖）。
- 数据目录：`$DSH_HOME/storages/super-kanban/`（`state.json`、`sessions-cache.json`、`backups/`）。
- 只读数据源包括 `$DSH_HOME/storages/workspace.json`、`$DSH_HOME/storages/session_projcache/sessions/<session>.json`、`$DSH_HOME/sessions/<project>/<session>/session.v4.jsonl[.zstd]` 和可选的 `$DSH_HOME/sessions/.segments/sessions.sqlite`。支持范围见[会话日志](ARCHITECTURE.md#会话日志)。
- 研判、润色和快聊经 **DSH 原生 LLM 服务**（`ctx.llm`）发起，模型目录 / 默认模型 / 第三方 provider / 凭证全部由 DSH 管理；看板不直连模型端点、不读取凭证文件（模型解析与预算规则见 §5）。

## 1. 状态与优先级

```ts
type Status = "backlog" | "in_progress" | "blocked" | "done";
type Priority = "P0" | "P1" | "P2" | "P3";
```

看板四列与状态一一对应：待办 / 进行中 / 受阻 / 已完成。

## 2. Task 数据模型（v2）

```jsonc
{
  "id": "t_xxxxxxxxxxxxxxxx",            // 稳定 ID；自动任务以 primarySessionId 为种子，手动任务为 16 位十六进制并判重
  "title": "示例任务标题",
  "goal": { "text": "1-3 句任务目标", "status": "active|done|none", "source": "session|task" },
  "status": "in_progress",
  "progress": 63,                        // 0-100；有 subtasks 时 = round(done/total*100)
  "priority": "P1",
  "tags": ["示例标签"],
  "origin": "auto",                      // auto | manual | auto+edited
  "creationSource": "rules",             // 可选，创建时记录；manual | local-tool | rules | llm
  "workspaceId": "workspace-id",
  "workspaceTitle": "示例工作区",
  "workspacePath": "/path/to/workspace",
  "sessions": [                          // 来源会话，手动任务可为空
    { "id": "session-...", "title": "来源会话标题", "seqEnd": 128, "evidenceCount": 6 }
  ],
  "primarySessionId": "session-...",
  "issues": [                            // 问题 / 风险（≤5 条，≤160 字）
    { "id": "i_x", "text": "问题描述", "severity": "high|medium|low", "sessionId": "session-...", "seq": 210|null }
  ],
  "nextSteps": ["下一步动作"],            // ≤5 条，≤160 字
  "milestones": [                        // v1 遗留字段，兼容读取（≤20 条，≤120 字）
    { "id": "m_x", "text": "里程碑", "done": true, "sessionId": "session-...", "seq": 170|null }
  ],
  "evidence": [                          // ≤8 条，按需截断
    {
      "id": "e_x",
      "kind": "user|assistant|todo|tool|artifact|error|deliverable",
      "text": "摘要（≤200 字）",
      "quote": "原文片段（≤160 字）",
      "seq": 8|null,                     // 无法在时间线上定位时为 null（永不为 0）
      "time": 1793694532136,
      "sessionId": "session-...",
      "sessionTitle": "来源会话标题"
    }
  ],
  "ai": {                                // 最近一次智能研判
    "analyzedAt": "2026-11-04T02:00:00.000Z",
    "model": "deepseek-flash",           // LLM 研判时实际请求的模型；engine:"rules" 时为 ""
    "provider": "deepseek-account",      // v0.5 新增：LLM 实际使用的提供方 id；rules 时为 null（旧任务可能缺失）
    "confidence": 0.82,
    "reason": "一句话理由",
    "engine": "llm|rules"
  },
  "lockedFields": ["status"],            // 用户手改过的字段，AI / 扫描不再覆盖
  "createdAt": "ISO",
  "updatedAt": "ISO",
  "lastActivityAt": 1793694532136,
  "archived": false,
  "history": [                           // ≤20 条；from/to 仅状态变化类记录才有
    { "at": "ISO", "kind": "create|status|progress|edit|archive|merge|ai",
      "from": "backlog", "to": "in_progress", "by": "ai|user|source", "engine": "llm|rules", "note": "说明" }
  ],

  // v2 新增字段
  "keyFacts": [                          // ≤6 条，≤60 字
    { "id": "k_x", "text": "关键事实", "kind": "status|progress|issue|decision|artifact|goal",
      "sessionId": "session-...", "seq": 42|null }
  ],
  "subtasks": [                          // 生成类 ≤12 条、手动 ≤100 条，每条 ≤60 字
    { "id": "s_x", "text": "子任务", "done": false, "source": "ai|todo|manual", "seq": 56|null, "sessionId": "可选，导入待办的来源" }
  ],
  "artifacts": [                         // ≤24 条；name ≤80 字
    { "id": "a_x", "name": "README.md", "path": "workspace 相对路径",
      "absPath": "/abs/path/README.md", "sessionId": "session-...", "seq": 98|null, "time": 1793694532136,
      "description": "交付说明，可为空字符串" }
  ],
  "sessionContext": {
    "sessionId": "session-...",
    "title": "来源会话标题",
    "isLive": false,
    "turnCount": 2,
    "lastTurnEnd": "completed|interrupted|error|null",
    "lastActivityAt": 1793694532136,
    "pendingUserSeq": 0,   // 最新真人请求排在已记录轮次结束之后时填其序号；0 表示没有
    "todoTotal": 8,
    "todoDone": 5
  },
  "review": {                            // 本轮结束、结果待查看；没有未读结果时为 null（不是权限审批）
    "at": 1793694767953,                 // 本轮结束（被观察到）的时间，用于排序和相对时间
    "sessionId": "session-...",          // 点卡片要回到的会话
    "seq": 128,                          // 该轮 turn/end 的事件序号；实时事件先建立时可能为 0
    "kind": "completed|error|interrupted|aborted"
  }
}
```

说明：

- `progress`：有 subtasks 时由子任务完成率推导，否则沿用研判结果。
- 生成的子任务被用户勾选或取消勾选后，保留原 `id`、`source`、`seq`，新增 `doneByUser: true`。
  后续扫描、导入或研判按清单原有的正文匹配规则保留该项决定，不改变来源会话或其他清单项。与手动新建的子任务合计最多 100 项；达到上限时拒绝新的接管，不挤掉已有条目。同值重放不接管。
- `goal.text`：优先取 DSH Session Goal，其次取任务目标。
- `seq` 是「证据时间线引用」：`evidence` / `issues` / `keyFacts` / `subtasks` / `milestones` 上可能为 `null`
  （该条内容无法定位到具体会话事件时；**永不为 0**）；带 `time` 的条目（evidence / artifacts）此时 `time` 为 0。
  客户端只在 `seq` 有效时显示 `#N` 徽标。
- `ai`：AI/规则每次研判都会写入（规则引擎为 `engine:"rules"`）；`confidence` 为 0–1，`analyzedAt` 为研判时间。
  详情抽屉据此展示研判块。`sessionContext.lastActivityAt`（缺失时取 `task.lastActivityAt`）晚于 `ai.analyzedAt` 时提示「可能已过期」。
- `ai.provider`（v0.5，additive）：LLM 研判实际使用的 DSH 模型提供方 id（来自 `GET /ai/models` 的 `providers[].id`）；
  `engine:"rules"` 时恒为 `null`、`ai.model` 恒为 `""`（规则引擎不再用旧 `settings.model` 填充）。
  旧任务可能没有该字段，客户端按「无 provider」降级展示；下次研判后由 Host 补齐。
- 旧 `settings.model` 字段已 **deprecated**：仅为旧状态 / 旧客户端兼容保留，**不权威、不用于研判，UI 不再展示**；
  模型选择来自 `settings.aiProvider/aiModel`（空 = 跟随 DSH 默认模型）。
- `review` 是「本轮结果待查看」卡片条的数据源，不代表原生权限审批，也不代表任务已验收：任务的主会话出现新的 `turn/end` 时由 Host 写入（实时事件先落，结算扫描补准确的 `seq`/`kind`）。已分类的人类会话立即提示；冷启动或旧缓存由有界后台读取确认原生来源，再核对任务是否仍归属当前会话。未能确认、已忽略或已换卡时，不补发旧提示。
  它不改变任务列状态；用户点对号调用 `task.acknowledgeReview` 清空提醒，保留任务状态与完成依据。
  手动改状态、拖到「已完成」或忽略来源会话也会清空。已是 `done + user` 的任务不会被迟到的扫描把同一轮重新排队；其后的新轮次仍会钉一张新卡。实时事件以 `seq` 为 0 先落、用户已清除后，结算扫描只补账本，不再把同一轮钉回。
- 自动任务的 `title` 跟随主来源会话的最新标题（解析优先用 `session/title` 事件，投影缓存标题只作兜底）。扫描会刷新仍等于占位「会话 + id 后六位」、或仍等于该会话上次写入 `sessions[].title` 的标题。`lockedFields` 含 `title` 的用户编辑、已改成其他文案的旧卡、以及 `origin: "manual"` 的标题都不会被覆盖；多会话任务只跟 `primarySessionId`。显式 `task.analyze` 仍可按原规则更新未锁定的标题（含手动卡）。
- 插件后台维护会话过滤：在首次助手回复之前、头部独占一行携带委托标记（形如 `[dsh-<plugin>:delegated <op>]`）的顶层会话会被解析为 `delegatedTask`，既不自动建卡、不触发 `review`，也不参与证据归集。历史版本已建出的纯维护会话卡在扫描后自动收尾：未编辑的自动卡移入 `recovery`（可通过 `task.restore` 恢复）并抑制来源会话；用户编辑过、置顶、锁定非状态字段、新增手动子任务或被其他任务引用的自动卡改为归档；手动卡（`origin: "manual"`）以及用户显式恢复或取消归档的卡（`maintenanceRetained: true`）永不自动清理。
- v1 → v2 迁移：`keyFacts ← evidence 前 3`、`subtasks ← milestones`、`artifacts = []`、`sessionContext ← 首个 session`、`evidence` 截断 8 条。

### 2.1 文本与裁剪上限（Host 单一来源）

`server/store.mjs` 导出的 `TEXT_LIMITS` 是持久化的唯一上限来源；`task.create` / `task.update` /
加载与保存都会按同一套常量截断，浏览器表单的 `maxLength` 必须与之一致（避免输入被静默截断）。

| 字段 | 上限 | 字段 | 上限 |
| --- | --- | --- | --- |
| `title` | 80 字 | `goal` | 280 字 |
| `acceptanceCriteria` | 600 字 | `notes` | 4000 字 |
| `tags` | ≤4 个，每个 ≤12 字 | `keyFacts` | ≤6 条，每条 ≤60 字 |
| `subtasks` | 生成 ≤12 条 / 手动 ≤100 条，每条 ≤60 字 | `issues` | ≤5 条，每条 ≤160 字 |
| `nextSteps` | ≤5 条，每条 ≤160 字 | `milestones` | ≤20 条，每条 ≤120 字 |
| `evidence` | ≤8 条，`text` ≤200 字、`quote` ≤160 字 | `artifacts` | ≤24 条，`name` ≤80 字 |
| `history` | ≤20 条 | `sessions` | 任务的来源会话列表（自动任务通常 1 个） |

> 设置项 `maxTasksPerSession`（默认 3）限制单个会话在一次分析中最多产出多少张自动任务卡，不是 Task 字段上限。

## 3. HTTP API

所有路由前缀 `/super-kanban/api`（注册 `auth: "required"`），同源请求（`credentials: "same-origin"`），仅对未中止的 `owner` 身份开放：DSH `>= 0.2.3` 由宿主 `WebServer` 预校验并传入第 3 参数 `peer`（非 `owner` 直接返回 403，不回退）；旧版 DSH（`< 0.2.3`）回退 `connection.admit(req)` 校验。错误响应统一携带 `Cache-Control: no-store`：

```json
{ "ok": false, "error": "code", "message": "说明" }
```

### GET `/ping`

轻量存活探测（开发/脚本用，返回体不含任何敏感数据）：

```jsonc
{ "ok": true, "plugin": "dsh-super-kanban", "dshHome": "/path/to/DSH_HOME", "version": 2, "time": "ISO" }
```

### GET `/state`

内置看板轮询使用 `GET /state?maintenance=summary`：仅返回 `maintenance.ignoredSessionCount`，不枚举忽略清单；普通 `GET /state` 保持兼容，仍含完整的 `maintenance.ignoredSessions`。两种返回分别验证 ETag。完整备份始终保存所有原生 DSH 忽略和删除决定。

`GET /maintenance/ignored-sessions?q=关键词&page=1` 仅返回本机看板已忽略的原生会话，每页 50 项，按加入忽略清单的顺序倒序排列。`q` 对 ID 与缓存标题做不区分大小写的包含匹配；标题不可用时回退到 ID，不扫描会话文件。响应为 `{ ok, page, pageSize, total, sessions: [{ id, title }] }`，`total` 为匹配总数；页码从 1 开始、超末页自动收回，空结果返回第 1 页。恢复扫描仍用 `session.unignore` 的准确 ID，外部工具连接的忽略项不在此清单。

```jsonc
{
  "ok": true,
  "generatedAt": "ISO",
  "tasks": [ /* 含归档任务，客户端按 archived 过滤 */ ],
  "projects": [ /* 自建项目列表：{ id, name, notes, dueDate, workspaceId, archived, updatedAt } */ ],
  "ideas": [ /* 灵感便签列表：{ id, text, pinned, done, createdAt, updatedAt } */ ],
  "localSources": [ /* 已连接的外部工具来源与运行态同步信息 */ ],
  "lastManualScan": null,                 // 本次宿主运行中最近一次手动扫描结论（供后台扫描后继续查看）
  "writeOverlaps": [],                    // 近 15 分钟同一 Git 工作树与文件的并发写入提示分组
  "storage": { "writable": true, "savedAt": "ISO|null", "requiresRestart": false },
  "maintenance": { "sessionReadFailures": 0, "recovery": [], "ignoredSessions": [] },
  "stats": {
    "total": 10, "archived": 0,
    "byStatus": { "backlog": 2, "in_progress": 3, "blocked": 1, "done": 4 },
    "doneRate": 0.4,
    "activeSessions": 4,                 // 缓存中最近 24 小时内有活动的会话数
    "avgProgress": 55,
    "aiAnalyzed": 10,
    "issues": 3
  },
  "activity": [ { "day": "2026-11-01", "count": 42 } ],   // 最近 14 天，旧→新
  "workspaces": [
    { "id": "workspace-id", "title": "示例工作区", "path": "/path/to/workspace",
      "sessionCount": 3, "included": true, "lastActivityAt": 1793694532136,
      "source": "registry|discovered" }   // 工作区来源；registry=workspace.json；discovered=按会话 cwd 推断的合成工作区
  ],
  "scan": {
    "state": "idle|running|done|error",
    "phase": "discover|read|ai|apply|null",
    "mode": "incremental|full|null",
    "first": false,                         // 首次全局扫描或其重试
    "manual": true,                         // 用户触发的扫描
    "workspaceId": null, "workspaceTitle": null, // null 表示扫描所有已纳入的工作区
    "cancelling": false,                    // 已收到取消请求，等待扫描退出
    "cancelled": false,                     // 结束时是否由用户取消
    "discoveryIncomplete": false,           // 至少一部分会话目录不可读
    "startedAt": "ISO|null", "finishedAt": "ISO|null",
    "processed": 10, "total": 10,
    "historicalSkipped": 0,                  // 增量扫描未读取的历史会话数
    "conversationSkipped": 0,               // 未生成任务的纯闲聊会话数
    "sessionReadFailures": 0, "applyFailures": 0, // 本轮读取或写入任务失败的会话数
    "applyProcessed": 2, "applyTotal": 2,    // 看板写入阶段的处理进度
    "newTasks": 0, "updatedTasks": 2, "aiCalls": 3, "tokens": 5120,
    // v0.5 新增，全部可选 / additive；旧客户端可忽略
    "aiFallbackReason": null,                 // 本轮路由不可用或账户受阻的固定类别，见 §5.3
    "aiFailures": 0,                         // 本轮失败的会话研判；内部成功重试不另算
    "aiDue": 5,                              // 本轮需要 AI 研判的会话数
    "aiBudget": 5,                           // 本次解析后的预算（按 aiBudgetMode）
    "aiBudgetUsed": 4,                       // 本轮已消耗的研判预算单位，包含失败
    "aiDailyUsed": 15,                       // 本轮 AI 阶段实时同步的当日已用预算单位
    "aiDailyLimit": 150,                     // 本轮 AI 阶段实时同步的当日预算上限
    "aiAttempts": 3,                         // 本次实际 provider attempt 次数（含内部重试）
    "aiPending": 2,                          // 本次未拿到 AI 结论、下次继续的会话数（含失败待重试）
    "aiDeferredReason": null,                // null|"budget"|"time"|"daily"|"settings"
    "message": "扫描完成：10/10 个会话 · AI 3 次/5120 tokens · 剩余 2 个会话下次扫描继续",
    "error": null
  },
  "settings": {
    "autoScan": true,
    "scanIntervalSeconds": 120,             // 自动增量扫描的兜底间隔；全局失败/取消后也从结束时起计，不影响手动重试或新会话轮次触发
    "aiEnabled": false,                     // 新看板默认仅用本地规则
    "model": "deepseek-flash",              // deprecated：不权威、不用于研判，仅为旧状态/旧客户端兼容保留（v0.6 移除）
    "aiProvider": "",                       // 与 aiModel 成对，空串表示跟随 DSH 默认
    "aiModel": "",
    "aiBudgetMode": "auto",                 // v0.5：auto（默认）=min(待研判, 每日剩余)；fixed=用 maxAiCallsPerScan
    "initialDays": 7,                        // 近期视图与增量扫描的滚动活跃周期，1–365 天（新装默认 7 天）
    "maxTasksPerSession": 3,                // 单会话单次扫描最多产出的自动卡数
    "excludeWorkspaces": [],
    "excludeTaskboardExecutions": true,     // INT-101：dsh-taskboard 的执行会话（executions[].sessionId / claimedBy 等）不再自动建 SK 卡；已有卡片保留；可关闭恢复旧行为
    "lastScanAt": "ISO|null",
    "maxAiCallsPerScan": 40,                // 默认 40，钳 5–150；仅 aiBudgetMode="fixed" 生效
    "dailyAiCallLimit": 150                 // 每日预算单位上限（10–500，用户本地日历日滚动）；不是硬成本上限
  },
  "aiRoute": { "ok": true, "source": "default", "provider": "deepseek-account", "model": "deepseek-flash" },
  "usage": {
    "date": "YYYY-MM-DD",                   // 用户本地日历日（不是 UTC 日）
    "calls": 3,
    "budgetUsed": 4,                         // 当日本地派发占用的单位，包含失败与润色
    "budgetBasis": "dispatch",                // 新格式预算按派发日独立计数
    "tokens": 5120,
    "lastScan": { "calls": 0, "tokens": 0, "durationMs": 0, "digestBytesAvg": 0 }
  }
}
```

`scan.message` 是**持久化的人类可读扫描结论**。扫描按钮提示和维护视图会展示它。典型内容包括：

- `扫描完成：28/28 个会话 · 本次无 AI 调用`（AI 开启但本次未调用；AI 关闭时只有前半段）；
- `扫描完成：28/28 个会话 · AI 3 次/5120 tokens · 低价值跳过 2`；
- `扫描完成：41/41 个会话 · AI 40 次/72000 tokens · 剩余 18 个会话下次扫描继续`（单次预算或 10 分钟墙钟到点，未研判会话下次继续）；
- `本次 AI 预算已用完（40 次）其余仅规则 · 剩余 18 个会话下次扫描继续`（固定档本次预算耗尽，每日额度仍有剩余）；
- `今日 AI 预算已用完（150/150）· 剩余 18 个会话可在看板每日额度重置后扫描（本次其余仅规则）`；
- `本次 AI 阶段已达 10 分钟上限 · 剩余 32 个会话下次扫描继续`；
- `… · N 个会话研判失败，最早可在 5 分钟后重新扫描`（进入失败冷却，冷却期内不会每轮重试）；
- 模型未配置或提供方不可用时，结论包含模型状态及配置入口。
- `扫描失败：<错误信息>` / `扫描已取消（已完成部分保留）`；
- 扫描过程中的瞬时提示（如 `AI 研判 N 个会话（预算 M）…`）也会写入 `scan.message`（SSE / 轮询可见），
  看板根据 `phase` 显示发现会话、读取会话、AI 研判或更新看板的进度。`lastManualScan` 保留本次宿主运行中的最后一份手动扫描结论，后台扫描完成后仍可在看板内查看近期手动结果。手动扫描在看板内展示范围和结果，维护视图保留最近一次结论。修改看板 AI 开关、模型或预算会停止当前扫描中尚未完成的 AI 研判，剩余部分按本地规则处理。

`updatedTasks` 统计本轮研判或会话刷新实际更新的任务数。同一任务由多个会话更新时只计一次。规则重扫结果未变化时保留任务版本。

取消或服务重启后，增量扫描可继续应用已读取但尚未写入卡片的近期会话，即使日志签名未变。历史范围继续使用全量扫描。目录读取不全时保留已有索引，已成功发现的会话仍可更新；无法发现任何会话且目录不可用时报告扫描失败。

`scan.message` 的口径（Host 保证）：

- 扫描结论的「已用/上限」使用扫描后的 `usage.budgetUsed`；
- 只要本轮仍有会话没拿到 AI 结论，就必须出现「剩余 N 个会话…继续」；`N` 与 `scan.aiPending` 一致；
- 文案不包含 session id / 会话标题，是给人看的自然语言，不承诺机器可解析；
- `scan.aiCalls` = 成功调用数（与 message 的「AI N 次」一致）；`scan.aiAttempts` = 实际 attempt 数（含内部重试）。

`usage.date` 跟随用户本地日历日：每日 AI 调用计数与 `dailyAiCallLimit` 在**本地午夜**滚动重置；
设置页用 `usage.budgetUsed` 显示今日研判预算。成功次数、尝试和 token 计入结算日；预算只占派发日本地日历的一份。尚未标记 `budgetBasis:"dispatch"` 的旧记录（包括占位零）用 `usage.calls` 作保守下限。只读看板响应在午夜后投影当天统计，不为此写盘。
`usage.calls` 统计成功的研判与润色。`usage.tokens` 累加模型服务实际报告的 token，涵盖纠错重试及失败尝试。恢复旧备份时保留当日预算和用量的较高值。

### GET `/ai/models`

目录来自 DSH 的 `listProviders()` 和 `listModels(provider)`。提供方并行读取，每个最多约 12 秒。Host 缓存 30 秒，
DSH 模型变更事件可使缓存失效。`?refresh=1` 可主动刷新，距上次成功取回不足 2 秒时复用缓存。并发读取共用一个请求。

```jsonc
{
  "ok": true,
  "catalogAvailable": true,               // false = 当前 DSH 没有原生 LLM 服务（旧组合），目录数组为空
  "default": { "provider": "deepseek-account", "model": "deepseek-flash" },  // 或 null
  "providers": [
    { "id": "deepseek-account", "name": "DeepSeek Account", "modelCount": 2 },
    { "id": "minimax-cn", "name": "minimax-cn", "modelCount": 0 }
  ],
  "models": [ { "provider": "deepseek-account", "id": "deepseek-flash", "name": "DeepSeek Flash" } ],
  "failures": [ { "provider": "minimax-cn", "name": "minimax-cn", "message": "Could not read model catalog" } ],
  "fetchedAt": "2026-11-08T04:00:00.000Z"
}
```

- **扁平包络**：与 `GET /state` 一致，不包 `data`；字段全部必返（无数据时为空数组 / `null`）。
- `catalogAvailable`：当前 DSH 组合是否提供 `llm` 服务；`false` 时 `default:null`、数组为空，看板设置页引导升级 DSH。
- `default` 为实时读取的 DSH 默认选择，含 `provider` 和 `model`，也可以为 `null`。
- `providers[]`：已注册的模型提供方（`modelCount` 是该 provider 的可用模型数，可以为 0）。
- `models[]`：全部可用模型的扁平列表（`provider/id/name`），客户端按 provider 分组展示。
- `failures[]` 记录提供方列表或某个模型目录的读取错误。提示按当前请求语言生成，省略服务商返回的原始错误和凭据。正常返回空目录时 `modelCount:0`，不计入失败。
- 错误：端点为 owner 鉴权（非 owner 403），无 `llm` 服务时仍返回 `200` + `catalogAvailable:false`，不返回 5xx。
- `GET /state` 只返回当前解析结果 `aiRoute`（见 §5.2）。目录读取失败时，已注册的模型仍可调用。

### POST `/command`

请求必须携带 `Content-Type: application/json`（否则返回 HTTP 400 / `invalid-input`），请求体为 `{ "op": "<op>", "payload": { ... } }`；响应：`{ "ok": true, "data": ... }`。扫描触发为 202 语义但返回 HTTP 200。
请求体不是 JSON 对象、`payload` 不是对象或 `op` 未知时返回 `400`（`invalid-input` / `unknown-op`）。

| op | payload | 说明 |
| --- | --- | --- |
| `task.create` | `{title, goal?, status?, priority?, tags?, workspaceId?, sessionId?, progress?, projectId?, dueDate?, notes?, acceptanceCriteria?, requestId?, ifMissingAt?}` | 手动建卡；可对同一次创建安全重试 |
| `idea.add` | `{text, requestId?, ifMissingAt?}` | 新增便签并返回。支持 `capabilities.ideaCreateReceipts` 的客户端为一次保存使用独立 UUID；同次重试返回当前便签，不覆盖后续编辑/勾选。同文的两次明确保存仍是两条。结果不明时用最初的 `storage.savedAt` 作为 `ifMissingAt`，已删除或无法确认时返回 409，不复建。旧客户端可省略两个字段。 |
| `idea.update` | `{id, text?, pinned?, done?, expectedUpdatedAt?}` | 编辑正文、置顶或勾选，返回便签 |
| `idea.delete` | `{id, expectedUpdatedAt?}` | 删除便签，返回 `{removed: true}` |
| `idea.clearDone` | `{items?: [{id, expectedUpdatedAt}]}` | 按确认时的清单删除已完成便签，返回 `{removed}`。旧客户端传 `{}` 时仍清理全部已完成项。 |
| `idea.promote` | `{id, expectedUpdatedAt?, ...taskFields}` | 创建手动任务并标记便签已完成，两项变更一并保存。默认以首行为标题、全文为备注，返回任务 |
| `task.update` | `{id, patch: {...}, lockFields?: string[], expectedUpdatedAt?}` | 状态实际变化时自动锁定。只固定当前值可传空 patch 和 `lockFields: ["status"]`。锁定其他字段不受影响，版本冲突返回 409 |
| `task.move` | `{id, status, index?, expectedUpdatedAt?}` | 拖拽换列。位置须为整数，卡片版本已变化时返回 409 |
| `task.archive` | `{id, archived: boolean, expectedUpdatedAt?}` | 归档 / 恢复（支持乐观锁校验） |
| `task.nativeArchivePreview` | `{id, sessionId, expectedUpdatedAt, withTask?}` | 只读核对 DSH 主会话。`withTask: true` 为未归档卡片预览，其他情况要求卡片已归档。卡片保存后用新修订号再次核对，由 DSH 宿主执行会话归档。 |
| `task.delete` | `{id, expectedUpdatedAt?}` | 删除并写入 `recovery`；从其他卡片移除指向本卡的关系，保存恢复所需信息 |
| `task.relink` | `{id, sessionIds: string[]}` | 手动改来源会话（**Host 接口已支持，当前 UI 未暴露**，保留给后续版本） |
| `task.unlock` | `{id, fields?: string[], expectedUpdatedAt?}` | 仅解除指定的保护。省略 fields 表示全部解除，空数组、未知字段和错误类型返回 400。解锁不触发研判 |
| `task.analyze` | `{id, expectedUpdatedAt?, expectedRoute?}` | 只重判主来源会话（`primarySessionId`，旧卡回退 `sessions[0]`）。一次最多 1 个预算单位。与扫描和其他 AI 命令互斥，模型不可用或超预算时使用本地规则 |
| `task.continuePrompt` | `{id, target: "session"\|"newSession", purpose?, sessionId?}` | 本地生成续做草稿，`sessionId` 可指定当前任务的任一关联会话 |
| `task.accept` | `{id, expectedUpdatedAt?}` | 人工验收并锁定完成状态，同时清空 `review`。归档任务须先恢复。还有未完成子任务或修订过期时返回 409。 |
| `task.confirmCompleted` | `{id, expectedUpdatedAt?}` 或 `{ids, revisions?}` | 对含手动完成但未验收任务的单项或整批选择明确记录验收。旧 Host 不认识此命令时提示更新并重启，不降级为可能假成功的旧命令。 |
| `task.acknowledgeReview` | `{ id, sessionId, seq, at, expectedUpdatedAt? }` | 确认已查看指定会话轮次，保留任务状态和进度。轮次变化返回 409。 |
| `task.polishPrompt` | `{id?, prompt, expectedRoute?}` | 返回可核对的 AI 润色稿。输入和输出上限均为 3000 字符，超长或截断的模型结果返回原稿。与扫描及其他 AI 命令互斥，模型调用计 1 个预算单位 |
| `task.importTodos` | `{id, expectedUpdatedAt?}` | 从主会话导入待办。可完整核对的新快照（含显式空清单）替换该来源未手改的旧项；无快照、无法证明来源、清单已锁定或快照不完整时不据此移除旧项。导入后有未完成项，活跃的已完成卡会重开并保留旧验收记录；归档的已完成卡不可因此增加未完成项 |
| `task.toggleSubtask` | `{id, subtaskId, done, expectedUpdatedAt?}` | 更改单项完成状态并保留人工决定 |
| `task.addSubtask` | `{id, text, expectedUpdatedAt?}` | 新增子任务 |
| `task.removeSubtask` | `{id, subtaskId, expectedUpdatedAt?}` | 删除子任务 |
| `task.pin` | `{id, pinned, expectedUpdatedAt?}` | 置顶 / 取消置顶 |
| `task.issue` | `{id, text, resolve?, expectedUpdatedAt?}` | 手动记录或解决任务问题 |
| `task.relate` | `{id, taskId, type, remove?, expectedUpdatedAt?}` | 建立或移除任务关系（`parent` / `depends_on` / `related`），拒绝自引用、未知类型、悬空目标与环路 |
| `task.linkSession` | `{id, sessionId, primary?, continuation?, remove?, expectedUpdatedAt?}` | 关联或解除 DSH 来源会话 |
| `task.merge` | `{id, sourceId, expectedUpdatedAt?, expectedSourceUpdatedAt?}` | 显式合并两张任务卡并保存可撤销快照 |
| `task.restoreReviewed` | `{id, receipt}` | 维护页按展示的单条回收记录恢复或撤销合并；同一 ID 再次删除/合并、恢复整板或重启宿主后，旧记录返回 409。无关卡片更新不会失效。旧服务不能核对时不回退按 ID 恢复。 |
| `task.restore` | `{id}` | 按原任务 ID 恢复已删除的卡片及仍适用的关系，或撤销合并；成功响应的 `data` 是任务，仅在有关系未能恢复时附 `skippedRelations` 数量 |
| `task.batch` | `{ids, status?, accept?, archived?, priority?, projectId?}` | 批量操作（最多 200 项） |
| `project.create` / `project.update` | `{name, ...}` / `{id, patch, expectedUpdatedAt?}` | 创建或更新自建项目 |
| `project.retryCreate` | 原始创建字段、相同 `requestId`、`ifMissingAt` | 仅在支持保护性重试的 Host 上核对回执，旧 Host 不补建 |
| `session.ignore` / `session.unignore` | `{sessionId}` | 跳过或恢复自动扫描，在会话关系与维护视图操作 |
| `settings.update` | `{patch?: {...settings}, expectedFields?: {...reviewedScalars}, workspaceChanges?: [{id, excluded}]}` | 只更新改动字段；可使用同名标量的原值做逐字段比对（见 §6.1）。工作区差量在最新排除集合上应用。未传预期值时仍接受旧全量排除清单。 |
| `settings.model` | `{provider, model, expectedRoute?: {provider, model}}` | 原子保存模型对，均为空串时跟随 DSH 默认。若传入的原显式模型对与当前保存值不同，返回 409 `revision-conflict`，不改路由；无关的设置更新不冲突。省略前置条件兼容旧客户端。成功返回 `{settings, aiRoute}`；缺字段、格式错误或半对返回 400。 |
| `scan.start` | `{mode: "incremental"\|"full", workspaceId?: string}` | 增量按活跃周期扫描；全量扫描历史。传工作区 ID 时只分析该工作区且保留全局扫描周期。未知或排除范围返回 400，繁忙返回 `409 busy`。 |
| `scan.cancel` | `{}` | 取消扫描 |
| `scan.history` / `scan.details` | `{}` / `{ startedAt }` | 最近 10 次扫描的概况，或某轮的新增 ID、更新 ID 与失败会话。当不能验证本次工作区归属时，扫描失败且不调用模型、不建任务；带 `trigger` 的记录由宿主明确标记 `manual` 或 `automatic`；`retryOf` 指向被重试的扫描。旧记录缺少标记时不推断为自动。 |
| `scan.retry` | `{ startedAt, id? }` | 重试指定失败会话。省略 ID 时重试该轮所有失败会话。普通增量扫描不会重复打开未变化的错误日志，但仍保留本次扫描范围内的读取失败，便于重试。 |
| `board.resetPreview` / `board.reset` | `{days?}` / `{days?, expectedSavedAt?, rescan?}` | 预览并重置自动卡片并重扫（先存恢复点，保留人工数据） |
| `backup.points` / `storage.retry` | `{}` | 列出本机恢复点 / 重试持久化落盘 |

`op` 必须是命令表自身的属性：`"constructor"`、`"__proto__"` 等非自有属性名一律返回 `400 unknown-op`。

人工验收写入当前凭据 `acceptedAt`（时间戳），并在任务历史中写入 `kind: "status"` 和 `action: "accept"`。手动移入完成列不生成验收凭据；重新打开任务或更改验收条件会使当前凭据失效。时间线切换显示语言时通过动作识别验收，也能识别旧记录中的中英文验收说明。

清理确认只覆盖清单内的便签。清单内仍存在的便签如有更新，整批返回 `409`，用户刷新后可重新确认。重复 ID 或缺少版本返回 `400`。已删除的条目可安全重试，确认期间在其他窗口新增的完成项会保留。

灵感便签保存在看板本机存储中。全局看板和会话右侧看板共用同一组便签。`GET /state` 和 JSON 备份的 `state` 均含 `ideas`，每条包含 `id, text, pinned, done, createdAt, updatedAt`。最多 200 条，每条正文去除首尾空白后最多 1000 字符。旧备份缺少 `ideas` 字段时，恢复会保留当前便签。带 `expectedUpdatedAt` 的操作遇到过期版本时返回 `409`。单条删除确认固定首次核对的版本，不使用后来刷新的版本替代它。已完成的便签需要重新标为未完成后才可再转为任务。

扫描与显式 AI 命令（`task.analyze` / `task.polishPrompt`）共享同一个 analyzer 实例，三者互斥：并发请求返回
`409 busy`（扫描进行中 →「扫描进行中，请稍后再试」；显式 AI 命令之间 →「其他 AI 任务进行中，请稍后再试」；
`scan.start` 遇到扫描运行中 →「扫描正在进行中」、遇到显式 AI 命令 →「AI 任务进行中，请稍后再试」），
并发的自动扫描会顺延到下一 tick。

相同文字的会话待办在卡上显示为一行。跨来源合并时可附 `otherTodoSources`（最多 11 条额外来源，每条记录 ID、最新勾选状态、序号及已知的会话 ID）；主来源删除该项时，保留其他来源的记录和勾选。来源溢出或不完整时保守保留，不推断删除。

归档卡的 `task.analyze` 在读取会话或调用模型前返回 409；归档期间不写回后台研判，也不为该归档来源另建替身卡。同一会话的其他活跃卡仍可更新。若在手动重判期间归档或恢复，旧结果不会覆盖当前卡片；已发出的模型请求仍记入看板预算。

当前客户端对 `task.analyze` 和 `task.polishPrompt` 提交 `expectedRoute`。值为界面显示的 `{provider, model}`，仅允许本地处理时为 `null`。在即将调用模型时才核对，接收方变化或未获允许会返回 `409 route-changed`，不发送内容也不扣额度。旧客户端可省略此字段。

显式导入待办时，即使清单没变，也会核对此轮是否仍缺验证、只完成一个阶段或存在其他未完成依据。旧的自动完成结论可能撤回。固定的状态与人工验收保留，主动导入未完成条目的重开规则仍适用。

`task.analyze` 返回（客户端据此提示引擎与本次消耗）：

```jsonc
{ "task": { /* 更新后的 Task */ }, "engine": "llm|rules", "aiCalls": 1, "tokens": 3120, "sessions": 1,  // 只重判主来源会话，固定为 1
  "model": "deepseek-flash", "provider": "deepseek-account",  // 可选：本次实际使用的 route（rules 时 model:""、provider:null）
  "message": "AI 研判完成|AI 判断该会话无需建卡（已消耗 1 次）|今日 AI 预算已用完，已用规则引擎重判|<route 失败原因>，已用规则引擎重判|AI 不可用或未启用，已用规则引擎重判" }
```

- **只研判主来源会话**：取 `task.primarySessionId`（旧卡 / 重链卡缺失时回退 `task.sessions[0].id`）；无可用会话返回
  `400 task-has-no-session`；主会话日志解析失败返回 `400 session-parse-failed`（显式失败，不再静默规则降级）。
- **互斥**：与扫描、`task.polishPrompt`、其他 AI 命令共享同一个 analyzer，并发时返回 `409 busy`（见上）；
  请求期间自动扫描顺延到下一 tick。
- 模型按 §5.2 解析。成功写入时，任务的 `ai.provider/model` 记录实际使用的模型。用于模型判断的是该会话的紧凑摘要，以及已绑定的当前卡片标题与状态（如有）；不会发送相邻卡片或看板任务 ID。
- 当同一会话对应多张拆分卡时，显式重判只尝试更新所选卡。没有唯一可靠结果时返回 `unchanged: true`，保留原卡和修订号；已经发生的模型用量仍按实记账，不以此将整条会话视为已处理。
- `creationSource` 区分首次创建与最近引擎；编辑或重新研判不会改写创建来源。新研判事件可以带 `history.engine`。旧记录缺少该字段时不推断是模型还是规则。人工验收继续用独立的人工确认凭据，不从引擎、进度或状态倒推。
- **一次 `task.analyze` 最多消耗 1 个预算单位**（一次 analyze，内部重试不重复计）：即使判定「无需建卡」
  （`ignore: true` 且任务列表为空）也消耗 1 次。通常返回 `ignored: true`，保留原卡字段和修订号。若原来的自动完成依据已失效，则用当前规则重新核对，返回 `engine: "rules"` 和 `ignored: false`。空任务但未明确跳过时先请求模型纠正。返回的 `tokens` 包含本次操作所有已报告用量的尝试。
- AI 不可用或本次预算不足时用规则引擎重判，`engine:"rules"`，`message` 说明原因（会话日志解析失败除外：返回 400）。

`task.continuePrompt` 返回：

```jsonc
{ "prompt": "结构化的继续任务提示词", "target": "session", "sessionId": "session-...",
  "workspaceId": "workspace-id", "workspaceTitle": "示例工作区", "isLive": false, "updatedAt": "ISO 8601" }
```

### GET `/session/:sessionId`

可选 query：`?after=<seq>&limit=<n>`（默认 200，最大 500；非数字/非正数 `limit` 回退为 200）。
`sessionId` 为不透明查找键：畸形百分号编码、包含路径分隔符或超过 200 字符时返回 `400 invalid-input`；
格式合法但不存在时返回 `404 session-not-found`。详情分页及未命中实时缓存的工具查询在后台读取；队列已满或读取线程暂不可用时返回可重试的 HTTP 503，分别为 `session-read-busy`、`session-read-unavailable`，并带 `Retry-After: 1`。

```jsonc
{
  "ok": true,
  "session": {
    "id": "session-...", "title": "会话标题",
    "workspaceId": "workspace-id", "workspaceTitle": "示例工作区",
    "createdAt": 1793694532120, "lastActivityAt": 1793694767953,
    "turns": 2, "eventCount": 128, "status": "active|completed|error|interrupted|unknown",  // isLive→active；无 turn 记录→unknown
    "path": ".../session.v4.jsonl.zstd",
    "cwd": "/path/to/workspace",           // 会话工作目录
    "parentSession": "session-...|null",   // 子代理会话的父会话
    "delegationDepth": 0,                  // 委派层级（主会话为 0）
    "isLive": false,                       // 是否仍在进行中的 turn
    "goalText": "DSH Session Goal 文本|null", "goalStatus": "active|paused|blocked|done|null",
    "todos": [ { "content": "待办内容", "status": "pending|in_progress|completed" } ],
    "todoTotal": 8, "todoDone": 5
  },
  "events": [
    { "seq": 8, "time": 1793694532136, "kind": "user|assistant|todo|tool|error|deliverable",
      "role": "user|assistant|tool|system", "text": "≤2000 字",
      "toolName": "bash|null",
      "todos": [ { "content": "…", "status": "pending" } ],
      "isError": false }
  ]
}
```

会话详情中的 `goalStatus` 表示 DSH 原生目标阶段。卡片的 `goal.status` 仍使用 `active|done|none`。日志的目标变更优先于投影，清除目标后返回空值。用户分支只返回继承边界以后的工作，回退会话保留原始历史。新轮次开始且未结束时，卡片 `sessionContext.lastTurnEnd` 为 `null`，历史结束事件仍留在时间线。

### GET `/session/:sessionId/tool-call`

查询单次工具调用的结构化只读详情，供看板内「知情审批」展示待执行命令、工作目录与参数摘要。
必选 query：`?callId=<callId>`（长度 1–200 且不含控制字符）；`sessionId` 同样经 `decodeId` 校验，非法参数返回 `400 invalid-input`。

Host 优先从 `ctx.on("session/event")` 维护的有界内存 LRU 返回实时调用信息。工作目录与执行主机取自调用时的宿主投影或 `workspace-root/change` 事件，兼容旧的 `working-directory/change`。未命中时由后台线程查询会话日志，查不到返回 `200` 与 `found: false`。客户端按审批请求实例隔离预览，调用标识、工具或上下文不匹配时需回原会话核对。

```jsonc
{
  "ok": true,
  "found": true,
  "toolCall": {
    "callId": "call_...",
    "name": "bash",
    "command": "npm test && npm run validate",  // bash/shell/pwsh 取 command/script/code，terminal_send 取 text（≤4000 字）
    "path": null,                              // 文件工具的目标路径（≤400 字）
    "cwd": "/path/to/workspace",               // 工具调用时的工作目录（≤400 字）
    "hostId": "build",                         // 远程执行主机标识，本地省略，无法确认时为 null
    "approvalContextComplete": true,
    "truncated": false,
    "description": null,
    "justification": "Run verification suite", // 模型给出的越权理由（≤600 字）
    "sandboxPermissions": "workspace-write",
    "argsPreview": null,                       // 无 command 时返回裁剪后的参数摘要（≤2000 字）
    "seq": 14,
    "time": 1793694532136
  }
}
```

### GET `/export`

`Content-Disposition: attachment; filename="super-kanban-YYYYMMDD.json"`，返回可迁移的看板数据和会话缓存摘要；DSH 模型凭据、Host 私有审阅账本（`reviewSeen`、`reviewDeferred`）和扫描历史 `scanHistory` 不进入导出文件。任务备注、文件摘录、项目路径等内容会原样保留，备份应视为私有文件。

> 浏览器半导出时通过 `fetch("/export")` 取回同一份 JSON，另存为 `super-kanban-YYYY-MM-DD.json`（ISO 日期，如 `super-kanban-2026-11-05.json`）；HTTP 头里的文件名只用于直接下载该路由的客户端。

### 项目与规划字段

- `GET /state` 和导出的 `state` 含 `projects[]`，每项为 `{ id, name, notes, dueDate, workspaceId, archived, updatedAt }`。兼容 v2 旧数据，缺少项目时按空列表加载。
- 工作区项目由客户端按 `workspaces[]` 和任务的 `workspaceId` 派生。自建项目沿用 `projectId`，同一任务可同时出现在所属工作区和自建项目视图。项目时间线使用任务历史、证据和交付物已有时间戳，并按会话、类型和事件序号合并重复来源。
- `project.create` 接受 `{ name, notes?, dueDate?, workspaceId?, requestId? }`。仅在 `GET /state.capabilities.projectCreateReceipts` 为 true 时，手动新建窗口为一次意图生成 UUID；旧 Host 上仍可新建，但结果不明时不提供重试。请求标识和规范化创建字段的摘要与项目一起持久化。相同标识与内容重试仅返回现有项目（即使后来已编辑），不重复写盘；同 ID 异内容或未记录该意图的旧/导入项目返回 409 `revision-conflict`。不同标识可有意创建同名项目；省略标识保留旧客户端行为。`project.update` 接受 `{ id, patch, expectedUpdatedAt? }`，`patch` 可同时修改规划字段与 `archived`。项目名称最多 60 字。
- 如果项目创建响应丢失，只有 Host 声明 `GET /state.capabilities.projectCreateMissingGuard: true` 时，新客户端才调用 `project.retryCreate`。它复用第一次提交的创建字段和 UUID；`ifMissingAt` 必须是第一次提交前所见的 `storage.savedAt`，不能用重试时的版本替换。匹配的回执优先只读返回；项目不存在且版本仍相同时才补建，否则返回 409，不会把刚从备份恢复掉的项目重新建回来。仅支持旧回执或没有回执的 Host 仍可正常新建，结果不明时返回项目列表核对；热更新换回旧 Host 时，新命令会被拒绝，不降级为重发创建。
- 到期日是当地日历日期，格式 `YYYY-MM-DD`。备注为纯文本，项目和任务各最多 4,000 字。可用 `null` 或空字符串清除到期日。
- `task.create` 载荷和 `task.update` 的 `patch` 接受 `projectId`、`dueDate`、`notes`。`task.batch` 支持 `projectId`，传 `null` 移出项目。用户保存后由扫描更新研判字段。
- `GET /state.capabilities.taskCreateReceipts` 为 true 时，界面可用 `requestId`（UUID）安全重试同一份未确认的建卡意图。收到相同请求时返回已保存的任务，不新建、不覆盖后来修改；卡已删除或合并时不复活。修改草稿或有意新建同名任务会使用新标识。回执找不到时，客户端可用 `ifMissingAt` 传首次提交前的看板修订；修订已变化就返回 409，而不是再建一张。旧客户端可省略这两个字段。
- 工作区最多有一个生效的项目绑定。绑定决定该工作区未来新建的自动任务的初始归属。归档项目保留任务和规划信息，并停止自动归入。
- 合并任务时保留两边的备注与最早的到期日。两个非空项目归属不同时，先显式调整归属再合并。

### POST `/chat`

Owner 以 `application/json` 提交 `{ mode, input, context?, reference?, expectedRoute? }`。输入去除首尾空白后限 1–4,000 个 UTF-16 代码单元，
请求体上限 192 KiB。使用 §5.2 的共享模型。

| 模式 | 用途 | 上下文与参考 |
| --- | --- | --- |
| `ask` | 问答，可连续追问 | 接受 `context` 和 `reference` |
| `prompt` | 把想法整理成任务提示词 | 只处理当前输入 |
| `explain` | 解释报错、代码或术语 | 只处理当前输入 |
| `summarize` | 总结内容 | 只处理当前输入 |
| `polish` | 润色文字 | 只处理当前输入 |
| `translate-zh` / `translate-en` | 译成简体中文 / 英文 | 只处理当前输入 |

`ask` 可提交 `context: { provider, model, turns: [{ input, answer }] }`，按从旧到新顺序最多四轮。单轮输入最多
4,000，回答最多 12,000，全部历史合计最多 24,000 个 UTF-16 代码单元。上下文的提供方和模型都与实际路由相同时才会发送。
Host 只构造用户文本和助手文本消息。

`ask` 还可提交 `reference: { title, text }`，用于用户主动附带的参考资料，例如一张任务的摘要。`title` 最多 200，
`text` 为 1–6,000 个 UTF-16 代码单元。Host 将资料放入当前用户消息的独立文本块，系统提示说明如何使用这份资料。其余模式忽略 `context` 和 `reference`。 当前客户端发送新问题或重放旧问题均提交用户确认的 `expectedRoute: { provider, model }`；与 Host 当前模型不一致时，在发送任何问题、资料或历史前返回 `409 route-changed`。省略此字段的旧客户端仍可调用。客户端也会先核对原引用，切换或移除引用不等于重新授权发送旧问题。

响应是 `application/x-ndjson`，每行一个 JSON 事件。

| 事件 | 字段 |
| --- | --- |
| `start` | 实际调用的 `provider`、`model` 和本次使用的历史轮数 `contextUsed`。使用了参考资料时带 `reference: true` |
| `delta` | `text` 文本片段 |
| `done` | 回答完成 |
| `error` | 可展示的 `message`，保留已收到的片段 |

同一宿主一次接受一个快聊请求，适配器清理期间返回 409。模型服务或路由不可用时返回 503。限时 60 秒，输出上限 2,000 tokens，
客户端断开会触发取消。快聊内容由浏览器在当前窗口的内存中管理，Host 不保存。关闭快聊时保留浏览器已收到的初次回答片段，标为停止且不进入后续问答上下文；重新生成被中止时保留之前的完整回答。使用量独立于研判开关与预算。

### 工作视图与维护接口

`GET /state` 增加 `storage` 和 `maintenance`，分别提供写入健康状态、最近保存时间、会话读取失败数量、回收站与忽略清单。任务可携带 `attention`、`completionBasis`、`relations`、`resolvedIssues`、`pinned`。字段采用增量扩展，旧状态仍可读取。

`GET /state` 为来源均被判定为纯闲聊且未人工编辑的自动任务附加 `casualConversation: true`。该标记来自当前会话缓存，列表可据此筛选。用户的消息和助手的回复都必须符合寒暄模式，图片、目标、工具活动和子代理等工作信号会保留会话。

`review` 不是人工字段：`task.update` / `task.create` 不接受它，只有 Host 在观察到 `turn/end` 时写入，并在验收、手动改状态或忽略会话时清空（忽略与验收、改状态走同一套 `dismissReview`，会把该轮记入账本）。`state.json` 另含 Host 内部账本 `reviewSeen`（`sessionId → 已处理的 turn/end seq`，上限 500）和 `reviewDeferred`（`sessionId → 清除时刻的毫秒时间戳`，上限 500）：暂存「`seq` 为 0 时已被用户清除」的会话。结算扫描若观察到的轮次结束时间不晚于该时刻，只补记真实序号、不再钉卡；若在清除之后又结束了新轮次（即使发生在结算扫描之前），仍会钉一张新卡。若本次观察本就不会钉卡（例如日志还停在账本已记录的更早序号），则保留该标记，等真正对应的轮次落盘后再处理。二者均不进入 `/state` 响应和可移植备份。导入时只从本机保留同一原生来源、同一个卡片身份及创建时间的账本；不信任文件带来的账本，不跳过较新待确认回合。可信本机恢复点仍用自己的快照。

`acceptanceCriteria` 是用户填写的多行验收条件，上限 600 字。`task.create` 接受该字段，`task.update` 在 `patch` 中接受，空字符串清空。自动研判保留此字段。有验收条件的未完成任务在会话提供完成依据时标为 `attention: "acceptance"`。`task.accept` 写入 `completionBasis: "user"`，并保留子任务的人工勾选状态。显式合并保留双方验收条件，超出上限时返回错误，合并撤销恢复各自条件。 已人工验收的卡片在实际更改或清空条件时撤销当前凭据（`completionBasis: null`、`needsAcceptanceReview: true`），保留完成列、状态锁与历史；仅改备注或首尾空白不撤销。再次验收清除该标记，合并撤销恢复原卡快照。

`completionBasis` 新写入的值包括 `user`（手动完成或验收，不能单凭此值推断验收）、`session_goal`（DSH 目标完成）和 `session_todos`（当前轮完整待办全部完成）。兼容旧的 `history_completed`，后续不再按闲置时间判完成。若 `sessionContext.verificationPending` 为真，保留已完成步骤并标明待验证。若 `progressUnconfirmed` 为真，当前清单不能说明整体完成度。用户设置的进度锁优先。

`writeOverlaps` 是最近 15 分钟内同一 Git 工作树和文件的写入证据分组，每组形如 `{ path, sessions: [{ id, at, seq }] }`。Host 从当前未结束轮次的成功 `write`、`edit` 结果提取证据。客户端只对至少两个由 DSH 确认运行中且没有待交互请求的会话显示提示。记录使用工作树相对路径，并保留来源会话和结果序号。

- `GET /sessions?q=关键词` 按最近活动排序并返回至多 50 个匹配项，支持会话 ID、标题、工作区和父会话查询。并发冷查询共享一次工作区发现，完整索引可复用 2 秒，不复用旧的活动状态；磁盘读队列暂不可用时可重试。
- `GET /merge-candidates?id=任务ID` 返回同工作区相似卡片，只有用户执行 `task.merge` 才会改动任务。
- `task.update` 接受可选的 `expectedUpdatedAt`。版本冲突返回 HTTP 409 / `revision-conflict`。
- `task.linkSession` 接受 `{ id, sessionId, primary?, continuation?, remove? }`。续做会话被设为主会话，旧会话可继续补充产物与证据。 确认新关联时后台核对本次 DSH 会话目录：可读目录中找不到目标返回 404，目录无法完整读取返回 503（可重试），不会使用旧列表冒充成功。解绑不要求日志仍在。仅 Host 使用的 `task.relink` 可在完整目录中为离线 ID 保留不带过期元数据的占位引用；从未建立会话索引且尚无会话目录的空白配置也支持这种占位。目录无法核实时不改变原绑定。核对期间卡片版本或来源归属变化则返回冲突，不覆盖另一窗口的变更。
- `task.relate` 接受 `{ id, taskId, type, remove?: boolean, expectedUpdatedAt? }`。类型为 `parent`、`depends_on`、`related`，父子与依赖关系分别检查循环。重放相同添加或移除操作会保留卡片修订和历史。实际变更若遇修订不符则返回 409。
- `task.issue` 接受 `{ id, text, resolve? }`。手动记录的问题和已解决的同名问题在后台刷新后保留。
- `task.batch` 接受 `{ ids, status?, accept?, archived?, priority?, projectId? }`，单次最多 200 项。批量状态沿用 `task.update` 的状态变更语义并锁定状态；`accept: true` 沿用 `task.accept` 的确认完成语义（不可与 `status` 同时传入，未同时传 `archived: false` 时拒绝已归档任务）。`task.pin` 接受 `{ id, pinned }`。
- `board.resetPreview` 返回将重建的任务数、标题预览和当前修订。随后 `board.reset` 接受 `{ days?, expectedSavedAt?, rescan? }`，保存恢复点，只重建尚未人工整理、没有持久关系或待查看轮次的自动卡。实时轮次即使尚无正式序号也保留。保留人工编辑与验收、删除抑制、忽略清单、关联凭据和当日用量。
- `backup.points` 列出本机恢复点，`backup.preview` / `backup.restore` 支持 `restorePointId`。恢复继续核对修订和内容摘要。
- `GET /state` 返回 ETag。由同一语言请求得到的 ETag 可随 `If-None-Match` 提交，内容相同时返回空的 304。服务会重新检查元数据、任务版本和展示翻译目录；扫描期间重新生成快照。
- `task.merge` 接受 `{ id, sourceId, expectedUpdatedAt?, expectedSourceUpdatedAt? }`。主会话优先保留目标任务的主会话；无可核实的主会话信息时，不借用辅助会话的运行、失败或进度状态。合并后的会话按人工关联处理。删除和合并记录可用 `task.restore` 恢复。恢复删除卡时同时验证出边与入边：不会强行重挂已经调整的父任务，也不会恢复指向缺失任务、超限或成环的关系。当关系的另一端仍在同一删除批次的回收记录中，可等它恢复后重新核对，而不会生成悬空关系。`deferredRelations` 与 `skippedRelations` 是本次恢复的计数，不写入任务。合并后目标版本发生变化时，撤销仍返回冲突以保护新修改。
- 网页文件预览使用 `POST /backup/preview`，正文为导出文件本身（`Content-Type: application/json`，不是命令信封）。返回当前和待恢复的任务、项目、便签数量，以及 `expectedSavedAt`、`backupHash`。
- 文件恢复使用 `POST /backup/restore`：重新提交同一文件，带上 `X-Super-Kanban-Expected-Saved-At` 和 `X-Super-Kanban-Backup-Hash`。文件摘要为包含空白在内的原始字节 SHA-256。文件或看板版本变化时返回 HTTP 409 / `revision-conflict`，必须重新预览、再次确认；预览不修改看板。同时处理另一文件时返回 `409 busy`；待其结束后重试。恢复及重置均在核对当前磁盘版本的同一写锁内保存操作前的快照。另一个宿主已写入时不生成快照；写入失败保留既有快照，重复同一尝试不重复轮换历史。成功写入后才清理超额快照。恢复后的任务和项目获得新版本；版本仍匹配的合并记录可继续撤销。 恢复不会重新启用本地已关闭的自动扫描、提升 AI 或外部工具授权，也不会清除当前工作区排除或会话忽略。备份中存在而当前已断开的来源恢复为暂停，历史关联保留；需主动操作才会再次读取。
- 文件导入与导出共享上限 **64 MiB**（按 UTF-8 字节计；不含请求头）。超限返回 `413 backup-too-large`，不发送半份导出。客户端可从 `GET /state` 的 `maintenance.backupFileMaxBytes` 获取上限。旧 `POST /backup` 仍接受 16 MiB 内的 JSON 命令信封，支持 `backup.preview`、`backup.restore` 和本机恢复点；旧接口保留自己的摘要语义，不与文件接口混用。
- `storage.retry` 重试保存。用户写入失败返回 HTTP 503 / `storage-unavailable`，且内存回滚。普通单卡编辑可以只复制、裁剪被编辑的卡片，但看板仍以整文件原子替换方式保存；批量、关系、扫描及恢复操作不走这个单卡快路径。

手工新增项及已人工勾选的条目合计上限为 100 项，未接管的自动摘要子任务最多 12 项。产物按交付类型和时间排序，任务可保留最多 24 项。

### GET `/events`（SSE，可选）

客户端使用同源 `EventSource` 接收状态变化通知。通知会合并触发 `/state` 刷新。轮询仍用于断线恢复，页面隐藏时暂停刷新。

```
event: scan
data: {"state":"running","processed":3,"total":10,"message":"…"}

event: changed
data: {"reason":"init"|"scan"|"task"|"settings","tasksChanged":2}
```

- 连接建立时会先发一帧 `scan`（当前扫描状态）与一帧 `changed`，`reason:"init"`。
- 浏览器由 `EventSource` 自动重连，并保留 `/state` 轮询兜底。

## 4. 浏览器半边要求

- 注册 `main` 面板（key=`super-kanban`）与 `sidebar.panellist` 入口（id=`super-kanban`，label「任务看板」）。
- 注册右侧栏 tab 类型与 `sidebar.right.pane.tab` slot；注册会话头部快捷入口（`conversation.session.header.utilities`）。
- 注册 `shell.overlay` 窗口级浮层，承载悬浮入口、悬浮看板和快聊弹窗。显示配置与默认形态保存在本地浏览器偏好
  （localStorage 键 `dsh-super-kanban:prefs`，`version: 2`），不进入看板状态和备份。没有 `version` 的旧偏好按默认开启悬浮入口迁移。
- 全局、右侧、悬浮三种形态互斥。打开悬浮看板时用 `ctx.get("layout").selectPanel(null)` 回到会话，并只关闭看板自己的右侧栏标签页
  （已挂载的右侧看板调用自身 `tab.actions.close()`，否则用 `sidebarRight.active()` 核对 `kind` 后 `close(tab.id)`）。
  全局看板是否正在显示读取 `layout.panelInfo`，读不到时入口保持显示。
- 把内容放入会话输入框使用 `conversation.input.requestDraftInitialization(binding, { prompt, whenDraftExists: "keep" })`，只填草稿，由用户发送。
- 打开会话使用 `ctx.get("uiWorkspace")?.openSession(sessionId)`。
- 只允许同源 fetch；不得访问外部网络、不得加载外部字体 / 图片。
- 样式只使用 DSH 设计 token（`--dsw-alias-*` 等）与插件自有 CSS 变量，深浅色自适应。
- 轮询 `/state`（空闲约 4 秒，扫描中约 1.2 秒，页面隐藏时暂停）。可用时监听 `GET /events`，变更后提前重读。
- 所有写操作乐观更新 + 失败回滚 + 轻量 toast。
- 抽屉在存在 `task.ai` 时展示研判块（引擎 `AI 研判`/`规则推断`、提供方与模型、置信度、最近研判时间、理由）；
  `ai.provider` 缺失的旧任务只展示 `model`，不再显示空的分隔符；
  当来源会话在研判后又有新活动（`sessionContext.lastActivityAt`，缺失时取 `task.lastActivityAt`，
  晚于 `ai.analyzedAt + 5 分钟`）时标记「可能已过期」，没有新活动时旧研判仍然有效。用户从抽屉
  「⋯」→「重新研判」调用 `task.analyze`。
- 工具栏、快聊和设置共用模型选择弹窗。按提供方分组，首项为「跟随 DSH 默认」，应用后保存共享模型。
  目录读取失败和已保存模型缺失时提供重试或改为跟随默认。交互细节见 [设计规范](DESIGN.md)。
- 设置弹窗的预算与用量：单次上限为单个下拉（`自动（推荐）/ 20 / 40 / 80 / 150`，当前值不在档位时补「固定 N 次」）；
  每日上限仍可调；用量行展示今日 `已用/上限/剩余`、tokens 与上次扫描，剩余不足或耗尽用琥珀文字说明
  （不加大进度条 / 彩色盒子）。
- 扫描中，页头下方显示当前阶段与对应计数；AI 阶段显示已消耗预算单位和本轮预算（`scan.aiBudgetUsed` / `scan.aiBudget`）；
  完成/失败时仍原样展示 Host 的 `scan.message`，客户端不解析 message 数字、不自行拼「剩余」。
- 后台更新时保留编辑草稿，合并互不重叠的字段。同一字段发生冲突时，由用户确认如何处理。
- 打开会话 / 产物 / 终端后自动收起抽屉。

### 与 DSH 服务的联动约定

```js
// 打开已有会话
ctx.get("uiWorkspace").openSession(sessionId);
// 实时状态与原生待交互（通过 slot 提供的 useSessionStatus 获取；仅在对象携带 answer 方法且仍可作答时提供看板内审批）
// - 工具审批：pending.kind === "approval" → pending.answer("allowed-once" | "rejected")
// - 方案审阅从单个问题的 detail 取正文，展开后按 intent.approve 匹配真实选项
//   pending.answer({ answers: [{ id, selected: [approve.label] }] })，RPC 通道成功后补调 dismiss
// - review 数组为历史答案。应用请求仅在用户勾选「记住」时才使用 intent.remember 的批准或拒绝选项
// - 系统输入权限仅限当前会话。未知结构、已关闭或失效的通道不在看板内提交
// 新会话在选中前预置提示词，已有草稿保留，不自动发送
await ctx.get("uiWorkspace").openWorkspace(workspaceId, (sessionId) => {
  const binding = ctx.get("sessions").binding(sessionId);
  if (!binding) throw new Error("session unavailable");
  const result = ctx.get("conversation").input.requestDraftInitialization(binding, {
    prompt, whenDraftExists: "keep",
  });
  if (result === "blocked") throw new Error("draft blocked");
});
// 产物在 DSH 文档预览中打开，先确保有已挂载的会话界面
ctx.get("sidebarRight").openResource(
  `dsh-resource://file/session/${encodeURIComponent(sessionId)}/${path.split("/").map(encodeURIComponent).join("/")}`,
);
// 右侧栏终端 / 全屏
ctx.get("sidebarRight").openTab("terminal", { params: {} });
const target = ctx.get("sidebarRight").focusedTarget(el);
if (target) ctx.get("sidebarRight").toggleFullscreen(target);
```

## 5. 存储上限、Token 与 AI 信任规则

### 5.1 存储、输出与门控

- 存储裁剪上限见 [§2.1](#21-文本与裁剪上限host-单一来源)；`truncateTask` 在加载与保存时都执行同一套上限。
- 会话摘要 digest ≤1.5KB/会话；单次 LLM 请求 `maxTokens` ≤4096（Host 按模型能力取 `min(4096, 模型输出上限)`）；
  每个会话最多产出 `maxTasksPerSession`（默认 3）个任务。
- 重新研判门控：用户消息数增加 **或** 最后 turn 结束原因变化 **或** 首次 **或** 手动触发；活跃会话同一 turn 内不重复；
  同一会话最小分析间隔 180 秒。
- **用户工作优先（trust rule）**：AI/规则给出 `done`，但任务仍有未完成的人工维护子任务（`source:"manual"` 或 `doneByUser:true`），或
  `lockedFields` 含 `subtasks` 的清单时，Host 会把状态降级为 `in_progress` 并追加一条 `history` 说明
  （「…建议完成，但仍有 N 个手动子任务未完成；保持进行中…」）。用户锁定的 `status` 优先，不会被覆盖；
  状态为 `done` 时仅未被用户接管的生成类子任务自动勾选完成。手动新增或勾选过的条目不动；
  用户取消勾选子任务会让 `done` 卡回到 `in_progress`（写历史）。

### 5.2 共享模型路由

扫描的 AI 阶段、重新研判、润色和快聊开始时解析一次路由。完整的 `settings.aiProvider/aiModel` 优先，两者为空时读取
`agentDefaultModel.currentSelection()`。进行中的调用继续使用已解析的模型，切换在新调用生效。原有任务保留上次实际研判的模型。

`GET /state` 的 `aiRoute` 返回 `{ok:true, source, provider, model}`，其中 `source` 是 `settings` 或 `default`。
不可用时返回 `{ok:false, reason, message}`，提供方未注册时也带上路由字段。
`reason` 为 `llm-unavailable`、`provider-unavailable` 或 `no-default-model`。此时扫描和重新研判使用本地规则，润色原样返回，快聊提示配置。

运行时只检查 DSH 已注册的提供方。已保存模型即使暂时不在目录，DSH 仍可尝试解析和调用。缺少默认模型时需要手动选择或配置，
扫描在本地处理，快聊等待可用模型。请求经 DSH 发出，凭证由 DSH 管理。请求不带 `sessionId`、工具或图片。各功能发送的内容见
[隐私说明](../SECURITY.md)。

### 5.3 AI 预算规则

- **单次预算（扫描）**：`scanBudget = min(本轮待研判会话数, 单次上限, 每日剩余预算单位)`：
  - `settings.aiBudgetMode = "auto"`（默认）：单次上限取每日剩余，即 `min(本轮待研判数, 每日剩余)`；
  - `settings.aiBudgetMode = "fixed"`：单次上限 = `maxAiCallsPerScan`（钳 **5–150**），实际仍不超过本轮待研判数。
- **每日上限**：`dailyAiCallLimit`（10–500，默认 150）是**每日 analyzer 预算单位上限**，按用户本地日历日滚动重置。
- **预算单位口径**：一次 `analyze` 消耗 1 个预算单位——扫描中的每个会话、`task.analyze` 的一次重新研判
  （**每次最多 1 个**，即使判定无需建卡 / `ignore` / 空任务也计 1 次）、`task.polishPrompt` 的一次润色各计 1；
  失败 analyze 也占 1 个；**内部重试不重复计单位**。 发出模型请求前先持久化预留。单进程异常退出后，同日恢复时仍保留已预留额度；无法确认未发出的调用不回退。额度预留写不进去时不派发模型请求。每次尝试使用最后一帧累计用量。有效总数优先，缺失时汇总有效的输入、输出、缓存读取和写入数；服务未报告用量时计零。
- 每日上限**不是硬成本 / 硬请求上限**：一次 analyze 最多 3 次 provider attempt（含内部重试），最坏出站请求 / 费用
  可达预算单位的 3×（默认每日最坏 450 次 attempt）；文档与界面不得宣称「日成本硬上限」。
- **AI 阶段墙钟 600 秒（10 分钟）**。到点停止派发并取消在途请求，继续应用本地结果。单次模型调用也有 60 秒期限。
  未研判会话标记为「下次继续」，扫描结论显示超时原因。
- 手动重判或润色期间关闭 AI 或切换所选模型时，在途请求取消。重判返回 409，润色返回原稿及 `reason: "settings-changed"`。润色客户端断开时，Host 取消仍在进行的润色并释放后续扫描；不会将取消记为成功。已发起的调用按原有预算规则计入。人工编辑导致修订冲突时，保留人工版本，成功研判的缓存标记仅在任务写入成功后保存。 扫描等待期间会话日志发生变化时，不应用旧结论或推进完成标记，下一轮读取新版本。
- AI 的直接引文按已保留的原文核对。引文与所给事件不符但唯一匹配另一事件时，采用后者的编号和时间。多个事件均可能是出处且原编号未获印证时，保留文字并留空链接。概括性事实和待办沿用编号定位。
- **优先级**：从未做过 AI 研判的欠账 > 本轮有变化 > 最近活跃时间降序 > 会话 id 兜底（确定性）。
- **失败冷却 300 秒（5 分钟）**：会话级 analyze 失败后记录 `llmError` / `aiErrorAt`，冷却期内本轮不再尝试，
  避免每轮扫描反复烧预算；用户取消（abort）不写错误、不冷却。
- **超限行为**：超出单次预算 / 墙钟 / 每日上限后，未研判会话降级规则引擎并**保留待下次重试**；
  `scan.aiPending` = 本次未拿到 AI 结论的会话数（**含失败待重试**）；
  `scan.aiDeferredReason = "budget" | "time" | "daily" | "settings" | "storage" | null` 说明未完成原因；
  不为排队但未获额度的会话构建提示词；缺少模型或没有看板每日额度时，已应用本地规则且未变化的会话只从缓存统计欠账。来源、待应用结果或本地规则需要更新时仍读取，恢复模型或调整本地额度后重扫可继续。
- `scan.aiFallbackReason` 仅记录 `llm-unavailable | no-default-model | provider-unavailable | credential | sign-in | quota | null`，是该次扫描的快照。后三种是宿主确认的提供方认证、账号登录或余额问题：本轮停止新派发，已发出的请求照实计量，其余走本地规则。普通限流、超时、单条输入过长不等于账号额度不足。提供方余额不会被看板日额度重置；自动扫描关闭时需要手动再次扫描。
- `scan.aiFailures` 统计失败的会话研判，不把最终成功的内部重试算作失败；历史记录缺少此字段时表示 0。
- `scan.aiCalls` = 成功调用次数；`scan.aiAttempts` = 实际 attempt 次数（含重试）；
  `task.analyze` / `task.polishPrompt` 与扫描互斥，不可用或预算不足时分别规则降级 / 原样返回提示词。

## 6. 版本与迁移

- `state.version = 2`（当前）。仓库加载 v1 状态时自动迁移并落盘；迁移失败会备份原文件并重建空状态，不阻塞插件启动。
- 新增字段必须保持向后兼容：客户端对缺失字段使用默认值；服务端对未知字段宽容处理。
- 运行时版本由 DSH profile 的 `node_modules/dsh-super-kanban` 决定；profile 依赖规格（精确版本 / 范围 / `link:`）影响升级行为，见 [INSTALL.md](INSTALL.md) 与 [TROUBLESHOOTING.md](TROUBLESHOOTING.md)。
- 契约变更需同步更新：本文件、`tests/` 中的契约相关断言、以及 CHANGELOG。

### 6.1 旧客户端兼容

- 加载不成对的旧模型配置时回到「跟随 DSH 默认」。旧 `settings.update` 保留同样的兼容行为。新客户端用
  `settings.model` 提交完整模型对。提供方 ID 匹配 `[A-Za-z0-9._:-]{0,100}`，模型 ID 匹配 `[A-Za-z0-9._:/@-]{0,200}`。
  旧状态中的 `settings.model` 字段仅供兼容，选路读取 `aiProvider` 和 `aiModel`。
- 新表单可在 `settings.update` 的 `expectedFields` 中提交自己编辑前看到的值。其键须与 `patch` 中实际修改的标量字段完全一致，类型须与服务端字段一致，否则返回 400。未碰过的字段不参与比对；若同一字段的当前值既不是原值也不是本次目标值，则整次操作返回 409（`revision-conflict`），包括同请求中的工作区改动，一项也不写。若已收敛到目标值则成功。工作区排除变更独立用 `workspaceChanges`，不写入 `expectedFields`。
- 省略 `expectedFields` 的旧客户端仍按原协议写入。旧状态缺少 `aiBudgetMode` 时默认为 `auto`。仅当未传预期值的旧客户端提交纯预算 patch（键仅含
  `maxAiCallsPerScan` 和可选的 `dailyAiCallLimit`）时推断为 `fixed`。
- 历史任务可能缺少 `ai.provider`。显示实际保存的模型，下次研判时补齐。
- 旧快聊请求 `{mode,input}` 仍有效。新增 `start` 字段可忽略。旧 Host 收到新模式会返回 400，升级插件后两半同时更新。

## 7. 验收标准

发布前执行 [开发指南](DEVELOPMENT.md) 的自动检查与隔离 DSH 验收。重点覆盖 owner 接口、旧状态加载、实时运行和待交互状态、
项目编辑、研判和快聊共享模型、无可用模型降级、问答上下文边界，以及断开时取消模型请求。

## 本地工具来源

沿用 owner 鉴权与 `POST /command`。`/state.localSources` 和备份包含已连接工具、目录、范围及忽略清单。旧备份缺省为空。`task.externalRefs[]` 每条保存 `tool, nativeId, directory, title, at`。来源明确给出占位标题时可记录 `titleFallback`；索引暂时不给标题不会抹掉已知标题。原生 ID 按工具区分。DSH 的 `sessions` 与 `primarySessionId` 单独维护。界面在当前项目范围内按任一所选工具匹配任务，同一卡片仅显示一次。旧客户端的单工具筛选在读取时转换为多选。

|命令|输入|结果|
|---|---|---|
|`source.activity`|`scope, refresh?, joinableOnly?`|按服务端已保存且启用的连接读近 7 天会话。检查前 10 个连接并合并去重，按活动排序取最近 6 条，返回 `rows[{tool,nativeId,directory,title,at,token}],more,errors,coverage:{read,total}`；read 为成功读取的来源数，total 为该范围启用的来源总数。读取缓存一分钟；刷新可绕过缓存。每条操作句柄仅授权该来源返回的会话，继续使用 `source.apply`。读取不会写入看板。传 `joinableOnly: true` 时，在最多 6 条的截断前排除已被任何任务跟踪的会话，旧调用保留原范围。|
|`source.pause`|`scope,tool,directory,paused`|暂停或恢复项目动态及关联会话自动刷新。暂停会使对应动态的操作句柄失效，保留连接、忽略项和任务记录。|
|`source.matches`|`targets[{scope,directory}]`|项目列表每批传入最多 50 个已知项目目录。按去重目录检查五个索引，返回 `matches[{scope,directory,tools}], errors`。结果仅含待连接工具。目录匹配缓存五分钟，命中缓存时仍校验归属并排除已连接来源。|
|`source.suggest`|`scope, directory, refresh?`|限已登记工作区、项目绑定工作区或项目已连接目录。返回 `tools, errors, scope, directory, token, expires`。仅检查近 7 天是否有可见匹配，未安装的工具略过，其他读取失败按工具返回。发现句柄在内存中保留最多 5 分钟，同目录并发复用。|
|`source.connectSuggested`|`token, tools[]`|一次保存已确认的候选连接，重复确认相同连接去重，返回 `scope, directory, tools`。确认时再次验证目录、项目与容量；断开来源会使同项目同目录的发现句柄和在途发现失效。重置或恢复备份会使全部发现句柄失效。|
|`source.directories`|`tools[]` 或兼容参数 `tool`|多选返回 `directories[{directory,at,tools}], more, errors[{tool,error}]`。精确目录合并，取最近活动时间排序，最多 50 个。某一来源失败时保留其余结果。旧单工具参数沿用原返回结构和错误码。|
|`source.preview`|`scope, directory, tools[]`（或 `tool`），可带 `existingOnly`|可传 1–5 个工具，按选择顺序去重。首项在分页前排除已忽略会话，若读取期间忽略清单改变则需重新预览，返回 `rows, more, token` 供当前标签浏览，其他项仅验证索引。所有读取成功后一次写入连接，返回 `scope, directory, tools`。仅刷新已有连接时传 `existingOnly: true`，断开返回 409。范围为 `ws:<id>` 或 `project:<id>`。|
|`source.list`|`scope, tool, directory, filter?, query?, allTime?, offset?`|以 50 条为一页查询已连接来源。支持索引内历史搜索和忽略清单。忽略页在索引暂不可读时可返回 `indexWarning`，保留可手工恢复的已有 ID，不把它们当作索引中已确认缺失。若读取期间该页依赖的忽略或关联集合发生变化，返回 409，可重新请求同一页。|
|`source.restoreIgnored`|`scope, tool, directory, nativeId`|移除忽略标记，会话已从索引消失时仍可操作。|
|`source.preview` 新项目|`scope="new", name, requestId, tools[], directory`|requestId 为 UUID。项目与连接在成功读取后一起落盘，相同请求重试复用同一项目。|
|`source.apply`|`token, nativeId, action`，关联时附目标任务 `id`|支持 `create, link, ignore, unignore`。只接受预览中的会话。建卡和关联返回任务。新手动外部建卡保存 `creationSource: local-tool` / `creationTrigger: manual`，关联已有任务不改其建卡来源。旧卡不从单纯的来源关联推断触发方式。|
|`source.autoRefresh`|`scope, tool, directory, enabled`|按连接开关。后台按原生 ID 更新活动任务的已有来源，约 5 分钟轮询一次，失败退避 15 分钟。连接的运行态 `sync` 可含 `at, next, error`。|
|`source.autoImport`|`scope, tool, directory, enabled`|独立于 `autoRefresh` 的按连接显式授权。已有连接缺省关闭，旧备份不会启用。连接、身份或授权在读取期间变化时，不应用旧结果。`/state.capabilities.sourceAutoImport` 标明支持情况。|
|`source.attachFile`|`id, tool, nativeId, name, size, modified, excerpt, expectedUpdatedAt?`|指定已关联会话。返回稳定的文件记录 ID；同一快照重复提交返回原 ID。excerpt 可为空串，最多 1200 字符。|
|`source.removeFile`|`id, fileId, expectedUpdatedAt?`|从任务移除指定的文件记录。|
|`source.unlink`|`id, tool, nativeId, expectedUpdatedAt?`|移除指定任务的一条会话关联。已选文件记录保留。|
|`source.disconnect`|`scope, tool, directory, expectedIgnored?`|忘记该连接及忽略项，保留任务和已关联快照。客户端确认时附上核对过的忽略 ID 数组（至多 500 条）；事务中若数量、内容或顺序变化，返回 409 `revision-conflict`，不执行删除。仅比较此连接，兼容未传前置条件的旧客户端。|

在 Claude 的批量匹配或目录发现中，某个子目录或条目无权读取时，仍返回其余已验证目录并在 `errors` 提示结果不全；根索引不可用仍按整个工具失败。已关联 ID 批量刷新只跳过无权读取的个别条目，不删除旧记录。可读取的关联会话仍更新；只有已授权的精确目录才尝试接入新的会话。被跳过的条目以 `entry-permission` 记录，扫描显示部分完成，不保存内部文件名或底层报错。精确预览及整目录读取失败沿用原处理。

三个读取入口共用有效原生 ID、活动时间和目录归属判断。SQLite 在分页前排除无效行；超过本机时钟 5 分钟的时间戳暂不纳入。相同目录的末尾分隔符归一后参与匹配。

每张卡最多关联 32 条外部会话、保存 12 份文件凭据。单个看板最多记住 100 个连接，每个连接保存最近 500 个忽略项。预览句柄在内存保存 10 分钟；断开、恢复备份或重置后需重新预览。读取在独立工作线程进行，单次时限 8 秒。缺失索引返回 404，读取权限、目录、账号或版本不兼容返回 400，预览失效、锁冲突、超时或并发预览返回 409。

连接按工具、归一化后的目录和归属范围持久化。重启后沿用已保存的选择；发现候选、浏览会话和刷新已有会话不把连接升级成自动建卡授权。后台轮询为独立于 DSH 会话自动扫描的入口，因此关闭原生自动扫描不会关闭已经授权的外部自动更新或建卡。一次手动扫描也不会扩大授权。

备份保存连接、忽略项、`task.externalRefs`、`task.localFiles` 及已经选择的文本摘录。恢复时，仅当前看板和备份中均明确启用的同一连接保留对应自动开关；自动建卡时间边界取两者较晚者。同步错误、重试时间及预览句柄仅属于本次运行。

### GET /native-schedules

Owner-only, read-only, and not part of board polling, storage, or backup. No schedules are dispatched and no owner-only schedule files are read. Uses the optional native DSH `schedule.list({offset,limit})` and `schedule.history({id,limit})` services; hosts without the read method stay usable. The active timer, supported kinds, time zones, and retention belong to DSH. This endpoint never returns prompts, paths, schedule rules, or raw host exceptions.

- `?page=1`: at most 20 entries in host order, stable schedule ID, name, repeat indicator, active/paused/ended, next planned delivery (active only, max of scheduledAt and deliveryFloorEndsAt), latest acknowledged delivery timestamp, and optional `sessionBusy: true` only if the host confirms a reused delivery session's execution slot is held. Absence is **not** an outcome.
- `?id=<host schedule ID>`: up to 10 recent receipts, newest first, retaining message ID, destination session ID and acknowledged time. The key is **(schedule ID, message ID)** since a batch can share a message across schedules. Truncation/pruning is signaled by `limited`. No attempt to infer success, failure or human acceptance.
- `availability` distinguishes `ready` (including an empty list), `unavailable` (the host has no required service), `missing` (the requested schedule disappeared) and `error` (read failed or shape unrecognized). No scheduling metadata is written onto cards and no changes to `state.version`.

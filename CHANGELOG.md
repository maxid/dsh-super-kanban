# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

- 与其他任务看板共存（过渡，INT-101）：扫描前只读读取同 DSH home 的 dsh-taskboard 账本（schemaVersion 1）。`executions[].sessionId`、`claimedBy`、会话复用字段所指向的 DSH 会话默认不再自动建 Super Kanban 卡片（已有卡片保留）。账本缺失、损坏或版本未知时只告警、不阻断扫描；设置 `excludeTaskboardExecutions: false` 可恢复旧行为。统一账本（M2）落地后由统一任务核心接管这一去重职责。
- 与其他任务看板并存的入口与互链（INT-102）：Super Kanban 侧栏默认显示「任务总览」，可在偏好中关闭该项恢复「任务看板」；任务详情显示共享来源会话的 dsh-taskboard 执行任务只读链接（点击切换面板并选中该任务）；无匹配或读取失败不显示链接。

English. While both plugins coexist (transitional, INT-101), scans read the sibling dsh-taskboard ledger (schemaVersion 1, read-only) and skip automatic cards for its execution sessions (`executions[].sessionId`, `claimedBy` and session-reuse fields). Existing cards are kept. A missing, corrupt or unknown-version ledger warns and fails open; `excludeTaskboardExecutions: false` restores the old behaviour. The unified ledger (M2) will own this deduplication. Coexistence guide (transitional M1): https://github.com/maxid/dsh-kanban-master/blob/main/docs/COEXISTENCE.md Coexistence entry labels default Super Kanban to “Task overview” (toggleable in preferences), and the task drawer shows read-only links to dsh-taskboard tasks that share its DSH session; a missing match or failed lookup shows no link.

## [0.12.8] - 2026-12-20

- 增加 DSH 0.3.0-rc.3 与 0.3.0-rc.4 支持，宿主范围精确列出这两个预发布版。在 macOS 桌面包 0.3.0-rc.4 的隔离 Web profile 中验证插件加载、侧栏入口、读取看板、扫描真实会话日志、新建任务和打开详情。
- 看板内审批适配 DSH 0.3.0-rc.3 的阻塞问题超时：有自动拒绝期限时在拒绝按钮显示倒计时，鼠标移动、聚焦、按键或提交决定时通知宿主保留该请求，避免查看详情期间被自动拒绝。旧版宿主没有该期限时界面不变。

English. Support DSH 0.3.0-rc.3 and 0.3.0-rc.4, and follow the Host deadline on blocking questions: show its countdown on the in-board reject button and hold the request while the user is attending the card or settling a decision.

## [0.12.7] - 2026-12-14

- 本次从公开版 0.12.5 升级，包含未单独发布的 0.12.6 开发版改动。
- 任务详情增加「固定状态」，手动改列自动固定。解除保护不会立即重判。合并任务时保留目标卡自己的状态和进度锁。
- 仅讨论不推进任务，未验证或只完成阶段工作时保留未完成状态。模型建议和闲置天数不能独立证明完成。已固定完成的卡不再把新待办自动勾成已完成。
- 修复同名待办、长清单、空进度锁和模型跳过研判造成的错误进度。列表显示固定标识，窄屏优先显示任务标题，批量验收说明受限原因。
- 新要求到达后，旧清单标为历史，保留勾选但不代算新进度。初次浏览已连接的本地工具时，刷新尚未结束也可以按 Esc 退出。
- 重新研判和润色前核对接收模型。窗口之间的选择不一致时停止发送，保留草稿和调用额度。补充快聊对仅提供预备调用接口的宿主支持。
- 增加 DSH 0.3.0-rc.2 支持。方案审批按宿主实际选项提交，电脑操作区分本次会话和记住选择。重复调用编号不会沿用旧命令预览。
- 支持明文 v4 日志和 SQLite 第 3 版中未冷归档的会话，按会话核对版本和分支继承边界。跳过冷归档与冲突副本，避免旧研判覆盖新内容。
- 补查文件被等大小替换、SQLite 压缩事件不完整等情况。升级后首次扫描会重新核对旧版文件缓存。
- 跟随工作目录和执行主机切换，预览优先使用交付时的绝对路径。修复首轮序号为零、同轮追加要求、目标编辑与工具结果替换导致的进度误判。
- 补齐模型纠错所需的消息来源，隔离目录刷新、超时与语言选择。自动研判加强对认证头、Cookie、签名链接和嵌套凭据的遮盖。
- 重复使用工具编号时保留每次执行证据，自动研判仍按不同编号计数。修复 Windows 悬浮入口与标题栏重叠。

English. Lock a task's status, keep unfinished verification visible, and distinguish discussion from progress. Reviews and draft polishing check the selected model before sending. This release adds DSH 0.3.0-rc.2 support, request-specific approval previews, plain v4 logs and read-only SQLite schema 3 sessions. It also fixes duplicate checklist items, stale file reads, narrow layouts, execution host selection, model retries and credential masking.

## [0.12.5] - 2026-12-13

- 兼容 DSH 0.3.0-rc.1 的桌面文件接口，保留旧版打开和定位操作。
- 区分用户分支、回退和子代理，过滤分支继承的任务证据。
- 读取 DSH 目标的创建、变更和清除。目标受阻、轮次异常或输出截断时，不再用已完成的待办推断整个任务完成。
- Codex 主会话列表排除挂靠线程和后台审查。Claude Code 优先使用已核实目录中的手动改名。
- 自动研判遮盖常见凭据。模型切换时丢弃过时的目录响应，异常结束的输出不再写入看板。
- 新一轮未结束时，规则和模型摘要不再沿用上轮完成标记。异常助手消息不会中断后续解析。模型漏填状态时重新核对原生完成依据，保留人工锁定。
- 点击页头提醒只看逾期和今天到期的任务，保留当前搜索和项目范围。可直接改期并返回完整日程。
- 拆分外部索引适配器，统一发现、分页、刷新与自动建卡的来源校验。DSH 已迁移到 SQLite 的会话暂不解析，扫描会提示覆盖不完整。

English: This release supports DSH 0.3.0-rc.1 alongside the existing 0.2 line. It separates branch work from inherited evidence, checks native goals and unfinished turns before accepting model suggestions, improves local agent metadata matching and adds a filtered deadline view with quick rescheduling. DSH scans require v4 file logs and report partial coverage for SQLite migrations.

## [0.12.4] - 2026-12-11

### 修复

- Windows DSH 全页模式的任务详情按宿主标题栏实际高度让位，恢复「返回」「更多操作」及后续操作的点击；矮窗口的快聊、设置与任务操作菜单也让开标题栏，全屏与右侧停靠不重复留白。见 [#28](https://github.com/topmindspace/dsh-super-kanban/issues/28)。
- 自动进度区分原生待办快照缺失和完整清单；列表展示截断不再作为进度分母。保留手工锁定和人工验收，手动完成不会冒充验收。
- 备份恢复不会隐式重连外部来源、放宽 AI 额度或撤销本机排除；不含该卡的历史备份不会让已删除的自动卡重新出现。跨窗口版本冲突、任务替换和合并/删除回执不会把操作写到另一张卡。
- 重载后的看板不会使用旧模型目录；审批、续做草稿和右侧弹层按当前会话和实例处理。

### 新增与改进

- 列表的到期日视图可按 DSH 原生计划查看下一次安排、近期投递和原会话。与普通卡片到期日分开，不添加状态列、重复调度或用标题猜测归并。见 [#29](https://github.com/topmindspace/dsh-super-kanban/issues/29)。
- 项目概览和详情优先展示状态、真实进展、阻碍和下一步；来源控制与 AI 研判提示更明确。其他工具仍按明确授权的工具和目录读元数据，自动建卡、刷新可分别控制。
- 增加只读的 `./install.sh --check`，核对磁盘上的源码链接、启用状态和生成包；强化 CI、市场 pin 和实际 npm 打包清单的一致性检查。

English: This patch restores drawer and global overlay controls around the Windows DSH title bar, exposes upcoming native DSH schedules and recent deliveries separately from task deadlines, and improves progress evidence, human acceptance, backup consent, and cross-window writes. Source installations now have a read-only consistency check.

## [0.12.3] - 2026-12-11

- 修复 macOS DSH 桌面版的任务详情和悬浮看板按钮落入窗口拖拽区后无法点击的问题。浮层只在实际交互区域排除拖拽。见 [Issue #27](https://github.com/topmindspace/dsh-super-kanban/issues/27)。
- 任务详情可直接改状态、跳到首个未完成子任务，并从底栏恢复归档任务。深色主题的状态下拉沿用统一配色。待处理、看板和列表优先显示阻塞原因、可执行操作与有依据的进度。
- 简化看板和设置。窄屏保留文字新建入口，项目范围与时间范围独立切换。高级设置按需展开，保留数据发送、额度和保存反馈。
- 项目创建结果丢失时按原请求和原版本核对回执，避免备份恢复后补建旧项目。绑定会话时验证当前原生日志与缓存，按实际会话谱系归属跨目录子会话。
- 快速调整任务状态与归档共用写入保护。全局扫描失败或取消后遵守补扫间隔，迟到的侧栏导航结果不会覆盖当前目标。

**English.** Restore pointer access to the task drawer and floating board over macOS title bars. This patch puts status and checklist actions at the top of task details, preserves readable dark-theme selectors, simplifies settings, and hardens scan timing, project creation retries, and native session binding.

## [0.12.2] - 2026-12-10

- 任务菜单可确认归档任务及其 DSH 主会话。会话须已结束且没有其他任务关联。已归档的会话可从卡片核对、恢复并打开；普通归档、恢复及批量操作只改卡片。见 [Issue #26](https://github.com/topmindspace/dsh-super-kanban/issues/26)。
- 窄屏保留看板、待处理和项目三个入口。加载失败提供本地化提示，重试成功后键盘焦点回到看板。后台更新可从标题区查看变更记录。
- 置顶交付物和验收条件，收起续做草稿已有的用途与位置选项。项目概览展示优先任务和外部会话，可从关联结果打开任务。
- 新建任务、项目和便签重试时复用保存结果。跨窗口改动会挡住过期的拖动、批量编辑和归档确认。AI 扫描失败时可查看原因并重试，草稿与已完成结果会保留。
- 改善共享看板的存储冲突处理和本地安装脚本。插件继续支持 DSH 0.2，版本范围排除 0.3 的预发布版。
- 扫描取消后丢弃在途解压结果，等解压退出后回收线程，避免 Node 22 偶发崩溃。

**English.** Archive a task and its primary DSH session from one review, or restore and open an archived conversation from its card. This patch also improves narrow navigation, first-load recovery, delivery review, draft recovery, and concurrent edits. The host range excludes DSH 0.3 prereleases.

## [0.12.1] - 2026-12-09

### 修复与改进

- 首次打开时，加载占位随面板宽度切换。连接失败和响应缺少任务列表都会显示重试入口；刷新失败时保留最近一次有效数据。时间线日期随界面语言显示，并跳过无效时间。
- 编辑灵感便签时，退出前可保留或放弃草稿。任务、设置、续做与 AI 润色的在途操作，以及跨窗口编辑、验收与删除，按用户实际核对的版本处理。
- 列表、产出、待处理项和维护记录支持分页；在筛选视图创建任务后可定位新卡。已归档任务、项目目录选择、外部来源部分刷新和多任务关系恢复提供相应反馈。
- 会话读取和扫描减少重复 I/O。网页备份按同一大小上限导入与导出；AI 调用在派发前记录额度，服务重启后可核对用量。
- 在 Windows 恢复其他系统的备份后，可以按原路径断开本地工具连接，避免误操作当前盘符的同名目录。
- 采纳 [PR #25](https://github.com/topmindspace/dsh-super-kanban/pull/25) 中的 Playwright 1.65.2 更新。浏览器测试宿主继续使用 React / React DOM 18 的 UMD 构建。

**English.** The loading layout now follows the panel width. Failed or incomplete board reads can be retried, and a failed refresh keeps the last usable snapshot. Idea edits support explicit discard, timeline dates follow the interface language, and filtered views can locate newly created cards. This release also improves cross-window edits and approvals, paginated navigation, partial scans, backup recovery, and AI usage accounting.

## [0.12.0] - 2026-12-09

### 新增

- **多工具项目视图与本地来源预览**：项目卡自动标记同目录近 7 天有主会话的工具（支持 Codex、OpenCode 及实验性的 Claude Code、WorkBuddy、Antigravity，可在项目页关闭）。导入与管理连接支持多选目录合并，项目内可按时间合看已启用外部工具的近期动态，随时逐项暂停、按标题或 ID 搜索全部历史、从「已忽略」恢复，或一键建待办、关联已有任务（大项目超过 50 项时提供任务搜索）并附加文件凭据。
- **灵感便签**：全局看板与右侧看板支持点击灯泡或按 `I` 打开灵感便签，回车即存、可置顶/完成或一键转为任务（原文填入任务备注）。支持跨窗口并发编辑冲突对比、已删除便签另存新草稿、按清单版本批量清理已完成项，以及原位二次确认删除（不再弹出浏览器原生 `confirm` 弹窗）。
- **项目概览、历史与重置预览**：全局看板默认进入任务列并记住上次视图；项目卡和项目概览集中显示进展、DSH 实际研判结果与待处理原因；维护页支持「重置自动任务并重扫」前预览将重建的任务，并可浏览与恢复最近的本机恢复点。
- **独立演示页与 OpenMotion 产品片重制**：新增 `npm run build:demo` 与基于 OpenMotion（Hyperframes + GSAP）原生重制的 64 秒双语动态产品演示（突出初次打开自动研判上板、看板内知情审批、自动刷新落位、人工验收与多工具项目整合，配 120 BPM 卡点配乐、可选中英字幕与 8 章节键盘导航），彻底清理旧版 `super-kanban-launch.mp4` 预告片。

### 改进

- **架构与模块化拆分**：将前端拆分为 22 个职责清晰的子模块（经零依赖 `scripts/build-client.mjs` 装配为 `client.js`），将服务端核心拆出 `sse.mjs`、`ai-route.mjs`、`continue-prompt.mjs`、`task-merge.mjs`、`local-source-commands.mjs`、`scan-task-index.mjs`、`board-response.mjs`、`ideas.mjs`、`source-records.mjs` 等独立模块，保持零第三方运行时依赖。
- **续做草稿与搜索体验**：续做草稿按用途与放入位置组织；AI 润色先预览再采纳并支持撤销，超限或设置变更时自动中止并保留原稿。搜索支持任务 ID 与子任务并按快照复用搜索文本；空状态支持保留当前搜索与项目直达另一时间范围。
- **扫描调度与 AI 研判引擎**：扫描使用任务索引加速会话归属查询，保留当前轮次 AI 跳过结论；手动重判按实际读取轮次更新，同名 DSH 待办与手动记录优先于 AI 推断；输出截断时在单次预算内用精简格式重试并保留引文原字；AI 引文自动纠错编号；按每次尝试累计实际报告的 token；派发上下文仅选择一次且最多保留三张相关卡；设置首屏收敛常用项并按需展开额度、扫描范围与入口样式。
- **无障碍、窄屏布局与响应式加固**：窄屏项目视图不再隐藏视图切换器；看板增加 `overscroll-behavior-x: contain` 与中宽自适应列宽；审批提醒条消除嵌套按钮、弹窗统一使用 `React.useId()` 关联标签与 `inert` 隔离双模态；补齐 `prefers-reduced-motion`、`@media (hover: none)`、`@media (pointer: coarse)` 与 `forced-colors` 适配，并优化低对比度文本与英文翻译细节。
- **工程质量门禁**：加固 `validate.mjs`、`check-docs.mjs`、`check-version.mjs`、`check-privacy.mjs`、`build-client.mjs` 与 `build-market-index.mjs --check`，覆盖全部 25 个服务端模块、同文件锚点、双语文档互链与 `docs/index.html` 防版本硬编码检查。

### 修复

- **首次使用与筛选**：空看板集中提供扫描、手动建卡和连接本地工具。取消、失败或尚有会话待研判时，界面会显示对应状态。标签下拉列出所有可用标签，并随「含归档」选项更新。
- **模型切换与会话来源**：切换模型后，旧模型尚未应用的结果留待下一次扫描重新研判。用量统计合并流式响应和结束时返回的计数。暂停或断开本地工具后，在途刷新不能写回看板。Codex 优先按对话活动时间排序并过滤可识别的后台审查和子代理；Claude Code 补齐跨读取边界的日志行并优先采用显式标题。
- **iOS Safari**：悬浮待验收卡片恢复随内容定高。感谢 FuLuTang 的贡献。[PR #24](https://github.com/topmindspace/dsh-super-kanban/pull/24)
- **安全与数据一致性**：`POST /command` 与 `POST /backup` 强制校验 `application/json`；手动任务 ID 扩展为 16 位十六进制并判重；`task.delete` 级联清理反向任务关系并在 `task.restore` 时无损还原；`validateRelationGraph` 严格拦截未知关系类型、自引用、悬空目标与环路；`task.move`、抽屉置顶/归档/删除/解锁/子任务操作与关系编辑补齐修订冲突检查（`expectedUpdatedAt` / 409）。
- **并发与边界竞态**：修复 `TaskDrawer` 首次挂载 `initialEditing` 被误清空、304 条件响应弹回乐观拖拽、`LocalSourcesDialog` 扫描读取旧筛选闭包、SSE 切回可见未重建关闭连接、`openResource` 未拦截 `..` 路径穿越等问题；备份预览切换文件或并发变更时强制清除旧确认并刷新预览；会话轮次「标记已查看」与整卡人工验收相互隔离，未完成子任务阻断提前验收；快聊按用户语言回答并按原语言润色，附带任务参考作为独立内容块发送。
- **Summary (EN)**: Added multi-tool project previews (Codex, OpenCode, and experimental Claude Code / WorkBuddy / Antigravity adapters), the cross-window conflict-safe idea pad with in-place delete confirmation, workspace scan summaries, backup preview diffs, and the standalone demo builder (`npm run build:demo`). Modularized both client (`client/`) and server (`server/`) without adding runtime dependencies, hardened JSON content-type checks, optimistic locking, relation graph validation, cascade delete/restore, accessibility, narrow-screen layouts, and CI/doc/market-index gates, and removed the legacy launch trailer. A bilingual empty board guides first use, and the tag picker includes all available tags. Model changes discard stale scan results, paused or disconnected sources cannot write back, and iOS Safari floating review cards now size to their content.

## [0.11.1] - 2026-11-26

### 修复与改进

- 取消扫描或重启后，增量扫描会继续更新已读取但尚未应用的近期会话。补齐已有 AI 结论的会话在预算不足或失败冷却结束后的增量研判重试。
- 会话目录读取不全时保留已有索引，异常投影、重复会话和过大的日志各自处理。无法读取的主状态文件及新版看板数据保持只读，避免启动或退出时覆盖。
- 看板首次加载超时可重试，实时连接不可用时继续轮询。顶部显示取消进度、首次和全量扫描结论、空结果及失败状态，可按原范围重试。
- 全局看板在 700px 以下切换为单列。安装和卸载脚本原子更新 profile 清单，避免写入中断造成损坏。
- Incremental scans resume pending card updates after cancellation or restart and retry eligible AI work. Discovery retains the existing index when directories are unavailable, and unreadable or newer board files are protected from overwrite. The board now recovers from stalled state requests and shows scan outcomes and retry actions in place.

## [0.11.0] - 2026-11-26

### 新增

- **看板内知情审批**：支持在全局看板、右侧看板、任务详情抽屉、悬浮看板与悬浮入口直接处理 DSH 会话的待审批请求，不再必须「点卡片 → 打开会话 → 在会话中审批」：
  - **工具权限审批**：通过 DSH 原生 `useSessionStatus` 交互载体直接「允许一次」或「拒绝」，并新增 Host 侧只读接口 `GET /super-kanban/api/session/:id/tool-call`（内存实时 `tool/call` LRU 缓存优先、日志回退）展示待执行的完整命令、工作目录、工具说明、越权理由与高权限级别警示（如 `require_escalated` / `danger-full-access`），支持命令复制与详情未命中时「重试读取」，杜绝盲批；
  - **方案审阅与应用授权**：支持在看板内展开完整 Markdown 方案正文后一键「批准方案」，并支持 CUA 应用/系统授权（保持最小权限「允许」为主按钮，「始终允许」为次级选项并附风险提示）；普通提问展示问题摘要并保留一键「打开会话」；
  - **全形态触达与连续审核**：全局/右侧看板顶部实时提醒条、「待处理」视图与悬浮面板未建卡活跃会话置顶区块、任务卡底部「审批」按钮与右键菜单「处理待审批请求」、悬浮入口各样式（角标/胶囊/状态条）及上方后台待审批提醒卡，支持轻量审批队列弹窗按 `1 / N` 连续审核（`Esc` 仅关闭弹窗不误拒，提交后即时锁定防重并自动归还焦点），并在旧版 DSH 上自动平滑降级为「打开会话」。
- **In-board informed approvals**: handle DSH pending approvals, plan reviews, and application authorization prompts directly across the full-page board, sidebar, task drawer, floating board, and floating launcher without switching away to the session. A new read-only owner-authenticated host endpoint `GET /super-kanban/api/session/:id/tool-call` (backed by a bounded pre-clipped live `tool/call` cache with session-log fallback) surfaces the exact command, working directory, justification, and elevated sandbox warnings with retry support before deciding, keeping least-privilege Allow as the primary action and graceful fallback on older DSH versions.

### 修复与改进

- 修复深色主题下看板内原生下拉展开后选项列表被画成白底、选项文字难以辨认的问题：选项浮层由 UA 以白色底座绘制，再叠加 select 自身的 `background-color`，此前 `transparent` 与半透明的悬停底色会把整个列表冲成白色。现在下拉展开时改用不透明的 `--sk-surface` 底色，并将 `.sk-select` 与筛选栏下拉的悬停背景改为基于 `--sk-surface` 混合的不透明等价色，兼顾不支持 `:open` 伪类的旧版浏览器内核，并补齐自动化 CSS 回归测试。
- 全面代码与体验加固：实时 `tool/call` 缓存改为写入前即刻裁剪并兼容 `workdir`/`working_directory` 与不可序列化对象兜底，避免大文件写入参数占用内存；修复悬浮面板展开时底部状态提示重复渲染问题；增强弹窗关闭焦点兜底归还、浅深色警示文本对比度与窄右侧栏审批条排版；修正多处英文翻译空格与按钮文案歧义。
- Fixed white option lists when a native `<select>` opens in dark themes (opaque `--sk-surface` on `:open` plus opaque hover surface blends for older engines without `:open`), clipped live `tool/call` payloads before caching, fixed duplicate floating status banners when the floating panel is open, improved dialog focus restoration and warning contrast, and polished English copy and tests.

感谢 [@cinvymoe](https://github.com/cinvymoe) 深入定位并修复深色主题原生下拉白底问题（[#20](https://github.com/topmindspace/dsh-super-kanban/issues/20)、[#21](https://github.com/topmindspace/dsh-super-kanban/pull/21)），以及 [@FantDing](https://github.com/FantDing) 提出看板审批功能建议（[#22](https://github.com/topmindspace/dsh-super-kanban/issues/22)）。

## [0.10.8] - 2026-11-24

### 修复与改进

- 修复在 DeepSeek Harness `v0.2.3-alpha.2` 及更高桌面版本中打开看板时报 `看板加载失败 · unauthorized` 的问题：路由显式声明 `auth: "required"` 并优先校验 `WebServer` 传入的 `owner` `PeerScope`（非 `owner` 或已中止连接严格拦截且绝不回退），同时在旧版 DSH（`0.2.1-rc.5`–`0.2.2-rc.5`）无缝回退 `connection.admit(req)`，并在认证错误响应中附带双语可读提示与 `Cache-Control: no-store` 安全响应头。
- 修复英文界面下任务详情「重新研判」遇到并发冲突（`busy`）时未能识别结构化错误码的问题，并修正两处英文翻译重复词条。
- 改进无障碍与视觉细节：任务详情子任务删除按钮在键盘聚焦与触控设备上保持可见，减弱动态效果（`prefers-reduced-motion`）扩展覆盖悬浮看板、快聊浮层与会话页头，统一看板输入框焦点样式与深色模式原生下拉选项对比度，并为 GitHub Pages 落地页补齐截图固有尺寸与跳过导航链接。
- 补齐 `scripts/validate.mjs` 对全部服务端模块、语言包、插件详情文档与测试套件的强校验，同步更新架构、接口契约与排障文档。
- Fixed `unauthorized` board load failures on DeepSeek Harness `v0.2.3-alpha.2+` desktop by validating the `WebServer`-supplied `owner` `PeerScope` directly (while preserving `connection.admit(req)` fallback for DSH `< 0.2.3` and localized `no-store` error messages), fixed `task.analyze` busy error handling in English UI, improved keyboard focus/reduced-motion/dark-select/landing-page accessibility, and aligned repository validation and troubleshooting docs.

感谢 [@huangbaba1992](https://github.com/huangbaba1992) 反馈 DSH `v0.2.3-alpha.2` 认证兼容问题（[#19](https://github.com/topmindspace/dsh-super-kanban/issues/19)）。

## [0.10.7] - 2026-11-23

### 修复与改进

- 多会话任务的陈旧待处理自动收敛现会检查全部关联会话（含辅助会话）的实时活跃态并取最新活跃时间，辅助会话仍在运行时不会误将旧卡移出待处理。
- 维护页「重置自动任务并重扫」的默认天数在设置变更后自动跟随最新的活跃周期（二次确认期间保持已选天数不变）。
- 同步更新日常使用文档与接口契约（默认 7 天活跃周期、`completionBasis: "history_completed"` 与批量确认/重置重扫说明）。
- Hardened stale-review cleanup for multi-session cards so active supporting sessions are respected, synced the Maintenance reset window with updated settings, and aligned workflow/contract documentation.

## [0.10.6] - 2026-11-23

### 修复

- 首次扫描与历史回填不再把多日沉寂的旧会话堆满「待处理」与「待验收」。全新安装的默认活跃周期缩短为 7 天（设置补充 3 天档位，已有用户的活跃周期保留不变）；扩大周期或全量扫描纳入超过 7 天无活动的旧会话时，正常结束且由 AI 判定已完成的会话归入「已完成」（`history_completed`），其余沉寂旧会话归入「待办」并清空 `review` / `interrupted` / `waiting_user` 提醒；旧会话若产生新轮次则立即恢复活跃。升级后的扫描会自动清理存量未编辑自动卡上的陈旧待处理提示，不改动人工编辑、置顶、锁定或带验收条件的卡片。
- 插件自己的后台维护会话不再变成任务卡。dsh-mnemon 的空闲审查从 v0.5.48 起改为独立顶层会话（`origin` 为 `main`、`delegationDepth` 为 0），看板原先只按「不是子代理」过滤，于是每次维护都会长出一张 `Mnemon · Idle review` 卡，AI 还会把审查里读到的检查点当成真实任务、在旁边建出重复卡。现在会话解析识别插件写在委托提示开头的标记（`[dsh-mnemon:delegated review]`），这类会话既不建卡也不参与证据归集；标记只认首个助手回复之前出现的，因此你在对话里引用同样的文字不会被误判。
- 已经建出来的维护卡在下次扫描时自动收尾：没有动过的删除（写入 `recovery`，可用「恢复」撤销），你改过状态或锁定过字段的只归档、不删。

### 改进

- 扫描进度在 AI 研判阶段实时显示当日预算用量（`AI 研判 N/M（今日预算 U/L）`），扫描过程对预算消耗更透明。
- 「待处理」视图在存在多项待确认卡片时提供「批量整理」入口，「列表」视图新增「仅显示待确认」快捷筛选与一键「确认完成」批量操作（`task.batch` 支持 `accept: true`）。
- 「维护 → 扫描与存储」新增「重置自动任务并重扫」（`board.reset`），可选择 3 / 7 / 14 / 30 天等窗口清空自动卡片并重扫，自动保存恢复点并保留手动任务、自建项目、忽略清单与当日 AI 预算。
- Historical backfill no longer floods Needs attention with stale review cards: fresh installs now default to a 7-day activity window (with a 3-day option), sessions inactive for over 7 days settle out of review/interrupted/waiting_user attention (AI-completed historical sessions settle as done, others as backlog, and upgrade scans clean up legacy untouched auto cards), AI scan progress displays live daily budget usage, list view adds an awaiting-review filter and bulk confirm-done action, and Maintenance adds a safe reset-auto-tasks-and-rescan action.
- A plugin's own background maintenance session no longer becomes a task card. Since dsh-mnemon v0.5.48 its idle review runs as an ordinary top-level session, so the board's "not a subagent" filter no longer recognised it and added a card per pass. Cards built that way are retired on the next scan.

感谢 [@huangbaba1992](https://github.com/huangbaba1992) 详细反馈首次扫描历史回填问题（[#18](https://github.com/topmindspace/dsh-super-kanban/issues/18)）。

## [0.10.5] - 2026-11-17

- 看板显示分阶段扫描进度，首次或全量扫描后可直接进入列表整理。
- 列表支持批量改状态、归档、恢复和筛选已有闲聊卡片。纯寒暄会话跳过自动建卡，有实质回复、图片或工作记录的会话仍会处理。
- 任务详情可按任务、会话和工作区搜索合并来源。其他来源会话的证据和产出随任务归集，后续扫描继续更新同一张卡。
- 产出页支持按文件扩展名筛选，也可查看无扩展名的文件。
- See scan progress, organize tasks in bulk, merge related sessions into one task, and filter artifacts by file extension. Automatic task creation skips small talk and keeps sessions with work signals.

## [0.10.4] - 2026-11-17

- 插件管理页和市场介绍跟随 DSH 切换中英文，npm 简介同时提供两种语言。
- 切换语言后立即刷新看板数据和本轮扫描提示，避免旧请求覆盖新语言的内容。
- Plugin introductions follow the DSH language, with a bilingual npm summary.
- Switching languages refreshes board data and current scan messages and discards stale responses.

## [0.10.3] - 2026-11-17

### 改进

- 更新 DSH 插件管理页和市场的 Super Kanban 图标。新版以蓝绿三列卡片呈现看板，适配浅色和深色主题。

## [0.10.2] - 2026-11-15

### 新增

- 英文界面和共享文案目录。界面跟随 DSH 语言：中文，或尚未选择语言时，服务端生成的说明和标签仍为中文；明确选择英文或其他语言时使用英文。可选的本机旧文案投影只用于显示和续做草稿，不改已保存的任务、证据、路径和标识符。

### 改进

- CI 在 Windows 上用 Node.js 22.19 和 24 运行离线检查（测试、仓库校验、隐私、文档、版本和打包演练）。这不表示 Windows 桌面界面已经逐一验证。

### 修复

- 自动任务标题跟随来源会话的最新标题：解析时优先采用日志里的 `session/title` 事件，投影缓存中的早期占位（「会话 + id 后六位」）只作兜底；扫描在会话改名后刷新尚未被用户改过的自动任务标题，导出和任务卡同步更新。用户编辑过的标题、手动任务的标题，以及多会话任务上非主会话的改名，都不会覆盖任务标题。升级后首次增量扫描会重新解析一次旧缓存，不必等会话文件再变化或做全量扫描。

感谢 [@mufanmu](https://github.com/mufanmu) 定位标题问题，[@tangyixiao](https://github.com/tangyixiao) 补上 Windows 离线 CI，[@evgyur](https://github.com/evgyur) 贡献英文界面。

## [0.10.1] - 2026-11-13

### 新增

- 悬浮入口上方新增待审批卡片条。会话一轮结束（`turn/end`）后，任务卡立刻钉在入口上方，不依赖扫描是否开启或正忙；点卡片本体直接回到对应会话，悬停出现的绿色对号才通过 `task.accept` 把它确认到「已完成」。不点就一直保留，刷新或重启后仍在。卡片左侧是工作区首字的彩色圆标（按工作区 id 固定取色，超出后循环），右侧是会话标题（取侧栏展示标题，缺失时回退任务标题），下面一行是工作区/目录名和相对时间；标题放不下时悬停横向滚动，两侧淡出。正在运行、等待回答、或用户当前打开的那条会话会先收起，切走或闲下来再回来，直到点对号；当前会话的卡收起后，入口上方保留一颗悬浮对号，在会话里也能直接完成验收。默认显示三张，其余折叠为「还有 N 项」，展开悬浮面板时整条让位。

### 改进

- 扫描按会话记录已处理到的 `turn/end` 序号（`state.reviewSeen`，上限 500 个会话）：安装时只播种账本，历史会话不会一次性堆满待审批条，此后每个新轮次只弹一次。验收、手动改状态、拖到完成或忽略来源会话都会清空 `review`。

### 修复

- 实时 `turn/end` 尚未带上序号（`review.seq` 为 0）时，若用户先点对号验收，结算扫描只会补记账本，不会把同一轮再钉回待审批条；若在扫描前同一会话又结束了新轮次，仍会钉一张新卡。尚未看到该轮的提前扫描（日志还停在更早的序号）不会把清除标记吃掉。
- 忽略来源会话时把该轮记入 `reviewSeen`，取消忽略后再扫描不会把已清除的卡片重新挂上。
- 待审批卡片只在它自己的会话正在运行或等待回答时收起；同一任务上其他关联会话的活动不再把它藏起来，条上的对号也仍可点。

感谢 [@mufanmu](https://github.com/mufanmu) 贡献待审批卡片条。

## [0.10.0] - 2026-11-13

### 新增

- 悬浮入口默认在会话界面常驻。可以拖动调整位置，右键菜单可展开悬浮看板、切换到其他形态、打开快聊或隐藏入口，隐藏后可撤销。
- 悬浮看板的面板更大，可放大和固定。面板包含待验收、待处理、运行中和最近四个类别，支持搜索，底部可随手记一条待办。
- 快聊新增写提示词、解释、总结和润色模式。回答按 Markdown 显示，可放入当前会话的输入框、存为任务或重新生成。任务详情可「就此任务快聊」，把任务摘要作为参考资料。
- 快聊可从悬浮看板、悬浮入口菜单和会话页头菜单打开。记录在当前窗口内保留，刷新窗口或开始新对话时清空。

### 改进

- 全局、右侧和悬浮三种形态同一时刻只显示一种。打开悬浮看板会回到会话并关闭右侧的看板标签页，打开全局或右侧看板会收起悬浮面板。全局或右侧看板显示时，悬浮入口暂时让位。
- 会话页头入口改为图标加菜单，看板工具栏用三个图标切换形态。设置分为三组，「显示与入口」排在最前。
- 卡片、列表和任务详情用「工作区 › 项目」显示任务归属。「项目」页说明工作区、自建项目、任务和会话的关系。
- 快聊用 Enter 发送，Shift + Enter 换行。单次回答限时 60 秒，输出上限提高到 2,000 tokens。重新生成成功后才替换原回答。
- 浮层和快聊使用与看板一致的细滚动条，输入框不再出现双重焦点框。
- 更新 README 封面、悬浮看板和快聊截图，文档补充核心概念、三种形态和快聊工作流。

### 修复

- Windows 上产物、写入重叠和研判摘要里的相对路径统一使用 `/`。
- 浮层渲染出错时静默退出，不再出现覆盖整个窗口的错误页。
- 输入法组词时按 Enter 不再触发发送或提交。
- 快聊回答过程中点「新对话」不会再把中断的回答写回记录；重试成功后清空已发送的输入。
- DSH 收起右侧栏后，悬浮入口会重新出现。

## [0.9.0] - 2026-11-12

### 新增

- 会话页头和看板工具栏可切换全局、右侧和悬浮三种形态。常驻悬浮入口可选择左右位置、圆形角标／胶囊／状态条、摘要类别和空闲隐藏。新待验收任务到达时，入口给出轻提示。
- 悬浮摘要集中显示待验收、待处理和运行中的任务。可以查看交付物、打开准确的来源会话、就地确认验收，或编辑草稿继续工作。多条待审批或待回答会话各有独立入口。
- 项目视图自动显示工作区项目，并支持跨工作区的自建项目。每个项目可直接打开看板、日程和时间线。时间线按本地日期汇总任务变更、会话证据和交付，并合并重复来源。

### 改进

- 近期视图和增量扫描共用滚动活跃周期，默认 30 天。旧任务保留在历史视图，手动、置顶、运行中、待会话交互和未完成的排期任务继续可见。会话产生新活动后自动回到范围内，也可按需扫描全部历史。
- AI 研判保留已关联任务作为上下文，其他候选按同工作区的会话活动时间优先，减少陈旧任务干扰。全局、右侧和悬浮形态共用刷新连接，修改后同步刷新并丢弃过期响应。
- 补齐日常工作流、升级路径、扫描与验收说明，并同步中英文 README、插件市场页面和接口契约。

## [0.8.0] - 2026-11-11

### 新增

- 工具栏显示当前模型。可从工具栏、快聊或设置切换模型，也可跟随 DSH 默认。扫描、重新研判、润色和快聊共用这份选择。
- 快聊支持连续追问、逐条复制和清空问答。翻译独立处理当前原文。换模型后从新一轮开始记忆，已有回答仍可查看。

### 优化与修复

- 快聊显示实际应答的模型，停止或失败时保留草稿和已收到的回答。模型目录支持手动刷新，选择失败会在弹窗中提示。
- DSH 未设置默认模型时，扫描使用本地规则，快聊提示配置模型。已选模型不可用时保留选择并提示处理。
- 更新安装、接口、隐私和排障指南，移除过时的设置布局、重复示例和历史验收说明。

## [0.7.0] - 2026-11-11

### 新增

- 项目可跨 DSH 工作区。支持项目和任务备注、到期日、批量归属、按工作区自动归入未来任务，以及项目归档与恢复。
- 日程按到期时间整理未完成的任务。从项目卡可进入该项目的日程，任务详情可直接编辑备注和到期日。
- 快聊用 DSH 默认模型流式回答短问答或翻译，支持停止和复制。

### 优化与修复

- 全页与右栏使用 DSH 原生实时状态，提供运行提示和筛选。开启自动扫描后，会话轮次结束可提前触发增量更新。
- 保存后丢弃迟到的旧读取。跨窗口编辑时自动合并不同字段的改动，同一字段冲突时保留草稿供用户确认。
- 扫描可提前取消，迟到的研判结果遵守任务删除和会话排除设置。模型超时后释放扫描，失败请求计入当日研判预算。
- 整板恢复保留仍有效的合并撤销，并校验项目引用。恢复较早的备份会保留当日已消耗的预算。

## [0.6.1] - 2026-11-10

### 新增

- 任务卡和任务列表支持右键快捷操作。产物可复制文件名和路径，并通过 DSH 预览、用默认应用打开或在文件管理器中定位。
- 长列每页显示 30 张卡，可在列底翻页。「已完成」列支持折叠，折叠时仍显示计数并接受拖入。

### 优化与修复

- 页头收为两行，视图和筛选共用工具栏，完整扫描结果移到扫描按钮提示。
- 修复长列被撑高而无法滚动、矮窗口和窄侧栏的抽屉底栏菜单被裁切。归档成功后自动关闭详情。
- 菜单共用方向键导航和焦点恢复。修复宽屏工作区下拉被隐藏、跨会话产物预览落到错误侧栏，以及外部文本拖入看板可能触发换列的问题。

## [0.6.0] - 2026-11-10

### 新增

- **待处理**汇总同一任务下等待审批、回答或审阅的 DSH 会话，直接打开对应来源。新增列表、层级、产出和维护视图，侧栏支持当前会话范围。
- **任务概览**集中展示目标、验收条件、当前阻塞与主交付物。人工验收记录完成依据，活动与证据可按来源会话筛选。
- **续做草稿**包含验收条件、关键决策、未完成项与产物，支持放入关联会话或新会话。确认放入后记录新会话关联。
- 两个运行中的会话近期在同一 Git 工作树成功写入同一文件时提示可能同时修改。
- 增加任务依赖、显式关联与合并、问题管理、批量操作、置顶、回收站和备份恢复。

### 修复

- 保存失败时回滚内存修改，编辑与验收检查任务版本。普通轮次结束需补充完成依据，相似标题仅提示用户检查，手动子任务独立保留。
- 备份恢复校验预览的文件内容与看板版本。删除共享会话的一张卡时，其他卡继续扫描。
- 全页预览先定位产物来源会话，窄屏保留任务操作和单列看板。

## [0.5.2] - 2026-11-08

Documentation-only patch release: no runtime code changes. It publishes the
rewritten user documentation to the npm package page and keeps the repository
docs/market landing page in sync.

### Changed

- **User-first README** (Chinese and English): a 30-second overview, typical
  usage scenarios, result-first feature highlights, performance and limits, a
  user-readable version policy, a documentation map, and copy-paste
  **exact-version install examples** for the plugin market version list, npm
  (`dsh-super-kanban@0.5.2`), a Git tag (`git checkout v0.5.2`) and local
  source installs (with the `bash`/`python3` prerequisite called out).
- **Install guide**: every install path now has an exact-version example,
  positive/negative SemVer examples for the cross-minor trap, a corrected
  source-change behaviour note (client refresh vs host profile reload), and a
  stable heading anchor for the local-directory section.
- **Market landing page**: feature cards, all three install paths (including
  exact-version selection), first-run steps, two screenshots, compatibility
  line, FAQ and the data/privacy note now live on GitHub Pages as well.
- **Cross-document consistency**: release links point at tag trees (they
  survive Release pruning), the changelog maintenance notes were deduplicated,
  SECURITY's supported-version policy was aligned with the README, the MARKET
  release flow was clarified, ARCHITECTURE documents the parsed-session LRU and
  the lightweight polling signature, and CONTRIBUTING's test command was fixed.
- Repository maintenance: `main` now requires a pull request with one
  approving review in addition to the passing CI checks (maintainers can still
  bypass for release commits); GitHub Releases are pruned to the newest three
  after every release, while tags and commits are retained so historical
  version pins and changelog tag links keep working. Older changelog entries
  (0.3.0/0.4.0) link to their tag trees instead of pruned release pages.
- `check-docs` now follows GitHub's real heading-slug rules (each space becomes
  one hyphen), so multi-space anchors are validated instead of silently
  passing.

## [0.5.1] - 2026-11-08

Patch release focused on performance, editor consistency and maintenance after
the v0.5.0 release review.

### Changed

- **Faster session parsing**: the host now keeps a bounded LRU (6 entries) of
  parsed session logs, keyed by file signature plus a metadata fingerprint.
  Repeated reads from the session drawer polling, “重新研判” and todo import
  skip decompression/re-parsing, while changed files or metadata still force a
  fresh parse. Failures are never cached.
- **Lighter board polling**: the browser half now compares a compact state
  signature (task id/updatedAt/status/archived plus scan/settings/usage/stats/
  activity/workspaces) instead of stringifying the complete `/state` payload on
  every 4s/1.2s poll; large boards no longer pay the evidence-array serialization
  cost on each tick.
- **Auto-card identity is kept on no-op edits**: `task.update` only turns an
  `auto` card into `auto+edited` when a field or lock actually changed, and
  `task.move` only does so on a real column change, so duplicate-card merging
  and “untouched auto card” semantics stay consistent.
- **Safer uninstall**: the uninstall helper now removes only the plugin’s
  dependency and bundle entry from the DSH profile instead of restoring the
  whole pre-install profile backup, preserving other plugins and profile edits
  made after installation. `install.sh` still records a first-install backup,
  now documented as a snapshot only (never auto-restored).
- **Third-party privacy hint uses an official-route whitelist**
  (`deepseek-account` / `deepseek-official`); custom providers named
  `deepseek-*` now correctly show the “digest will be sent to this provider”
  notice.
- Narrow-sidebar status tabs now expose `aria-controls`/`tabpanel` wiring for
  assistive technology.
- Documentation: version examples updated to 0.5.1, the `main` branch protection
  and release flow documented, and the targeted uninstall behaviour described in
  INSTALL/CONTRIBUTING/DEVELOPMENT.

## [0.5.0] - 2026-11-08

### Added

- **AI analysis through the DSH native model service**: analysis requests now go
  through DSH's `llm` service instead of the plugin's built-in DeepSeek API
  client. Model catalogue, default model, third-party providers and credentials
  are all managed by DSH; the plugin no longer reads `.credentials.yaml` or
  hard-codes a model endpoint, and old DSH builds without the service fall back
  to the rules engine with an explicit scan message.
- **AI model selection**: new board settings `aiProvider`/`aiModel` (empty =
  follow the DSH default model, which is a live reference), an “AI 研判模型”
  block in the settings dialog with a native grouped select and a refresh
  button, and support for models configured in **DSH Settings → Models**
  (catalogue providers or custom OpenAI/Anthropic-compatible endpoints), which
  become selectable without restarting the board.
- **Model catalogue endpoint** `GET /super-kanban/api/ai/models` (flat
  `{ok, catalogAvailable, default, providers, models, failures, fetchedAt}`,
  owner-only, 30s host cache, per-provider failure isolation) and
  `task.ai.provider` for the drawer (“provider / model”; rules results now carry
  `model:""`, `provider:null`).
- **Automatic AI budget**: new `settings.aiBudgetMode` (`"auto"` default =
  min(sessions due this scan, daily remainder) or `"fixed"`); the per-scan limit
  `maxAiCallsPerScan` can now be set up to **150** (5–150, fixed mode only), the
  daily limit stays 150 budget units, and a 10-minute AI-phase wall clock plus a
  5-minute per-session failure cooldown keep long scans bounded.
- **Budget observability and continuation**: new optional scan fields
  `aiDue/aiBudget/aiAttempts/aiPending/aiDeferredReason`; scans prioritise
  never-analysed sessions, then changed, then most recently active; messages
  such as “剩余 N 个会话下次扫描继续” / “今日 AI 预算已用完（150/150）· 剩余 N 个会话明日继续”
  explain deferred work, and the settings page shows used/limit/remaining,
  tokens and the last scan.

- **Task-level AI review and re-analysis**: the drawer shows an “AI 研判 / 规则推断”
  block (engine, model, confidence, last-analysis time, one-line reason) and a
  “重新研判” action in the ⋯ menu that reruns `task.analyze` for a single card.
  “可能已过期” appears only when the source session has activity newer than the
  analysis; re-analysis reports engine/calls/tokens in a toast.
- **Persistent scan outcome** in the board header: the last-scan line keeps the
  host message (sessions processed, AI calls/tokens, “本次无 AI 调用”, budget
  fallback, cancellation, failure + retry), and the scan button reads
  “扫描（仅规则）” when AI is disabled.
- **Accessibility and keyboard support**: dialogs/drawer use `role="dialog"` +
  `aria-modal` + `aria-labelledby` with a focus trap and focus restore; cards are
  keyboard-openable with visible focus rings; icon-only buttons have
  `aria-label`s; subtask rows are real toggle + delete buttons; toasts and scan
  state are announced via `aria-live`; Esc closes the topmost layer.
- **Board and drawer usability**: backlog/archived counts in the summary (zero
  values hidden), expand-all for issues/next steps, draft edits survive
  background polls (with a quiet “后台已更新” note), the continue prompt keeps
  user edits when the target changes, search covers goal/key facts/issues/next
  steps, completed cards no longer draw the coloured progress line, archived
  cards get a “已归档” marker, and the right-sidebar workspace filter stays
  visible at every width.
- **Backend**: new test-covered modules `server/auth.mjs`, `server/http.mjs` and
  `server/titles.mjs`; the host test suite grew from 55 to 177 tests
  (`sessions`, `service`, `store-robustness`, `http`, `auth`, `titles`,
  `host-entry`, `analyzer-llm`); `server/sessions.mjs` now parses session-event
  payloads from `event.data` (lineage/cwd had silently fallen back to the
  projection cache).
- **CI/CD**: `scripts/check-docs.mjs` and `scripts/check-version.mjs` with
  `npm run check` / `check:docs` / `check:version` aggregates wired into CI and
  the release workflow; non-blocking coverage report; stricter `npm pack`
  contents assertions; Dependabot for GitHub Actions.
- Maintainer documentation for the git-ignored `dev/` and
  `internal/docs-internal/` trees, plus reproducible dev scripts.

### Changed

- **AI budget default behaviour change**: upgrading from 0.4.x switches the AI
  budget from a fixed 40 calls to “auto” (up to the daily remainder). The daily
  limit (150), the local-day rollover and the rules-engine fallback are
  unchanged; pick “固定 40 次” in settings to restore the old behaviour.
- **Analysis results record the provider**: the drawer shows provider / model
  for new analyses; `task.ai.model` is empty and `task.ai.provider` is `null`
  for rules results (the rules engine no longer copies the deprecated
  `settings.model`). Existing tasks are not rewritten and keep rendering with
  the model they show today.
- **Old clients stay compatible**: a `settings.update` whose patch contains
  only the budget keys (`maxAiCallsPerScan`/`dailyAiCallLimit`, no
  `aiBudgetMode`) is treated as `"fixed"` for that update; a legacy page saving
  its full settings form no longer silently switches an auto budget to fixed.
  Loading an old `state.json` still defaults to `"auto"`.
- `settings.model` is deprecated and no longer used for analysis; it is kept
  only for old-state / old-client compatibility and will be removed in v0.6.
- README (zh/en), SECURITY, CONTRACT, ARCHITECTURE, DESIGN, INSTALL, MARKET and
  TROUBLESHOOTING now describe the DSH-native model path, third-party data
  recipients, the new budget semantics and the 0.5 upgrade notes.
- Text limits are now a single source of truth (`TEXT_LIMITS` in
  `server/store.mjs`): title 80, goal 280, tags 4×12, subtasks 12×60,
  issues/next steps 5×160, milestones 20×120, key facts 6×60, evidence 8
  (text 200 / quote 160), artifact name 80; client forms use the same maxima so
  edits are no longer silently truncated.
- Evidence/issue/key-fact/subtask/milestone `seq` may be `null` when a citation
  cannot be resolved against the session timeline (never a misleading `#0`); the
  UI hides unresolved `#N` badges.
- “今日” AI usage and the daily budget roll over at the user’s local midnight
  instead of UTC.
- AI/rules “done” is kept as `in_progress` (with a history note) while unfinished
  manual or locked subtasks remain; locked status always wins; generated
  subtasks still auto-close on done.
- HTTP edge validation: malformed command bodies, unknown/prototype-inherited
  ops, malformed session ids and oversized bodies now return 400 instead of 500;
  routes and successful response shapes are unchanged.
- README.zh/README.en, INSTALL, CONTRACT, DESIGN, ARCHITECTURE, DEVELOPMENT,
  TROUBLESHOOTING and the market landing page were re-checked against the code
  (export filenames, `/ping`, `/session` limits, `TEXT_LIMITS`, nullable `seq`,
  trust rule, local-day budget, the real re-analysis path, and an explicit
  roadmap for features that are not available yet). `docs/screenshots/*.png`
  were regenerated from the synthetic demo dataset and pass the demo privacy
  audit (no forbidden strings in visible text).

### Fixed

- The budget-exhausted scan message no longer reports pre-scan “used/limit”
  numbers (it could show e.g. 23/24 while the scan had actually used 24/24);
  all counters in the scan message are now post-scan.
- A failed analysis no longer leaves the session to be retried on every scan:
  failures write `llmError`/`aiErrorAt` and honour the 5-minute cooldown, while
  a cancelled scan no longer records a failure.
- `task.analyze` now counts analyses that decide “no card needed” (ignore/empty)
  against the budget and reports the consumption honestly.
- The “budget used up” flag is now set for mixed success/failure batches too, so
  the scan message no longer silently omits that the budget ran out.
- Clicking “锁定字段” in the task drawer no longer throws (`EDITABLE_FIELDS` was
  referenced but never defined).
- Scan finalization can no longer leave the scan mutex locked (and emit an
  unhandled rejection) when the host logger or persistence throws.
- Corrupt/partially written session logs no longer force a full re-parse on
  every scan; unchanged sessions are not re-parsed just because AI is enabled
  without credentials.
- Single-task “AI 润色” reports failure honestly instead of claiming success when
  AI is disabled/unavailable.
- Background polling no longer discards unsaved drawer edits or continue-prompt
  edits.
- Search matches goal text again (it previously compared against
  `[object Object]`).
- SSE clients that half-close are dropped (plus a client cap), request bodies
  have byte/time limits, and store loading sanitizes hostile-but-valid JSON;
  backup retention also prunes `.migrate-failed` files.
- Duplicate-title merge helpers were consolidated (a duplicate `dedupeByText`
  definition silently overrode the first).
- Privacy scanner no longer flags long kebab-case `sk-*` UI ids as API keys.
- `scripts/release.mjs` regenerates the market index before running checks.
- The new-task dialog no longer claims sessions can be linked from the drawer
  (relinking is a documented roadmap item).
- **AI commands and scans are now mutually exclusive**: `task.analyze` and
  `task.polishPrompt` share one in-process mutex with scans, so a long
  re-analysis can no longer race an automatic scan, overwrite the shared
  analyzer budget or skew daily usage; concurrent explicit commands return 409
  with a specific message, and auto scans simply defer to the next tick.
- **“重新研判” re-judges exactly one session**: it now targets the card's
  `primarySessionId` (falling back to the first linked session), consuming at
  most one budget unit; previously a multi-session/relinked card ran up to 12
  analyses and kept only the last result. A broken source log now returns
  `400 session-parse-failed` instead of silently producing a rules result.
- SSE clients that stop reading are dropped on backpressure (1MB buffer or a
  failed write) instead of growing the host buffer without bound.
- The legacy-client budget inference is now limited to budget-only patches
  (see “Changed”); unrelated saves from an old page keep the current mode.
- Token accounting falls back to input+output+cache tokens when a provider
  omits `totalTokens`.
- Host logs no longer print the DSH home path or task titles; merge/build logs
  use ids and the ready line only reports counts.
- The bundle patch no longer carries an unused `config:` block (settings live in
  the board state), and the validator now requires `server/native-llm.mjs` in
  the shipped server files; CI's `npm pack` assertions also cover it.
- README.md/README.en.md were rewritten to a ~110-line user-first quick start
  (install → first steps → features → model/privacy → FAQ), and public docs
  were corrected after a pre-release accuracy/privacy review (third-party data
  recipients, polling vs SSE, `/session` status enum, workspace source enum,
  release flow, settings order and version examples).

### Security

- **Third-party model disclosure**: the compressed session digest (≤1.5KB per
  session, including session excerpts) is sent to the model provider selected
  through DSH; explicitly choosing a third-party provider sends it to that
  provider. The settings dialog, README and SECURITY document this, and the
  previous “nothing is sent to third-party servers” wording has been removed.
- **Credential handling moved to DSH**: the plugin no longer reads or parses
  `.credentials.yaml`, no longer holds a DeepSeek token and no longer
  hard-codes an API endpoint; requests go through DSH's native model service
  and its credentials seam, so the plugin never sees provider credentials.
- **No session-log upload**: analysis requests do not pass a `sessionId`, so
  DSH's official session-log extension is not attached to model requests.

## [0.4.1] - 2026-11-05

Documentation-only patch release: the plugin code is unchanged from 0.4.0.

### Added

- **Upgrade guide**: how to update an installed plugin, how to verify the
  installed version, the SemVer-range pitfall (`^0.3.0` never resolves 0.4.x;
  cross-minor upgrades need an exact version or a reinstall), and how to roll
  back.
- **Troubleshooting guide** (`docs/TROUBLESHOOTING.md`): stale UI after an
  update, missing entry point, blank board, 401/403, scanning and AI issues,
  artifact previews, sidebar widths, uninstall/data retention and diagnostics.
- **Absolute README asset and document links**, so screenshots, the demo GIF
  and docs links render correctly on the npm package page as well as GitHub.

### Changed

- README (Chinese and English), INSTALL, MARKET, DESIGN, ARCHITECTURE,
  DEVELOPMENT and CONTRACT were re-checked against the 0.4 UI and updated where
  they still described earlier behaviour (toolbar actions, accent marks, board
  status markers).

## [0.4.0] - 2026-11-05

UI refinement release: put the frequently used toolbar actions back on the
toolbar and bring back restrained emphasis and status marks without returning
to the earlier visual clutter.

### Added

- **Toolbar actions are visible**: Settings and "open in right sidebar" are
  now persistent icon buttons in the board header and the compact right-panel
  header. The overflow menu keeps only **Export JSON**.
- **Restrained emphasis and status marks**: cards show a small status dot and a
  state-tinted progress line (backlog neutral, in progress brand, blocked
  amber, done green), colored priority text (P0 error, P1 amber), issue count,
  artifact count, subtask progress and a low-key AI/rules marker. Column
  headers and the summary line carry matching status dots.
- **Task drawer depth**: colored status/priority text, type icons for key
  facts, severity-colored issues, and a brand-colored session link, while the
  primary button and DSH typography stay neutral.
- **English README** (`README.en.md`) alongside the Chinese README.

### Changed

- Color is now limited to dots, thin progress lines, small icons and short
  labels; there are no colored blocks, gradients or glow effects. Light and
  dark themes, the full board, the compact sidebar and narrow windows were all
  checked against the DSH type scale and spacing.

## [0.3.0] - 2026-11-05

First public release. Super Kanban turns the sessions of a DeepSeek Harness
workspace into a maintainable task board.

### Added

- **Automatic task analysis**: sessions are scanned on a schedule and turned
  into tasks with goal, status, progress, priority, issues, next steps,
  milestones and traceable evidence.
- **Two analysis engines**: a zero-dependency rules engine that always works
  offline, and an optional LLM engine that reuses the local DSH account quota
  and degrades to rules when disabled, over budget or offline.
- **Task detail drawer**: key facts first, editable status, subtasks, issues /
  next steps, session context, artifacts and evidence with a direct jump back
  to the source session.
- **Session hand-off**: one-click "continue this task" prompt built locally
  from the task context (no model call), inserted into the original session or
  a new session in the same workspace.
- **Subtask, artifact and goal tracking**: deterministic extraction from todo
  snapshots, write/edit tool calls and presented deliverables, plus DSH session
  goals when available.
- **Dual presentation**: a full-page board panel and a compact right-sidebar
  panel, with configurable entry visibility and a shortcut from the session
  header.
- **Manual task management**: create, edit, drag between columns, archive,
  delete, relink sessions, lock fields so analysis never overwrites them.
- **Local-first storage**: board state under the DSH home storage directory,
  atomic writes, corrupt-file recovery and version migration.
- **DSH-native visual language**: monochrome-first styling, a restrained type
  scale, hairline borders and DSH design tokens for light and dark themes.

### Changed

- Analysis output and storage are budgeted: compact session digests, incremental
  gating, per-scan and daily AI call limits, and capped evidence, key facts,
  subtasks, artifacts and history.
- Evidence and task payloads are trimmed for density; the board and drawer
  prioritise "what matters now" over raw transcript dumps.

### Security

- The plugin runs locally inside DSH, reads session storage read-only, serves
  its HTTP API to the authenticated owner only, and sends nothing to third
  parties. When the LLM engine is enabled it calls the DeepSeek inference API
  with the local DSH account token; tokens are never logged or persisted by the
  plugin. See [SECURITY.md](./SECURITY.md). *(Historical v0.3.0 note; since
  v0.5.0 model requests go through the DSH native model service — see the
  current SECURITY.md.)*

[Unreleased]: https://github.com/topmindspace/dsh-super-kanban/compare/v0.12.8...HEAD
[0.12.8]: https://github.com/topmindspace/dsh-super-kanban/compare/v0.12.7...v0.12.8
[0.12.7]: https://github.com/topmindspace/dsh-super-kanban/compare/v0.12.5...v0.12.7
[0.12.5]: https://github.com/topmindspace/dsh-super-kanban/compare/v0.12.4...v0.12.5
[0.12.4]: https://github.com/topmindspace/dsh-super-kanban/compare/v0.12.3...v0.12.4
[0.12.3]: https://github.com/topmindspace/dsh-super-kanban/compare/v0.12.2...v0.12.3
[0.12.2]: https://github.com/topmindspace/dsh-super-kanban/compare/v0.12.1...v0.12.2
[0.12.1]: https://github.com/topmindspace/dsh-super-kanban/compare/v0.12.0...v0.12.1
[0.12.0]: https://github.com/topmindspace/dsh-super-kanban/compare/v0.11.1...v0.12.0
[0.11.1]: https://github.com/topmindspace/dsh-super-kanban/compare/v0.11.0...v0.11.1
[0.11.0]: https://github.com/topmindspace/dsh-super-kanban/compare/v0.10.8...v0.11.0
[0.10.8]: https://github.com/topmindspace/dsh-super-kanban/compare/v0.10.7...v0.10.8
[0.10.7]: https://github.com/topmindspace/dsh-super-kanban/compare/v0.10.6...v0.10.7
[0.10.6]: https://github.com/topmindspace/dsh-super-kanban/compare/v0.10.5...v0.10.6
[0.10.5]: https://github.com/topmindspace/dsh-super-kanban/compare/v0.10.4...v0.10.5
[0.10.4]: https://github.com/topmindspace/dsh-super-kanban/compare/v0.10.3...v0.10.4
[0.10.3]: https://github.com/topmindspace/dsh-super-kanban/compare/v0.10.2...v0.10.3
[0.10.2]: https://github.com/topmindspace/dsh-super-kanban/compare/v0.10.1...v0.10.2
[0.10.1]: https://github.com/topmindspace/dsh-super-kanban/compare/v0.10.0...v0.10.1
[0.10.0]: https://github.com/topmindspace/dsh-super-kanban/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/topmindspace/dsh-super-kanban/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/topmindspace/dsh-super-kanban/tree/v0.8.0
[0.7.0]: https://github.com/topmindspace/dsh-super-kanban/tree/v0.7.0
[0.6.1]: https://github.com/topmindspace/dsh-super-kanban/tree/v0.6.1
[0.6.0]: https://github.com/topmindspace/dsh-super-kanban/tree/v0.6.0
[0.5.2]: https://github.com/topmindspace/dsh-super-kanban/tree/v0.5.2
[0.5.1]: https://github.com/topmindspace/dsh-super-kanban/tree/v0.5.1
[0.3.0]: https://github.com/topmindspace/dsh-super-kanban/tree/v0.3.0
[0.4.0]: https://github.com/topmindspace/dsh-super-kanban/tree/v0.4.0
[0.4.1]: https://github.com/topmindspace/dsh-super-kanban/tree/v0.4.1
[0.5.0]: https://github.com/topmindspace/dsh-super-kanban/tree/v0.5.0

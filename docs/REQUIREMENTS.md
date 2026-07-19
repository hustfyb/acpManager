# acpManager 需求文档

| 属性 | 内容 |
|------|------|
| 产品名称 | acpManager |
| 文档版本 | 0.1.1 |
| 状态 | 需求讨论 / 未进入实现 |
| 最后更新 | 2026-07-19 |
| 技术栈倾向 | TypeScript（Electron + React + Node） |
| 协议 | [Agent Client Protocol (ACP)](https://agentclientprotocol.com/) |

---

## 1. 背景与动机

### 1.1 问题

AI coding agent 正在从「单一 IDE 插件」变为「可独立运行的 CLI 工具」（如 Gemini CLI、Codex CLI、Claude Code、Kimi CLI、Goose 等）。用户面临：

1. **多工具碎片化**：每个 agent 有自己的 TUI、配置、快捷键与权限模型。
2. **多会话难管理**：并行多个 agent 时依赖终端 tab，状态不可见、不可审批、不可复盘。
3. **远程场景割裂**：代码与 CLI 常在 SSH 远端机器上，本地缺少统一控制面。
4. **集成成本高**：没有统一协议时，每个 GUI 都要为每个 CLI 写适配器。

### 1.2 机会

[Agent Client Protocol (ACP)](https://agentclientprotocol.com/) 将编辑器/客户端与 coding agent 的通信标准化（类似 LSP 之于语言服务）。本地 agent 以子进程形式通过 **JSON-RPC over stdio** 通信；远程 HTTP/WebSocket transport 仍在演进。

这为独立产品留下清晰定位：

> **做一个 ACP Client / Agent Manager：用统一 GUI 管理本地与 SSH 远端上的多种 CLI agent，而不是再造一个 agent。**

### 1.3 产品愿景

**acpManager** 是面向开发者的 **Multi-Agent 控制台**：

- 本地提供统一 GUI（会话、流式对话、工具调用时间线、权限审批、Diff 审阅）。
- 通过 ACP 驱动任意兼容的 CLI agent。
- **SSH 为一等公民**：在远程机器上启动并管理该机器上的 CLI agent，协议仍走 ACP stdio，SSH 仅作传输与进程承载。

一句话：

> **本地是控制面；agent 跑在「有代码、有 CLI、有凭证」的那台机器上（本机或 SSH 远端）。**

---

## 2. 目标与非目标

### 2.1 目标（Goals）

| ID | 目标 |
|----|------|
| G1 | 提供统一 GUI，管理多个 ACP 兼容 CLI agent 的会话生命周期 |
| G2 | 将 **Local stdio** 与 **SSH stdio** 抽象为同一套 Transport，上层业务无分叉 |
| G3 | 支持并行多会话，会话状态可观察（运行中 / 等待审批 / 完成 / 失败 / 断线） |
| G4 | 统一权限审批与 Diff 审阅体验，且明确展示执行位置（local / host） |
| G5 | Host（SSH 主机）可配置、可探测、可复用连接 |
| G6 | 架构可扩展至未来的 HTTP/WebSocket ACP transport，但不阻塞 MVP |
| G7 | 全栈 TypeScript，便于维护与贡献 |
| G8 | **个人向**产品：配置、会话、历史均以单机单用户为默认模型 |
| G9 | 会话消息与关键事件 **全文持久化**，支持关闭应用后复盘 |
| G10 | 首批一等支持的 CLI：**Grok Build**、**Kimi Code**、**OpenCode** |

### 2.2 非目标（Non-Goals）

| ID | 非目标 | 说明 |
|----|--------|------|
| NG1 | 自研 coding agent / 模型编排内核 | 复用生态 CLI，不做「又一个 agent」 |
| NG2 | 绑定单一 IDE | 可后续浅集成，MVP 为独立桌面/本地应用 |
| NG3 | 厂商云托管 agent 运行时 | 不做 Cursor Cloud 式托管；用户自有机器优先 |
| NG4 | 完整远程 IDE（VS Code Remote 替代品） | 不提供完整远程文件系统工作区编辑体验（可二期按需 SFTP 预览） |
| NG5 | 实现 ACP 服务端（agent 侧） | 本产品是 **ACP Client** |
| NG6 | 为每个 CLI 写私有协议适配（除非无 ACP 时的明确例外） | 以 ACP 为唯一一等集成路径 |
| NG7 | 当前阶段编写业务代码 | 本阶段只产出与迭代文档（见 `agent.md`） |
| NG8 | 团队 / 多租户 / 组织级配置同步 | **已定案：仅个人**；不做团队策略下发、共享 Host 目录、SSO 等 |
| NG9 | 现阶段编写 `docs/DESIGN.md` | **已定案：先不做详细设计文档**；需求稳定后再议 |

---

## 3. 用户与场景

### 3.1 目标用户

1. **个人开发者 / 重度 CLI agent 用户**（唯一 MVP 受众）：同时使用多种 agent，需要统一管理与审批。
2. **远端开发者（个人）**：代码与工具链在 GPU 机 / 云主机 / 开发机上，本地笔记本仅作控制端。

不在范围内：团队管理员、组织策略、多用户共享配置。

### 3.2 核心场景

#### S1 — 本地多 Agent 并行

用户在本机仓库上同时开 **OpenCode** 做实现、**Kimi Code** 做补充任务、**Grok Build** 跑另一条线；在侧边栏切换会话，分别审批写文件与跑测试。

#### S2 — SSH 远端跑 Agent（关键场景）

1. 用户添加 SSH Host（密钥 / ssh-agent，可选跳板机）。
2. 系统探测远端已安装的 ACP CLI。
3. 用户选择远端 `cwd` 与 agent，创建会话。
4. GUI 发送 prompt；远端 CLI 通过 ACP 改远端代码、跑远端命令。
5. 权限弹窗标明：「将在 `gpu-01` 上执行…」。
6. Diff 不依赖本地是否有该仓库副本。

#### S3 — 断线与恢复

SSH 闪断后会话标记 `disconnected`；若 agent/协议支持 resume 则尝试恢复，否则明确提示需新开会话。**已产生的全文消息、工具调用与 diff 记录仍保留在本地持久化存储中**，可供复盘。

#### S4 — 统一权限与 Diff

任意 agent 的写文件 / 高危命令请求进入同一审批 UI；用户 Accept / Reject；Diff 可并排查看。

#### S5 — Host 与 Agent 注册表

用户维护 Host 列表与 Agent 启动模板（command/args/env）；新建会话时组合「Host × Agent × Workspace」。

---

## 4. 概念模型

### 4.1 核心实体

```text
HostProfile
  - local 伪主机，或 SSH 主机配置

AgentBinding
  - 在某个 Host 上如何启动某个 agent（command/args/cwd/env）

Session
  - 一次与 agent 的 ACP 会话实例（含状态、事件流、历史元数据）

Transport
  - LocalStdio | SshStdio |（未来 Http/Ws）
  - 对上提供双向消息通道，对下管理进程/SSH channel

PermissionRequest / DiffArtifact
  - 来自 ACP 的人机协同产物，由 GUI 统一呈现
```

### 4.2 关系

```text
HostProfile 1 ── * AgentBinding
AgentBinding 1 ── * Session
Session 1 ── 1 Transport instance（运行时）
Session 1 ── * PermissionRequest
Session 1 ── * Message / ToolCall / Diff
```

### 4.3 路径语义（硬规则）

- 所有 workspace 路径、agent 读写路径均相对于 **Session 所在 Host 的文件系统**。
- UI 展示路径时必须带 Host 上下文（名称或 `local`）。
- 禁止默认假设「本地存在相同路径镜像」。

---

## 5. 功能需求

优先级：`P0` = MVP 必须，`P1` = 紧随 MVP，`P2` = 后续。

### 5.1 Host 管理

| ID | 需求 | 优先级 |
|----|------|--------|
| H1 | 支持 Local 主机（始终存在） | P0 |
| H2 | 新增/编辑/删除 SSH Host：host、port、user、认证方式 | P0 |
| H3 | 认证：私钥文件、ssh-agent；密码认证可选且默认不鼓励持久化 | P0 |
| H4 | 连接测试（连通性 + 基本环境） | P0 |
| H5 | ProxyJump / 跳板机 | P1 |
| H6 | 连接复用（同一 Host 多 session 共享 SSH 连接） | P1 |
| H7 | known_hosts 策略可配置（信任变更需显式确认） | P1 |
| H8 | 远端 agent 自动发现（which / 版本 / ACP 参数探测） | P1 |

### 5.2 Agent 注册与启动

| ID | 需求 | 优先级 |
|----|------|--------|
| A1 | Agent 模板：name、command、args、默认 env、图标/备注 | P0 |
| A2 | 启动参数必须支持「严格 ACP / 无 banner 污染 stdout」模式 | P0 |
| A3 | 按 Host 覆盖 command 绝对路径与 env | P0 |
| A4 | 内置首批一等 Agent 模板：**Grok Build**、**Kimi Code**、**OpenCode**（启动 command/args 以各工具官方 ACP 文档为准，见 §5.10） | P0 |
| A5 | 从探测结果一键生成 AgentBinding | P1 |
| A6 | 会话级 config options（若 agent 通过 ACP 暴露） | P1 |
| A7 | 允许用户添加自定义 ACP agent 模板（非一等支持则最佳努力，不保证矩阵） | P1 |

### 5.3 Session 管理

| ID | 需求 | 优先级 |
|----|------|--------|
| SE1 | 创建会话：选择 Host + Agent + cwd | P0 |
| SE2 | 列出会话：状态、标题、Host、cwd、更新时间 | P0 |
| SE3 | 停止/终止会话（本地杀进程；SSH 关闭 channel 并尽力清理远端进程） | P0 |
| SE4 | 并行多会话 | P0 |
| SE5 | 会话重命名、置顶 | P1 |
| SE6 | **会话全文持久化**（见 §5.9.1）：消息、tool call、权限请求与结果、diff 元数据/内容；关闭应用后可完整回看 | P0 |
| SE7 | session/resume（若 agent 与协议支持） | P1 |
| SE8 | session/list、session/close 等稳定 ACP 能力对接 | P1 |
| SE9 | 跨 Host 的全局 Agents 视图 | P0（只读列表即可） |
| SE10 | 删除会话时同时删除其持久化全文（需确认） | P0 |

### 5.4 对话与 ACP 交互

| ID | 需求 | 优先级 |
|----|------|--------|
| C1 | 发送 prompt，流式展示 agent 输出（Markdown） | P0 |
| C2 | 展示 tool call 时间线（开始/进度/结束/失败） | P0 |
| C3 | 取消进行中的 turn（cancellation） | P0 |
| C4 | slash commands 展示与触发（若 agent 广告） | P1 |
| C5 | plan 展示（若 agent 发送 plan） | P1 |
| C6 | token / cost 展示（若协议或 agent 提供） | P2 |
| C7 | 使用官方 TypeScript SDK：`@agentclientprotocol/sdk` 作为首选集成方式 | P0 |

### 5.5 权限与安全交互

| ID | 需求 | 优先级 |
|----|------|--------|
| P1 | 统一 Permission 审批 UI（允许/拒绝/策略选项以 ACP 为准） | P0 |
| P2 | 审批文案必须包含 **执行 Host** 与关键参数摘要 | P0 |
| P3 | 高危操作视觉强调（破坏性命令、宽路径写权限等启发式） | P1 |
| P4 | 会话/全局默认策略（如 auto-approve read-only）——需谨慎，默认安全 | P2 |
| P5 | 审计日志：谁（本地用户）在何时对哪台 Host 批准了什么 | P1 |

### 5.6 Diff 与文件

| ID | 需求 | 优先级 |
|----|------|--------|
| D1 | 展示 agent 提供的 diff（不依赖本地文件树） | P0 |
| D2 | 接受/拒绝变更（按 ACP 能力与产品策略） | P0 |
| D3 | 多文件 diff 列表导航 | P1 |
| D4 | 按需经 SFTP 拉取远端文件只读预览 | P1 |
| D5 | 完整双向同步 / SSHFS 工作区 | P2 / 非 MVP |

### 5.7 Transport 层

| ID | 需求 | 优先级 |
|----|------|--------|
| T1 | `AgentTransport` 统一接口：start/stop/write/onMessage/onExit/health | P0 |
| T2 | `LocalStdioTransport`：spawn + stdin/stdout，**禁用把协议混在 stderr** | P0 |
| T3 | `SshStdioTransport`：SSH exec 远端 CLI，**禁用 PTY** | P0 |
| T4 | stdout 仅承载 ACP JSON-RPC；stderr 进入日志通道 | P0 |
| T5 | 健康检查与断线检测 | P0 |
| T6 | SSH 连接池 / ControlMaster 等价复用 | P1 |
| T7 | 未来 Http/Ws transport 可插拔 | P2 |
| T8 | **可选远端 bridge daemon**（规划项，见 §6.6）：多路复用、进程监管、发现；**不阻塞 MVP** | P2 |

### 5.8 GUI 信息架构

| ID | 需求 | 优先级 |
|----|------|--------|
| U1 | 布局：左侧会话/Host 导航 + 中间对话 + 右侧/浮层 Diff 与权限 | P0 |
| U2 | 会话标题格式建议：`{agent} · {host} · {cwd 短路径}` | P0 |
| U3 | 全局状态色：running / waiting_permission / error / disconnected | P0 |
| U4 | Host 管理页、Agent 模板页、设置页 | P0 |
| U5 | 可访问性与键盘快捷键（基础） | P1 |
| U6 | 主题（亮/暗） | P1 |

### 5.9 配置与数据持久化

| ID | 需求 | 优先级 |
|----|------|--------|
| CF1 | 持久化 Host、Agent 模板、UI 偏好（**个人本地**，单用户） | P0 |
| CF2 | 密钥路径可存；私钥内容默认不写入应用配置 | P0 |
| CF3 | 个人配置导出/导入（脱敏）——可选便利功能，非团队同步 | P2 |
| CF4 | 日志目录与日志级别可配 | P1 |
| CF5 | 会话全文存储（见 §5.9.1） | P0 |
| CF6 | 不做云同步、不做多设备账号体系、不做组织共享配置 | P0（约束） |

#### 5.9.1 会话全文持久化（已定案）

**决策：持久化会话全文，而非仅元数据。**

| 必须持久化 | 说明 |
|------------|------|
| 用户消息 / agent 消息 | 含流式最终定稿文本（实现可对 chunk 合并后存） |
| Tool call 时间线 | 名称、参数摘要、状态、错误信息 |
| Permission 请求与用户决定 | 批准/拒绝、时间戳、Host |
| Diff / 变更展示数据 | 以 ACP 提供内容为准；体积过大时可外置 blob + 索引 |
| Session 元数据 | status 历史关键节点、hostId、cwd、agent、错误 |

| 约束 | 说明 |
|------|------|
| 存储位置 | 本机用户数据目录（个人） |
| 敏感信息 | 尽可能避免把 secrets 写入正文；日志与导出需脱敏选项 |
| 体积 | 设置中提供按会话删除、清理旧会话；P1 可加保留天数 |
| 与 resume 关系 | 全文持久化 **不等于** 进程级 resume；断线后历史仍可只读回看 |
| 一致性 | 写入应尽量追加/事务化，避免崩溃丢整段会话（实现阶段在设计中细化；**当前不写 DESIGN.md**） |

### 5.10 首批一等 Agent 支持矩阵（已定案）

> 以下三者为 **MVP 一等公民对接目标**：内置模板、优先测试、文档与 issue 优先级最高。  
> 具体 CLI 可执行文件名、ACP 启动参数以实现时官方文档为准；下表为需求锚点。

| ID | 产品名 | 常见称呼 | MVP 要求 | 备注 |
|----|--------|----------|----------|------|
| AG1 | **Grok Build** | Grok Build / grok CLI（xAI 相关 coding CLI） | Local + SSH 端到端 | 启动参数与 ACP 开关以官方为准；纳入默认模板 |
| AG2 | **Kimi Code** | Kimi Code / Kimi CLI | Local + SSH 端到端 | Moonshot 生态；ACP 兼容路径需验证 |
| AG3 | **OpenCode** | OpenCode / `opencode` | Local + SSH 端到端 | 开源 coding agent；ACP 兼容路径需验证 |

**支持级别定义：**

| 级别 | 含义 |
|------|------|
| 一等（First-class） | 内置模板、CI/手工回归覆盖、README 主推、缺陷优先修 |
| 最佳努力（Best-effort） | 用户自定义模板可连则连；不保证权限/diff/resume 全能力 |
| 未支持 | 未声明、不测试 |

**MVP 验收（针对 AG1–AG3）：**

1. 三者均有预置 Agent 模板（command/args 可配置覆盖）。
2. 每一者至少在 **Local** 完成：握手 → prompt → 流式输出 → 结束；并写入全文历史。
3. 三者中至少 **两者** 完成 **SSH** 端到端（若某一 CLI 当时缺少稳定 ACP 模式，记入支持矩阵缺口，不降低另外两者的 P0）。
4. 探测失败时错误可读（命令不存在、非 ACP stdout、未登录等）。

详细命令行与版本钉扎实现阶段写入 `docs/SUPPORT_MATRIX.md`（届时创建）；**现在不阻塞需求定案**。

---

## 6. SSH 专项需求（一等公民）

### 6.1 原则

1. SSH **不是**「远程桌面」，而是 **ACP stdio 的运载层**。
2. 远端必须已安装（或用户指定路径）目标 CLI；MVP **不**要求远端安装 acpManager 组件。
3. 远端工作目录、环境变量、API 登录态均属于远端环境；产品负责发现与提示，不静默注入本地 secrets（除非用户在 Binding 中显式配置）。
4. **P2 规划**可选 bridge daemon（§6.6），用于增强稳定性与多路复用；与 MVP 的「纯 SSH exec」路径长期并存。

### 6.2 启动语义（逻辑）

```text
Local:
  spawn(command, args, { cwd, env, stdio: pipe, windowsHide... })

SSH:
  connect(HostProfile)
  exec( buildRemoteCommand(command, args, cwd, env), { pty: false } )
  bind channel stdout/stdin → ACP codec
  bind channel stderr → log
```

### 6.3 远端命令构造要求

- 保证非交互、无 TTY。
- 尽量使用 login shell 或用户配置的 profile 以获得正确 PATH，或强制绝对路径。
- 正确 shell quote，防止注入。
- `cd` 到目标 cwd 失败时，会话启动失败并给出明确错误。

### 6.4 失败模式（必须可诊断）

| 失败 | 用户可见信息 |
|------|----------------|
| 认证失败 | 区分密钥/agent/权限 |
| 主机密钥变更 | 阻止连接并引导确认 |
| 命令不存在 | 提示 PATH/绝对路径/探测 |
| ACP 握手失败 | 展示 stderr 尾部与启动命令 |
| 中途断连 | 状态 disconnected + 是否可 resume |
| 远端僵尸进程 | 终止时尽力清理；文档说明残留可能 |

### 6.5 安全

- 审批与策略决策在 **本地控制面** 完成。
- 所有审计带 `hostId`（个人审计，非团队合规套件）。
- 不在日志中打印私钥、passphrase、完整 remote env secrets。
- 跳板机链路在 UI 中可理解（至少文本展示 jump 链）。

### 6.6 远端 Bridge Daemon（P2 规划，已定案要做）

**决策：纳入产品规划（P2），不进入 MVP。**

| 项 | 说明 |
|----|------|
| 动机 | 多 session 复用、远端进程监管、agent 发现、更稳的长连接、减少重复 SSH 握手 |
| 形态 | 用户可选安装的轻量远端组件；**默认路径仍是纯 SSH exec（T3）** |
| 与 Transport 关系 | 作为额外 Transport 或 SshStdio 的增强后端，不得破坏 Local/SSH exec 主路径 |
| 非目标 | 不把 bridge 做成必须安装才能用 SSH；不做厂商云托管 |
| 文档 | 实现前再补需求细化；当前阶段不写 DESIGN |

---

## 7. 非功能需求

### 7.1 性能

| ID | 需求 |
|----|------|
| NF1 | 本地会话从点「创建」到可输入：目标 &lt; 3s（不含 agent 自身冷启动超额部分） |
| NF2 | SSH 会话额外开销主要来自连接；复用连接后创建新 session 应明显快于全新握手 |
| NF3 | 流式 UI 在高频 tool event 下保持可交互（需节流/批处理策略） |

### 7.2 可靠性

| ID | 需求 |
|----|------|
| NF4 | 单一 session 崩溃不影响其他 session |
| NF5 | 主进程异常恢复后能 **完整回看** 已持久化的会话全文；运行中进程可能需用户重建连接 |
| NF6 | 所有外部 I/O 超时可配置 |
| NF15 | 全文持久化不得阻塞 UI 事件循环（异步写入）；崩溃时允许丢失极少量尾部未刷盘数据 |

### 7.3 安全与隐私

| ID | 需求 |
|----|------|
| NF7 | 默认最小权限；不默认全局 auto-approve 写操作 |
| NF8 | 敏感配置加密或依赖 OS keychain（P1） |
| NF9 | 崩溃上报默认关闭或脱敏（若有） |

### 7.4 可维护性

| ID | 需求 |
|----|------|
| NF10 | monorepo：`packages/core` 与 UI 分离；core 可在 Node 下单测 |
| NF11 | Transport 与 Session 具备单元测试；SSH 可用 mock stream |
| NF12 | 文档与实现同步：需求变更先改文档（见 `agent.md`） |

### 7.5 兼容性

| ID | 需求 |
|----|------|
| NF13 | 桌面端优先 Linux / macOS；Windows 为 P1（OpenSSH/路径差异需单列测试） |
| NF14 | Node/Electron 版本在文档中锁定；ACP SDK 版本需记录 |

---

## 8. 技术架构（需求级约束）

> 本节约束「必须怎样建」，不是详细设计实现说明。

### 8.1 逻辑架构

```text
┌─────────────────────────────────────────────┐
│  Renderer UI (React + TypeScript)           │
│  Sessions · Chat · Diff · Permissions · Hosts│
└──────────────────┬──────────────────────────┘
                   │ IPC（白名单）
┌──────────────────▼──────────────────────────┐
│  Electron Main / Node Host                  │
│  SessionManager · HostStore · Policy        │
│  ACP Client (@agentclientprotocol/sdk)      │
│  TransportFactory                           │
│    ├─ LocalStdioTransport                   │
│    └─ SshStdioTransport (ssh2)              │
└──────────────────┬──────────────────────────┘
                   │ stdio JSON-RPC (ACP)
          local agent     or     ssh exec → remote agent
```

### 8.2 技术选型（已定倾向）

| 层 | 选型 | 备注 |
|----|------|------|
| 语言 | TypeScript | 全栈 |
| 桌面 | Electron | 主进程便于 spawn + ssh2 |
| UI | React + Vite | |
| SSH | `ssh2` | 禁用 PTY exec |
| ACP | `@agentclientprotocol/sdk` | 优先官方 client API |
| 校验 | Zod | 配置与 IPC 契约 |
| 包管理 | pnpm workspace | monorepo |
| 测试 | Vitest | core 优先 |

### 8.3 分阶段交付

#### Phase 0 — 文档与规则（当前）

- 需求文档、开发规则（`agent.md`）。
- **不写业务代码；暂不撰写 `docs/DESIGN.md`（已定案）。**

#### Phase 1 — Core MVP

- Transport 接口 + Local + SSH。
- 最小 ACP 握手与 prompt 流。
- 对接优先：**Grok Build / Kimi Code / OpenCode**。
- 会话事件可写入持久化层（即使 UI 简陋）。
- 无精美 UI 也可用临时调试界面或 headless 集成测试验证 SSH。

#### Phase 2 — Desktop MVP

- Electron + 会话列表 + 对话 + 权限 + Diff。
- Host 管理、Agent 模板（含三家内置）。
- 并行会话 + **全文历史回看**。
- **仅个人配置**，无团队功能。

#### Phase 3 — 硬化

- 连接池、探测、resume、个人审计日志、SFTP 预览。
- Windows 支持、跳板机 UX。
- 持久化清理策略、体积管理。

#### Phase 4 — 生态增强

- 可选 **远端 bridge daemon**（§6.6）。
- HTTP/Ws transport（视 ACP 进展）。
- 更多 best-effort agent 模板。
- **仍不默认做团队/多租户**（除非未来另开需求版本）。

---

## 9. 数据模型（需求级）

### 9.1 HostProfile

```ts
type HostProfile =
  | { id: 'local'; kind: 'local'; name: 'Local' }
  | {
      id: string;
      kind: 'ssh';
      name: string;
      host: string;
      port: number; // default 22
      username: string;
      auth:
        | { type: 'privateKey'; path: string; passphraseRef?: string }
        | { type: 'agent' }
        | { type: 'password'; secretRef: string }; // 不鼓励
      jumpHostId?: string;
      defaultCwd?: string;
      serverAliveIntervalSec?: number;
    };
```

### 9.2 AgentTemplate / AgentBinding

```ts
interface AgentTemplate {
  id: string;
  name: string; // 如 "Grok Build" | "Kimi Code" | "OpenCode" | 自定义
  command: string;
  args: string[];
  env?: Record<string, string>;
  notes?: string;
  supportLevel: 'first-class' | 'best-effort' | 'custom';
  /** 一等内置：grok-build | kimi-code | opencode */
  builtinId?: 'grok-build' | 'kimi-code' | 'opencode';
}

interface AgentBinding {
  id: string;
  templateId: string;
  hostId: string;
  cwd: string;
  commandOverride?: string;
  argsOverride?: string[];
  envOverlay?: Record<string, string>;
}
```

### 9.3 Session

```ts
type SessionStatus =
  | 'starting'
  | 'running'
  | 'waiting_permission'
  | 'idle'
  | 'stopping'
  | 'stopped'
  | 'error'
  | 'disconnected';

interface Session {
  id: string;
  title: string;
  hostId: string;
  bindingId: string;
  cwd: string;
  status: SessionStatus;
  createdAt: string;
  updatedAt: string;
  lastError?: string;
}

/** 全文持久化：按 sessionId 追加存储（结构需求级，非最终 schema） */
interface SessionTranscriptItem {
  id: string;
  sessionId: string;
  at: string;
  kind:
    | 'user_message'
    | 'agent_message'
    | 'tool_call'
    | 'permission'
    | 'diff'
    | 'status'
    | 'error';
  payload: unknown; // 实现阶段用 Zod 收紧；须可完整重建 UI 时间线
}
```

---

## 10. 界面需求（线框级）

### 10.1 主界面

```text
┌──────────────┬────────────────────────────┬────────────────┐
│ Hosts/Sessions│  Chat / Timeline           │ Diff / Details │
│              │                            │                │
│ ▼ gpu-01     │  agent messages...         │ file list      │
│   · opencode │  tool calls...             │ diff view      │
│   · kimi     │                            │                │
│ ▼ Local      │  [permission banner]       │                │
│   · grok     │  [prompt input]            │                │
└──────────────┴────────────────────────────┴────────────────┘
```

### 10.2 必备页面

1. 主工作台（上图）
2. Hosts 管理
3. Agents 模板（预置 Grok Build / Kimi Code / OpenCode）
4. 设置（日志、主题、SSH 默认项、历史清理）
5. 会话错误详情（可复制诊断信息）
6. 历史会话只读回看（进程已结束后仍可打开全文）

---

## 11. 合规、许可与生态

- 本产品是 ACP **Client**，应遵循 ACP 规范演进；升级 SDK 需回归 Local + SSH。
- 不在文档或 UI 中鼓励绕过各 CLI 的服务条款与 API 使用政策。
- 第三方 CLI 商标仅用于兼容性说明。

---

## 12. 成功标准

### 12.1 MVP 成功

1. 用户可配置至少 1 个 SSH Host；内置 **Grok Build / Kimi Code / OpenCode** 三类模板可用。
2. **AG1–AG3** 均在 Local 完成：创建会话 → 发送 prompt → 流式输出 → 正常结束，且 **重启应用后全文历史可回看**。
3. 至少两个一等 agent 完成 SSH 端到端；权限/diff 至少在一条链路上可演示。
4. 两个会话可并行，互不影响。
5. 故意断开 SSH 后，UI 进入 `disconnected`，诊断信息可读，历史全文仍在。
6. `packages/core` 对 Transport 与持久化写入有自动化测试（SSH 可用 mock）。

### 12.2 产品成功（更长期）

- 用户愿意把 acpManager 当作多 agent 日常入口，而非偶尔用的包装器。
- 新增一种 ACP CLI 只需加模板/参数，不改核心协议代码。
- Bridge daemon（P2）显著改善多 session 远端体验。

---

## 13. 风险与已决/开放问题

| 风险 | 影响 | 缓解 |
|------|------|------|
| 各 CLI 的 ACP 完整度不一 | 功能体验差 | 一等三家优先验证；capability 协商；支持矩阵 |
| Grok Build / Kimi Code / OpenCode 的 ACP 启动方式变动 | 模板失效 | 模板可覆盖；版本记入 SUPPORT_MATRIX |
| stdout 被 banner 污染 | 握手失败 | 仅支持官方 ACP 启动参数；展示 stderr |
| 远端交互式登录（browser auth） | SSH 下无法完成 | 探测 + 文档要求预登录 |
| 全文持久化体积膨胀 | 磁盘与性能 | 删除会话、清理策略（P1）、大 diff 外置 |
| 官方远程 transport 成熟后架构漂移 | 重复建设 | Transport 插件化 |
| Electron 体积与安全 | 分发与供应链 | 依赖锁定、预加载隔离、最小 IPC |
| Windows 路径与 OpenSSH 差异 | 平台不稳定 | 延后 P1，单列测试矩阵 |

### 13.1 已定案（2026-07-19）

| # | 议题 | 结论 |
|---|------|------|
| 1 | 个人 vs 团队 | **仅个人**；不做团队/组织配置同步（NG8） |
| 2 | 历史持久化粒度 | **全文持久化**（SE6 / §5.9.1），P0 |
| 3 | 远端 bridge daemon | **规划要做，P2**（T8 / §6.6）；MVP 用纯 SSH exec |
| 4 | 首批一等 agent | **Grok Build、Kimi Code、OpenCode**（§5.10） |
| 5 | 是否先写 DESIGN.md | **先不要**（NG9）；需求阶段不输出详细设计 |

### 13.2 仍开放

1. 自动更新与签名发布策略？
2. 全文存储引擎偏好（SQLite vs 文件日志）——实现阶段再定，不阻塞需求。
3. 三家 CLI 的权威启动命令与最低版本号（进入实现前补 `SUPPORT_MATRIX`）。

---

## 14. 文档体系与演进

| 文档 | 职责 | 当前状态 |
|------|------|----------|
| `docs/REQUIREMENTS.md` | 产品需求与范围（本文） | 活跃维护 |
| `agent.md` | 协作与开发规则（对人与 AI agent） | 活跃维护 |
| `docs/DESIGN.md` | 详细设计、时序、IPC 契约、目录结构 | **明确推迟，现阶段不创建** |
| `docs/SUPPORT_MATRIX.md` | 各 CLI × 平台 × ACP 能力矩阵 | 实现前/实现初创建 |
| `README.md` | 用户向说明 | 实现阶段 |

**变更规则**：范围、优先级、架构约束变更时，先更新本文与 `agent.md`，再进入实现。当前阶段禁止以代码替代文档决策。

---

## 15. 附录

### 15.1 术语

| 术语 | 含义 |
|------|------|
| ACP | Agent Client Protocol |
| Client | 编辑器或本产品，发起并展示 agent 能力 |
| Agent | 兼容 ACP 的 coding agent 进程 |
| Transport | 承载 ACP 字节流的通道（local spawn / SSH exec / 未来 HTTP） |
| Host | agent 进程所在机器环境 |
| Session | 一次用户可交互的 agent 会话 |

### 15.2 参考链接

- ACP 介绍：https://agentclientprotocol.com/get-started/introduction
- ACP Transports：https://agentclientprotocol.com/protocol/v1/transports
- TypeScript SDK：https://www.npmjs.com/package/@agentclientprotocol/sdk
- Agents 列表：https://agentclientprotocol.com/get-started/agents

### 15.3 修订历史

| 版本 | 日期 | 说明 |
|------|------|------|
| 0.1.0 | 2026-07-19 | 首版完整需求；确认 TS 栈与 SSH 一等公民；文档阶段无代码 |
| 0.1.1 | 2026-07-19 | 定案：仅个人；全文持久化；bridge daemon 为 P2 规划；一等 agent 为 Grok Build / Kimi Code / OpenCode；暂不写 DESIGN.md |

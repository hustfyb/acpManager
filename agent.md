# acpManager 开发与协作规则

| 属性 | 内容 |
|------|------|
| 适用对象 | 人类贡献者、AI coding agent、评审者 |
| 文档版本 | 0.1.2 |
| 最后更新 | 2026-07-19 |
| 关联需求 | [`docs/REQUIREMENTS.md`](docs/REQUIREMENTS.md)（当前需求版本 0.1.1） |
| 当前阶段 | **已进入实现**（MVP 可运行；文档规则仍适用） |

本文是仓库的 **强制协作契约**。实现阶段开始后，代码与 PR 必须遵守；与本文冲突时，先改文档再改代码。

---

## 1. 当前阶段门禁（Stage Gate）

### 1.1 阶段说明

**已进入实现阶段（MVP）**。需求变更仍须先改 `docs/REQUIREMENTS.md`。  
**`docs/DESIGN.md` 仍推迟**，除非用户明确要求补写。

| 允许 | 禁止 |
|------|------|
| 实现与修复 MVP 功能 | 范围蔓延（团队功能、自研 agent、强制 bridge daemon） |
| 更新需求/规则文档 | 擅自把 best-effort CLI 升为一等而不改需求 |
| 增加测试与 Windows 构建 | 在未约定时引入第二套协议适配主路径 |

### 1.2 阶段切换条件

进入编码阶段前，应至少具备：

1. 需求文档评审通过（范围、P0、非目标清晰）——含已定案项见需求 §13.1。
2. 本规则文件无未决冲突。
3. **不强制** `docs/DESIGN.md`（明确推迟；编码启动后如需要再补，须单独同意）。
4. 首批一等 agent 已定：**Grok Build、Kimi Code、OpenCode**；实现前应用 `SUPPORT_MATRIX` 钉扎命令与版本。

阶段切换应在文档中显式记录（更新日期与「当前阶段」字段）。

---

## 2. 产品原则（不可破）

1. **我们是 ACP Client / Manager，不是 Agent。**  
   不自研 coding agent 内核，不把「包装某一家模型 API」当核心路径。

2. **ACP 是一等集成协议。**  
   优先 `@agentclientprotocol/sdk`。禁止为每个 CLI 解析 TTY UI 作为主路径。无 ACP 的工具最多降级为实验性适配，且不得污染 core 主路径。

3. **SSH 是一等公民 Transport，不是插件售后。**  
   架构第一天就必须有 `AgentTransport` 抽象；Local 与 SSH 对 Session 层同构。

4. **路径属于 Host。**  
   任何文件路径默认是 session 所在 Host 上的路径。UI 必须展示 Host 上下文。禁止假设本地存在镜像目录。

5. **控制面在本地，执行面在 Host。**  
   权限决策与审计在本地完成；命令与文件变更发生在 Local 或 SSH 远端。

6. **安全默认。**  
   不默认全局自动批准写操作与危险命令。私钥内容不进明文配置。日志脱敏。

7. **做 Manager，不做漂亮终端。**  
   价值在多会话、跨 Host、审批、Diff、可观测；聊天渲染是必要能力而非产品全部。

8. **仅个人产品。**  
   不实现团队配置同步、组织策略、多租户；配置与全文历史落在本机单用户数据目录。

9. **会话全文持久化。**  
   消息、tool call、权限决定、diff 等须可完整回看；「只存元数据」不可作为实现偷懒路径。

10. **一等 Agent 优先。**  
    回归与文档优先覆盖 **Grok Build、Kimi Code、OpenCode**；其他 CLI 走 best-effort 模板，不得拖垮 P0。

11. **Bridge daemon 是 P2。**  
    可规划、可留接口，但不得把远端 daemon 做成 SSH MVP 的前置依赖。

---

## 3. 架构规则

### 3.1 分层

```text
UI (React) → IPC 白名单 → Main/App Host → SessionManager → ACP Client → Transport → Agent
```

| 规则 | 说明 |
|------|------|
| UI 无直连 | Renderer 不得直接 `spawn` 或建 SSH；必须经主进程/core |
| core 可测 | Transport、Session、Host 配置逻辑放在与 UI 解耦的 package |
| Transport 可插拔 | 新增 transport 不改业务协议处理主流程 |
| 单一 ACP 编解码路径 | 禁止 Local 一套消息解析、SSH 另一套 |

### 3.2 Transport 强制约束

1. **禁止 PTY** 承载 ACP（SSH `pty: false`；本地不分配伪终端给协议流）。
2. **stdout = 协议**；**stderr = 日志/诊断**。不得把人类可读 banner 与 JSON-RPC 混在 stdout（启动参数必须选择 ACP 模式）。
3. `stop()` 必须尽力清理：本地杀进程树；SSH 关闭 channel，避免远端僵尸。
4. `health()` / 断线必须能把 Session 置为 `disconnected` 或 `error`，禁止静默挂死。
5. 远端命令构造必须 **安全 quote**，禁止字符串拼接用户输入造成 shell 注入。

### 3.3 SSH 规则

1. Host 配置与 Session 分离；Session 引用 `hostId`。
2. MVP 允许每次 session exec；P1 应连接复用。不得在 UI 层手写 `ssh` CLI 参数拼装作为长期方案（原型验证除外，合并主线前须收口到 `ssh2` 或统一封装）。
3. 认证优先级：ssh-agent / 私钥 &gt; 密码。密码若支持，不得默认写盘。
4. 错误信息面向用户可操作（认证失败、主机密钥变更、命令不存在、cwd 不存在）。
5. 审批文案必须包含 Host 名。

### 3.4 技术栈锁定（实现阶段）

| 项 | 选择 |
|----|------|
| 语言 | TypeScript（strict） |
| 桌面 | Electron |
| UI | React + Vite |
| SSH | `ssh2` |
| ACP | `@agentclientprotocol/sdk` |
| Monorepo | pnpm workspace |
| 测试 | Vitest |
| Schema | Zod |

更换选型须先更新 `docs/REQUIREMENTS.md` 与本文件，并说明原因。

---

## 4. 文档规则

1. **需求变更先改 `docs/REQUIREMENTS.md`。**  
   含：新增 P0/P1 功能、砍范围、改非目标、改阶段划分。

2. **架构/IPC/模块边界**在创建 `docs/DESIGN.md` 之前，重大约束写在 `docs/REQUIREMENTS.md`；**当前禁止擅自新增 DESIGN.md**（用户已定案推迟）。进入实现且用户同意后再建设计文档。

3. **本文件 `agent.md` 变更**用于流程、质量、禁止事项；不写长篇产品需求。

4. 文档使用 **简体中文** 为主；协议专有名词保留英文（ACP、Transport、Session、Host 等）。

5. 每个里程碑更新：需求修订历史、支持矩阵、已知限制。

6. 禁止用「代码即文档」替代上述文件；代码注释不能充当需求来源。

---

## 5. 编码规则（实现阶段生效）

> 现阶段不写代码；以下规则在进入 Phase 1 后强制执行。

### 5.1 质量

1. TypeScript `strict`；禁止无必要的 `any`（必须时局部 + 注释原因）。
2. 公共配置与 IPC 载荷用 Zod（或等价）校验。
3. 新 Transport / Session 生命周期变更必须带测试。
4. 禁止提交密钥、`.env` 真凭据、生产主机信息。
5. 保持 diff 小而可审；不顺手大重构（重构单独 PR）。

### 5.2 目录（预期）

```text
apps/desktop/          # Electron + React
packages/core/         # transport、session、host、acp 封装
packages/shared/       # 类型、zod schema、IPC 契约
docs/                  # 需求、设计、矩阵
agent.md               # 本规则
```

### 5.3 Git / PR

1. PR 描述写清：动机、范围、测试方式、对文档的影响。
2. 行为变更必须引用需求 ID（如 `SE1`、`T3`）或说明文档已更新。
3. 不提交 `dist/`、依赖缓存、本地绝对路径配置。
4. 提交信息简洁、陈述意图（中英均可，团队内统一即可）。

### 5.4 安全编码清单

- [ ] 无 PTY ACP 通道  
- [ ] shell 参数 quote  
- [ ] 日志脱敏  
- [ ] IPC 白名单  
- [ ] Renderer 无 Node 一体化滥用  
- [ ] 权限默认拒绝写/执行类危险操作（除非用户显式策略）  

---

## 6. AI Agent 专用规则

若由 AI 助手（Cursor / Codex / Claude / 本仓库协作者等）参与：

1. **遵守 Stage Gate**：文档阶段不得主动 scaffold 代码；用户明确「开始实现」并完成阶段切换记录前，只改文档。
2. **改需求先读** `docs/REQUIREMENTS.md` 全文相关章节，保持 ID 体系（G/H/A/SE/T…）稳定，不随意重编号已发布 ID。
3. **SSH 与 Local 对称**：新增 session 功能时同时考虑远端失败模式。
4. **不做范围蔓延**：不主动加入 NG 非目标（自研 agent、完整远程 IDE、云托管运行时、团队功能、提前写 DESIGN 等）。
5. **输出可评审**：文档修改用清晰章节；提出开放问题时写入需求「仍开放」而非静默假设。
6. **引用优先**：协议行为以 ACP 官方文档与 SDK 为准，不编造 RPC 方法名。
7. **用户语言**：与用户沟通默认简体中文；协议/代码标识符用英文。
8. **已定案不可擅自推翻**：个人向、全文持久化、P2 bridge、三家一等 agent、暂无 DESIGN——变更须用户明确同意并改需求文档。

---

## 7. 优先级与决策启发式

当需求冲突时，按以下顺序取舍：

1. 数据安全与误操作防护  
2. SSH/Local Transport 正确性与可诊断性  
3. 会话状态真实反映（宁可不恢复，不可假在线）  
4. P0 MVP 闭环（创建 → prompt → 流式 → 权限/diff → 结束）  
5. 体验润色与 P2 功能  

---

## 8. 评审检查表（文档阶段）

变更需求或规则时自检：

- [ ] Goals / Non-Goals 是否仍一致  
- [ ] SSH 是否仍被当作一等公民描述  
- [ ] P0 是否可在一两个里程碑内闭合  
- [ ] 是否引入了伪装成需求的实现细节过度约束（实现细节待日后 DESIGN，现阶段留在开放项）  
- [ ] 已定案与仍开放是否分开列出  
- [ ] 是否误加入团队功能或取消全文持久化  
- [ ] 一等 agent 列表是否仍为 Grok Build / Kimi Code / OpenCode  
- [ ] 修订历史是否更新  

---

## 9. 评审检查表（实现阶段）

- [ ] 是否违反「Client 非 Agent」  
- [ ] Transport 是否统一  
- [ ] 路径是否带 Host 语义  
- [ ] 审批是否展示 Host  
- [ ] 是否有测试与文档同步  
- [ ] 是否出现 TTY/stdout 污染风险  

---

## 10. 修订历史

| 版本 | 日期 | 说明 |
|------|------|------|
| 0.1.0 | 2026-07-19 | 首版：文档阶段门禁、产品原则、架构与 AI 协作规则 |
| 0.1.1 | 2026-07-19 | 同步定案：个人向、全文持久化、P2 bridge、三家一等 agent、推迟 DESIGN.md |
| 0.1.2 | 2026-07-19 | 进入实现阶段：MVP 代码与 Windows zip 构建 |

# acpManager

统一 GUI，通过 **Agent Client Protocol (ACP)** 管理 CLI coding agents（本地 + SSH）。

## 功能（MVP）

- 多会话管理（并行）
- Local stdio / SSH stdio 统一 Transport
- 内置一等 Agent 模板：**Grok Build**、**Kimi Code**、**OpenCode**
- 会话 **全文持久化**（个人本机）
- 权限请求展示与批准/拒绝
- Windows portable 构建

## 开发

```bash
# 需要 Node 20+ 与 pnpm
npm i -g pnpm@9
pnpm install
pnpm --filter @acp-manager/core build
pnpm dev
```

## 构建 Windows 版本

在仓库根目录：

```bash
pnpm install
pnpm build:win
```

产物位于：

```text
apps/desktop/release/acpManager-0.1.0-win-x64.zip
apps/desktop/release/win-unpacked/acpManager.exe
```

解压 zip 后运行 `acpManager.exe`。

> - 在 Linux 上交叉编译时会下载 Windows 版 Electron；本仓库默认关闭签名（无需 wine）。
> - 原生 `ssh2` 加速模块在交叉编译时不重建；Windows 上走 JS 实现，SSH 仍可用。
> - 若本机有 wine，可尝试 `pnpm --filter @acp-manager/desktop build:win:portable` 生成 portable 单文件。

## 使用说明

1. 启动应用后，在 **Hosts** 添加 SSH（可选）。
2. 在 **会话** 选择 Host + Agent，填写**该 Host 上的**工作目录。
3. 新建会话并发送 prompt（需本机/远端已安装对应 CLI 且支持 ACP）。
4. 历史会话关闭进程后仍可打开回看全文。

配置与历史数据目录见应用内「Agents」页或右侧详情（Electron `userData/acp-data`）。

## Windows 无法启动 / 无窗口时

解压后目录里有 **`Start-Debug.bat`**，请用它启动（不要只双击 exe）：

1. 运行 `Start-Debug.bat`
2. 控制台会保持打开；正常时会弹出窗口并打开 DevTools
3. 退出后把下面日志发回（任一存在即可）：
   - `%TEMP%\acpManager-debug.log`
   - `%USERPROFILE%\acpManager-debug.log`
   - `%APPDATA%\acpManager\logs\main.log`

也可：`acpManager.exe --debug`

## 文档

- 需求：[`docs/REQUIREMENTS.md`](docs/REQUIREMENTS.md)
- 开发规则：[`agent.md`](agent.md)

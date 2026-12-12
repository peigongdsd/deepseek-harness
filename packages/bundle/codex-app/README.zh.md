---
description: "独立运行的 DSH Web 守护进程，通过 Unix 套接字连接现有的 Codex app-server。"
kind: "package-bundle"
---

# @deepseek-ai/dsh-codex-app

[English](README.md) | 中文

## 概述

`codex` profile 让 DSH Web 成为现有 Codex app-server 的客户端。两个前端共享 Codex 的对话 ID、项目归属和已保存的对话轮次。通过 DSH 浏览器登录后，所有者可以用本机账户的权限访问 Codex。

## 目录

- [从 fork 运行](#run-from-the-fork)
- [与 app-server 并行运行](#run-alongside-app-server)
- [协议与状态归属](#protocol-and-ownership)
- [维护](#maintenance)
- [模型体验](#model-experience)
- [已知限制与延期工作](#known-limitations-and-deferred-work)
- [开发备注](#dev-note)

<a id="run-from-the-fork"></a>
## 从 fork 运行

使用 DSH 源码仓库支持的 Node 和 pnpm 版本，先构建一次。

```sh
git clone --branch codex-app-server https://github.com/peigongdsd/deepseek-harness.git
cd deepseek-harness
pnpm install --frozen-lockfile
pnpm run build:artifacts
```

<a id="run-alongside-app-server"></a>
## 与 app-server 并行运行

前端是独立的守护进程。每个已登录的浏览器标签页各自通过 `CODEX_UNIX_SOCKET` 指定的 Unix WebSocket 连接 Codex。前端不会启动 Codex，也不调用 ACP。以下示例假设 app-server 已经运行，并为 DSH 指定单独的状态目录。

```sh
export CODEX_UNIX_SOCKET=/run/codex-app-server/app-server.sock
export DSH_HOME="$HOME/.local/state/dsh-codex"
node apps/cli/lib/bin.js codex --no-open --host 127.0.0.1 --port 3081
```

打开启动时打印的认证链接，并妥善保管。所有者可以查看账户中的项目和对话、提交消息、回答审批请求。只有主动选择此 profile 才会启用它。运行期间，DSH 将所有者提交的文本、路径、图片、回答等请求内容转发给配置的本地 app-server。Codex 按自身设置处理模型请求和工具执行。停止前端会关闭浏览器连接，Codex 及其历史记录仍然保留。

使用 systemd 时，请根据实际安装的 Node 路径、构建好的源码目录、app-server 的服务用户和套接字调整[系统服务示例](deploy/dsh-codex.service)。示例只监听回环地址，单独保存 DSH 状态，并把启动链接写入私有目录里的 `/var/lib/dsh-codex/startup.log`。安装前用 `systemd-analyze verify` 检查替换路径后的单元文件。

DSH 的原生模块加载器依赖 Node 的构建方式。下文的浏览器测试在 Linux x64 官方版 Node 24.22.3 上通过了。部分同版本的 Nix 构建在启动时会报 `node-addon-require-builtin unsupported` 和 `Unsupported/no-getter`。遇到这个错误时，请用官方版 Node 测试守护进程，并在 `ExecStart` 中填写该可执行文件的绝对路径。

示例适用于 `codex-app-server.service` 启用 `PrivateTmp=yes`、套接字符号链接指向私有临时目录的主机。`JoinsNamespaceOf` 与 `PrivateTmp=yes` 让前端和 Codex 看到相同的套接字。请使用以相同 Unix 用户运行的系统服务。用户服务有时只能看到符号链接，却找不到目标。若 app-server 使用主机的普通临时目录，请省略这两项。`PartOf` 让前端随 app-server 一起重启。

如需单独启动开发服务器，请在私有运行时目录中选择一个套接字。若要使用全新的历史记录，可给服务器另设 `CODEX_HOME`。在构建好的源码目录中，分别用两个终端运行下面两行命令。

```sh
codex app-server --listen "unix://$XDG_RUNTIME_DIR/codex-frontend.sock"
CODEX_UNIX_SOCKET="$XDG_RUNTIME_DIR/codex-frontend.sock" node apps/cli/lib/bin.js codex --no-open
```

在通过 HTTPS 反向代理认证的单用户部署中，将 `DSH_CODEX_TRUSTED_SOCKET` 设为绝对路径，例如 `/run/dsh-codex/http.sock`。目录由服务用户拥有，权限为 `0750`，服务主组只与代理共享。此模式停用 TCP 监听和启动令牌，能连接这个 `0660` 套接字的客户端都有所有者权限。代理须保护所有路由（含 WebSocket 升级），保留 Host 和 Origin，并为 DSH 设置 `--public-url`、`--trusted-host` 和 `--no-open`。`CODEX_UNIX_SOCKET` 仍指向独立的 app-server 套接字。

<a id="protocol-and-ownership"></a>
## 协议与状态归属

当前适配目标是 `codex-cli 0.177.3` 导出的协议。[Codex app-server 指南](https://developers.openai.com/codex/app-server/) 介绍连接生命周期。已安装的二进制文件导出的实验性接口还定义了项目归属、分区和设置等功能。升级 Codex 时这些接口可能发生变化。

| 操作 | 客户端行为 |
| --- | --- |
| 连接 | 浏览器打开经过认证的同源 WebSocket，主机将升级请求转给配置的 Unix 套接字。每个标签页发送带有 `experimentalApi` 的 `initialize` 请求，收到回复后发送 `initialized`。 |
| 项目与分区 | 侧边栏根据 `project/list` 和 `threadSection/list` 显示项目和分区，保留分区归属和明确指定的项目 ID。未指定项目的对话按工作目录与项目根目录精确匹配。若多个项目匹配，优先选择根目录最少的项目，数量相同则按服务器顺序选择。没有匹配项的对话留在“对话”中。侧边栏合并同名且根目录及其顺序相同的空项目副本。各个 `thread/list` 筛选条件使用独立的游标。新建对话时，客户端会发送所选项目、工作目录和工作区根目录。 |
| 对话与历史 | `thread/start`、`thread/resume` 和 `thread/turns/list` 提供实时状态与历史轮次。重新加载后，轮次和各项内容仍保留原 ID。客户端合并重叠的分页、增量数据和结束通知。旧版对话也可直接返回历史记录。 |
| 模型与模式 | `config/read` 提供项目的实际默认值，`model/list` 提供模型名称、推理强度、图片支持和服务等级。权限与协作模式各自查询。通过 `thread/settings/update` 更改现有对话的设置。 |
| 发送消息 | `turn/start` 发送文本、图片和所选 skill。运行期间可通过 `turn/steer` 并指定当前轮次 ID 来引导，或通过 `turn/interrupt` 中断。界面显示公开消息、推理摘要、命令输出、计划、变更、工具调用和 Codex 返回的 token 用量。 |
| 计划模式 | 在输入区选择计划模式，或输入 `/plan` 后跟任务内容。点击计划标签或输入 `/plan off` 回到默认模式。Codex 提供预设并保存对话模式。 |
| 排队与引导 | 运行中按 Enter 将消息加入原生队列，按 Ctrl/Cmd+Enter 引导当前轮次。输入区菜单可以交换这两种行为。DSH 队列面板可列出、启动和移除待处理消息。重新加载后由服务器保留队列。 |
| Subagent | 点击共享的 agent 行可打开 Codex 子对话。目录按父对话 ID 查询，包括当前历史页以外启动的 subagent。点击“父对话”即可返回。是否显示只读输入区取决于 Codex 是否允许直接输入。 |
| 问题 | `item/tool/requestUserInput` 打开共享的分页问题卡片。每条回答保留问题 ID 和 Codex 发来的完整选项标签。私密自由文本使用密码输入框。 |
| 对话操作 | 侧边栏支持搜索、归档和恢复对话。对话菜单支持改名、分叉、压缩、移至其他项目或分区，以及在对话内审查未提交的变更。 |
| Codex 发来的请求 | 命令和文件审批、额外权限、用户问题和 MCP 信息征集均使用服务器请求 ID 在原 WebSocket 上应答。侧边栏可进入其他对话中待处理的请求。未知回调返回方法错误。 |
| 断线 | 客户端拒绝未完成的调用，逐步延长重连间隔，再从 Codex 读取所选对话。若操作结果不明，请先核对服务器状态再提交。 |
| 账户 | 侧边栏读取服务器的账户状态。服务器要求 OpenAI 认证时可用设备码登录。模型提供商的凭据由服务器保管。 |

浏览器临时保存当前选择、展开的分组和未发送的草稿。Codex 保存对话数据并执行 agent。DSH 主机负责 Web 会话、来源检查和套接字生命周期。传输层支持双向背压，DSH 撤销会话后会关闭连接。套接字路径由主机管理员指定。客户端提供的端点、认证 cookie 和 DSH 访问令牌不会转发给上游。

<a id="maintenance"></a>
## 维护

模型选择按钮、计划标签、问题卡片、队列面板、发送与停止按钮、subagent 行和只读输入区均位于 `@deepseek-ai/dsh-client-ui-primitives`，由两个 profile 共用。请将协议操作留在 Codex 组合包中，将 DSH 会话操作留在原插件中。修改共享组件时需测试两个 profile。

主机入口和 `src/tunnel.ts` 负责传输。浏览器 RPC 客户端负责握手、双向请求 ID 和断线重连。导航与工作区状态模块负责目录查询、订阅和写操作。组件通过普通 DSH 插槽读取状态。CLI 和组合包注册表选择 profile。Web 模块配置指定浏览器入口并加载所声明的依赖，因此 DSH 工作区初始化和快捷键仍由原聊天 profile 管理。

仓库中的协议类型由 Codex 导出的 TypeScript 生成。生成器会追踪所选原生方法、通知和服务器请求依赖的类型声明。生成代码适用 OpenAI 的 Apache-2.0 许可证，见 `CODEX-LICENSE`。切换目标版本时，用相应的二进制文件重新生成类型，检查方法和类型变更，然后运行协议测试。

```sh
node packages/bundle/codex-app/scripts/generate-protocol.mjs
DSH_TEST_CODEX_BIN="$(command -v codex)" pnpm exec vitest run packages/bundle/codex-app/tests packages/util/official-bundles/tests
```

可选的原生测试会创建隔离的 Codex 主目录和仅监听回环地址的 Responses 服务，通过浏览器同款 WebSocket 传输发送消息、切换模型，并在第二条连接上检查恢复的对话。其他测试覆盖历史合并、请求方向、断线和套接字撤销。

浏览器冒烟测试会自行启动 DSH 与 Codex 实例，在 Chromium 中创建项目，验证模型、推理强度、计划模式、问题应答、刷新页面、子对话导航、排队、引导和中断。测试使用本地 Responses 服务，不调用付费模型。请安装 Playwright 的 Chromium 构建，或将 `DSH_TEST_CHROMIUM` 指向已有的 Chromium 可执行文件。若有多个 Node 构建，使用 `DSH_TEST_NODE_BIN` 指定启动 DSH 的运行时。

```sh
DSH_TEST_CODEX_BIN="$(command -v codex)" pnpm exec vitest run --config vitest.web.config.ts apps/web/tests/codex-profile.e2e.ts
```

<a id="model-experience"></a>
## 模型体验

### 用户输入与协作

#### 模型看到什么

该 profile 通过 `turn/start` 或 `turn/steer` 向 Codex 传递消息、所选 skill 和图片。Codex 提供模型指令，应用所选协作模式，并处理工具请求的回答。

#### Token 影响

该 profile 不额外添加固定提示词。输入开销取决于提交的内容和 Codex 组装的上下文。

#### KV Cache 影响

浏览器不发送缓存键。缓存能否复用取决于 Codex 和模型提供商。

<a id="known-limitations-and-deferred-work"></a>
## 已知限制与延期工作

- 此 profile 要求 app-server 支持上述实验性接口，DSH 守护进程还须能访问服务器的 Unix 套接字。
- 此 profile 暂不支持桌面系统集成、实时语音、外部凭据回调及客户端动态工具执行。
- 在这里可以拒绝 OpenAI 用户验证请求。完成验证需使用支持该流程的客户端。

<a id="dev-note"></a>
### 开发备注

如果套接字升级失败，请在前端服务自身的文件系统命名空间内检查符号链接的实际目标。在交互式终端中可用的路径，对守护进程而言仍可能是失效链接。

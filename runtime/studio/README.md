# AgentStudio 本地运行时（studio-runtime）

本目录保存 AgentStudio 的启动/停止脚本、复现脚本、导入快照、请求记录与日志。**不包含任何 API Key**；密钥只存在于 `runtime/secrets/deepseek.key`（源）与 `atlas-agent-studio/.data/store.json`（Studio 明文存储，服务端设计如此，勿提交/外传）。

- 服务地址：<http://127.0.0.1:3000>（仅回环监听，未设 `ATLAS_TOKEN`；API 需 `X-Atlas: 1`）
- 代码版本：`atlas-agent-studio` main `57db1ad`（未修改任何源码；`git status -- src sandbox web test` 为空）
- 当前进程：pid 见 `studio.pid`（2027-01-01 由根会话在完全权限下重启，pid=10432）
- 模型：别名 `deepseek-v41-flash-1214` → `chat=deepseek-flash`，`baseUrl=https://api.deepseek.com/v1`，`embedding=""`，`hasKey=true`
- 资产：TelecomAtlas、AtlasEnterprise、Atlas43Lab、AtlasEnterprise-Candidate 四个工程 + TelecomOntology 知识库
- 实测：10 次真实 DeepSeek 请求成功（含 Hook→OpenCode→MCP→工作流/脚本、子智能体委托），另 1 条为旧沙箱下的 `spawn EPERM` 环境失败记录

## 为什么必须由「完全权限」会话启动

Studio 的 `src/pool.js` 用带 pipe 的 `spawn` 启动 `sandbox/worker.js`（`execFile` 管道给 OpenCode），而 DSH 的 Windows workspace-write 沙箱禁止带 pipe 的进程创建（`spawn-test.mjs` 可复现：`spawn EPERM`）。因此：

- 在旧沙箱内启动的 Studio 一切 API 正常，但 `POST /api/run/*` 只返回 `{"error":"spawn EPERM"}`；
- 必须由 **danger-full-access 会话** 启动 Studio（本项目由根会话在 2027-01-01 14:34 左右用 `start.ps1 -Restart` 启动，pid 10432）。子会话/普通 workspace-write shell 无法代为启动。
- 启动进程由 DSH 后台 job 持有（根会话里的 job，例如 `pwsh-6596b6190fd64d22`），**不要 kill 该 job**，否则 Studio 随之停止。
- 没有修改 `pool.js` / `worker.js` / `mcp.js` 的 IPC 协议，也不需要 CUA 或计划任务。

## 文件

| 文件 | 用途 |
| --- | --- |
| `start.ps1` | 以本地沙箱模式启动 Studio：停旧进程、设环境变量、`Start-Process node src/server.js`、写 `studio.pid`、等待 `/api/state` 就绪。`-Restart` 先停旧进程。 |
| `stop.ps1` | 停止 `studio.pid` 记录的 Studio 及其直接子进程。 |
| `spawn-test.mjs` | 探测当前 shell 是否允许带 pipe 的 `spawn`（判断能否在此会话启动 Studio）。 |
| `bootstrap.mjs` | 通过 API 注册 DeepSeek 模型、导入 4 个资产 zip 并保存工程、注册 TelecomOntology 知识库；密钥只从 `../secrets/deepseek.key` 读取，不打印。 |
| `run-request.mjs` | 发起一次 `POST /api/run/:project/:agent`，打印 HTTP/耗时/trace/tool_calls/输出，并把完整响应写入 `runs/`。 |
| `run-suite.ps1` | 顺序复跑报告中的 10 条真实请求（遵守 AmountReview max=1、BillingNavigator max=2）。 |
| `bootstrap-result.json` | 脱敏的模型/工程/知识库摘要。 |
| `imports/*.json` | `POST /api/import` 返回的工程快照（导入时 4 个包均原样通过校验）。 |
| `runs/*.json` | studio-runtime 每次真实运行的完整记录（id、output、error、duration、trace、tool_calls、raw_db_data）；其他 agent 的请求记录在 `.data/store.json` 的 `runs` 中。 |
| `logs/` | `studio.out.log` / `studio.err.log`（Studio 进程输出）、`install-*.log`、`build.log`、`bootstrap.log`、`first-run.log` 与各次请求日志（`run-*.log`）。 |
| `sessions/` | 沙箱会话目录（`ATLAS_SESSION_ROOT`；每次运行一个 `atlas-session-<pid>-<n>`，含 AGENTS.md/opencode.json/home/tmp，不含真实密钥）。 |
| `sandbox-deps/` | 安装 `quickjs-emscripten@0.32.0` + `opencode-windows-x64@1.19.6` 的临时工程，已复制到 `atlas-agent-studio/sandbox/node_modules/`。 |

## 启动 / 停止（在完全权限的根会话执行）

```powershell
# 启动或重启（后台 job 会因 node 子进程常驻，属正常；不要 kill）
powershell.exe -NoProfile -ExecutionPolicy Bypass -File 'D:\GitSpace\Atlas\runtime\studio\start.ps1' -Restart

# 健康检查
Invoke-WebRequest http://127.0.0.1:3000/api/state -Headers @{'X-Atlas'='1'} -UseBasicParsing

# 停止
powershell.exe -NoProfile -ExecutionPolicy Bypass -File 'D:\GitSpace\Atlas\runtime\studio\stop.ps1'
```

`start.ps1` 关键环境变量：`ATLAS_SANDBOX_LOCAL=1`、`ATLAS_SESSION_ROOT=runtime/studio/sessions`、`HOST=127.0.0.1`、`PORT=3000`、`ATLAS_OPENCODE_BIN=atlas-agent-studio/sandbox/node_modules/opencode-windows-x64/bin/opencode.exe`；`ATLAS_DATA` 默认 `atlas-agent-studio/.data`。

## 安装与构建（已完成，可复现）

```powershell
$node = 'C:\Users\WIN\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe'
$pnpm = 'C:\Users\WIN\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\pnpm\bin\pnpm.mjs'

# 根依赖（hoisted 以兼容 Vite/ESM；不生成 pnpm-lock）
Set-Location D:\GitSpace\Atlas\atlas-agent-studio
& $node $pnpm install --config.node-linker=hoisted --lockfile=false
& $node node_modules\vite\bin\vite.js build    # -> dist/index.html + assets（rolldown 有 "use client" 非致命告警）

# 沙箱依赖（Windows 版 OpenCode 不在 sandbox/package.json 里，单独装在 scratch 后复制）
Set-Location D:\GitSpace\Atlas\runtime\studio\sandbox-deps
& $node $pnpm install --config.node-linker=hoisted --lockfile=false
Copy-Item quickjs-emscripten,quickjs-emscripten-core,@jitl,opencode-windows-x64 'D:\GitSpace\Atlas\atlas-agent-studio\sandbox\node_modules' -Recurse
```

版本：express 5.3.0、zod 4.6.7、vite 8.4.6、react 19.3.1、@xyflow/react 12.12.1、lucide-react 1.98.0、fflate 0.8.4、quickjs-emscripten 0.32.0、opencode-windows-x64 1.19.6。

## 模型与资产（`bootstrap.mjs`，已执行）

```powershell
# 需要 Studio 已就绪；密钥从 runtime/secrets/deepseek.key 读取，不落日志
& $node D:\GitSpace\Atlas\runtime\studio\bootstrap.mjs
```

- `PUT /api/models`：`{name:"deepseek-v41-flash-1214", baseUrl:"https://api.deepseek.com/v1", chat:"deepseek-flash", embedding:"", apiKey:<from file>}`
  （别名沿用资产包 `models-sanitized.json` 的 `deepseek-v41-flash-1214`，这样导入的 Agent 无需改 `model` 字段；真实 API 模型为 `deepseek-flash`。`/v1/models` 实测返回 `deepseek-flash`、`deepseek-v4-pro`。）
- `POST /api/import` → 绑定模型 → `POST /api/projects`：TelecomAtlas、AtlasEnterprise、Atlas43Lab、AtlasEnterprise-Candidate。
- `PUT /api/libraries`：TelecomOntology（`model=demo`，hash-512，167 条；这 4 个工程均 `permissions.knowledge=false`，未被引用）。

## 复跑真实请求

```powershell
$node = 'C:\Users\WIN\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe'
& $node D:\GitSpace\Atlas\runtime\studio\run-request.mjs TelecomAtlas BillingNavigator '客户 CUS_001 的账单'
& $node D:\GitSpace\Atlas\runtime\studio\run-request.mjs TelecomAtlas AmountReview '账单 INV_001 金额=29.51'
# 或一次跑完 10 条：
powershell.exe -NoProfile -ExecutionPolicy Bypass -File D:\GitSpace\Atlas\runtime\studio\run-suite.ps1
```

注意：`AmountReview` 的 `sandbox.max=1`，并发调用会得到“该智能体沙箱处于满载状态”；请顺序或并发 1。`BillingNavigator` max=2。完整报告见 `../../reports/studio-runtime.md`。

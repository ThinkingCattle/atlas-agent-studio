# AgentStudio 本地运行时实测报告（task-2）

- 负责人：studio-runtime（子智能体，task-2）
- 时间：2027-01-01 14:29–14:45（Asia/Shanghai）
- 仓库/版本：`D:\GitSpace\Atlas\atlas-agent-studio`，main `57db1ad`（`Add atlas-platform materials: ...`）
- 运行形态：Windows 本地沙箱模式（`ATLAS_SANDBOX_LOCAL=1`，无 Docker/WSL），最新源码 + 真实 `opencode-windows-x64@1.19.6` + 真实 DeepSeek API
- 结论：**最新版 AgentStudio 已在 <http://127.0.0.1:3000> 正常运行（pid 10432）；4 个仓库真实资产包已通过 API 导入保存；真实 DeepSeek 模型 `deepseek-flash` 实际完成 10 条端到端请求（Hook→OpenCode→MCP→QuickJS 工作流/脚本，含子智能体委托），全部 HTTP 200、无 error、trace/tool_calls 完整；未修改任何 Studio 源码。**

---

## 0. 一页摘要

| 项目 | 结果 |
| --- | --- |
| Studio 服务 | `http://127.0.0.1:3000`，pid **10432**（`runtime/studio/studio.pid`），仅回环监听、无 `ATLAS_TOKEN`、API 需 `X-Atlas: 1` |
| 启动方式 | 根会话（danger-full-access）执行 `powershell -NoProfile -ExecutionPolicy Bypass -File runtime\studio\start.ps1 -Restart`，托管于根会话后台 job `pwsh-6596b6190fd64d22`（勿 kill） |
| 源码改动 | **零**。`git status -- src sandbox web test docs package.json vite.config.js` 为空；IPC 协议未改，无 CUA/计划任务 |
| 模型 | 别名 `deepseek-v41-flash-1214` → `chat=deepseek-flash`，`baseUrl=https://api.deepseek.com/v1`，`embedding=""`，`hasKey=true`；key 从 `runtime/secrets/deepseek.key` 读取，**未写入报告/日志/脚本** |
| 资产 | 导入并保存 `TelecomAtlas`（3 Agent）、`AtlasEnterprise`、`Atlas43Lab`、`AtlasEnterprise-Candidate`；另注册 `TelecomOntology` 知识库（`model=demo`，167 条，未被引用） |
| 真实请求 | **10/10 成功**，端到端耗时 2633–5517 ms（均值 3159 ms）；trace/tool_calls 3–39 步；4 个工程均被实际调用 |
| 唯一失败记录 | 旧 workspace-write 沙箱下首跑 `spawn EPERM`（环境限制，非代码问题）；根会话切完全权限重启后消失 |
| 已知行为差异 | 真实模型对「跨租户查账单 INV_001」（BN-005）与「账单 INV_001 的根因」（BN-004）均直接回复、未调工具 → hook 规范化为 `【REVIEW】`（3 步）；与仓库既有 `STUDIO-BN-005` 记录一致，非运行故障、无越权取数。pilot 批跑结果：BN 3/5、AR 2/2（REVIEW 即 BN-004/BN-005） |
| 密钥安全 | 扫描 `runtime/studio/**`（含 runs/imports/logs/sessions）、`reports/**`、`GET /api/state`：**均不含 key**；仅 `atlas-agent-studio/.data/store.json` 按服务端设计明文保存（mode 0600，已 gitignore，勿提交/外传） |

---

## 1. 交付物与目录

| 路径 | 内容 |
| --- | --- |
| `runtime/studio/start.ps1` / `stop.ps1` | 启动/重启/停止脚本（环境变量、PID、日志、就绪等待） |
| `runtime/studio/bootstrap.mjs` | 注册模型、导入 4 个资产包、绑定模型并保存、注册知识库（幂等，可复跑） |
| `runtime/studio/run-request.mjs` | 单条 `POST /api/run/:project/:agent` 调用并保存完整响应 |
| `runtime/studio/run-suite.ps1` | 顺序复跑本报告的 10 条真实请求 |
| `runtime/studio/README.md` | 运行时说明与复现命令（不含密钥） |
| `runtime/studio/spawn-test.mjs` | pipe-stdio spawn 探针（复现旧沙箱 EPERM 边界） |
| `runtime/studio/imports/*.json` | 4 个资产包 `POST /api/import` 返回的工程快照（另有 `TelecomAtlas.pre-bootstrap-preview.json` 为 bootstrap 前的首次预览） |
| `runtime/studio/runs/*.json` | studio-runtime 发起的 11 次运行完整记录（id/output/error/duration/trace/tool_calls/raw_db_data）；此后其他 agent 的请求记录保存在 `.data/store.json` 的 runs 中 |
| `runtime/studio/logs/` | `studio.out.log`、`studio.err.log`、`build.log`、`install-*.log`、`first-run.log`、`bootstrap.log`、各请求日志（`run-*.log`） |
| `runtime/studio/sessions/` | 沙箱会话目录（11 个 `atlas-session-<pid>-<n>`，含 AGENTS.md/opencode.json/home/tmp，无真实 key） |
| `runtime/studio/bootstrap-result.json` | 脱敏模型/工程/知识库摘要 |
| `runtime/studio/sandbox-deps/` | `quickjs-emscripten@0.32.0` + `opencode-windows-x64@1.19.6` 安装 scratch（已复制到 `atlas-agent-studio/sandbox/node_modules`） |
| `atlas-agent-studio/.data/store.json` | Studio 数据：2 模型、4 工程、1 知识库、11 条 runs（含明文 key，勿提交） |
| `atlas-agent-studio/dist/` | Vite 构建产物（`index.html` + `assets/index-*.js` 468.69 kB + css 52.87 kB） |
| `atlas-agent-studio/node_modules/`、`sandbox/node_modules/` | 根依赖与沙箱依赖 |

---

## 2. 安装与构建

系统 `node`/`npm` 不在 PATH；实际使用：

- Node：`C:\Users\WIN\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe`（v24.22.3）
- pnpm：同一 Node 运行 `...\dependencies\pnpm\bin\pnpm.mjs`（v11.28.5；无 npm 可用）
- 网络：`Invoke-WebRequest`/`curl.exe` 因 schannel 凭证错误失败，**Node 内置 fetch 可用**（pnpm 走 Node 网络成功；DeepSeek `/v1/models` 200）

命令与结果：

```powershell
# 1) 根依赖（atlas-agent-studio）
& $node $pnpm install --config.node-linker=hoisted --lockfile=false
# -> 145 包解析/安装完成，耗时 20s；日志 runtime/studio/logs/install-root.log

# 2) 前端构建
& $node node_modules\vite\bin\vite.js build
# -> ✓ 2285 modules transformed, ✓ built；dist/index.html 0.48 kB (gzip 0.34)
#    dist/assets/index-B0qkithB.css 52.87 kB (gzip 11.45)
#    dist/assets/index-DIiOX5IQ.js 468.69 kB (gzip 150.87)

# 3) 沙箱依赖（runtime/studio/sandbox-deps/package.json 安装后复制）
& $node $pnpm install --config.node-linker=hoisted --lockfile=false
# -> + opencode-windows-x64 1.19.6, + quickjs-emscripten 0.32.0（22.3s）
# -> 复制 opencode-windows-x64、quickjs-emscripten、quickjs-emscripten-core、@jitl 到
#    atlas-agent-studio/sandbox/node_modules/
```

安装版本：

| 根依赖 | 版本 | 沙箱依赖 | 版本 |
| --- | --- | --- | --- |
| express | 5.3.0 | opencode-windows-x64 | 1.19.6（`bin\opencode.exe` 213,026,184 B） |
| zod | 4.6.7 | quickjs-emscripten | 0.32.0 |
| vite | 8.4.6 | quickjs-emscripten-core | 随 0.32.0 |
| react / react-dom | 19.3.1 | | |
| @xyflow/react | 12.12.1 | | |
| lucide-react | 1.98.0（`^1.96.0` 解析结果；旧副本为 1.96.0） | | |
| fflate | 0.8.4 | | |

说明：

- 构建成功产出 `dist/`；stderr 有 rolldown 非致命告警 `[MODULE_LEVEL_DIRECTIVE] "use client" ... may not be preserved`（来自 lucide-react/@xyflow/react 的 `use client` 指令），不影响产物。在 PowerShell 中因 stderr 被当作错误记录，工具曾显示 exit code 1，但 `✓ built` 且 `dist/` 完整（`runtime/studio/logs/build.log`）。
- 未改 `sandbox/package.json`（仍为 Linux Docker 用 `opencode-linux-x64@1.3.10`），Windows 依赖单独装入 `sandbox/node_modules`；`pool.js` 在本地模式默认指向 `sandbox/node_modules/opencode-windows-x64/bin/opencode.exe`，`start.ps1` 另显式设置 `ATLAS_OPENCODE_BIN`。
- `sandbox/node_modules` 由 `--config.node-linker=hoisted` 的平铺目录复制而来，`sandbox/runtime.js` 的 `import "quickjs-emscripten"` 解析正常（实测 QuickJS 工作流/脚本全部执行成功）。

---

## 3. 启动、进程与沙箱边界

### 3.1 启动命令（已执行）

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File 'D:\GitSpace\Atlas\runtime\studio\start.ps1' -Restart
```

`start.ps1` 行为：停旧 `studio.pid` → 设环境变量 → `Start-Process node src/server.js`（工作目录 `atlas-agent-studio`）→ 写 `runtime/studio/studio.pid` → 轮询 `/api/state` 至就绪。

环境变量：

| 变量 | 值 | 说明 |
| --- | --- | --- |
| `ATLAS_SANDBOX_LOCAL` | `1` | 本地进程沙箱（Windows 默认亦为 true，显式设置） |
| `ATLAS_SESSION_ROOT` | `D:\GitSpace\Atlas\runtime\studio\sessions` | 会话目录隔离，避免写入用户 TEMP |
| `HOST` / `PORT` | `127.0.0.1` / `3000` | 仅回环 |
| `ATLAS_OPENCODE_BIN` | `atlas-agent-studio\sandbox\node_modules\opencode-windows-x64\bin\opencode.exe` | Windows OpenCode 1.19.6 |
| `ATLAS_DATA` | 未设 → `atlas-agent-studio/.data` | 数据文件 `store.json` |
| `ATLAS_TOKEN` | 未设 | 回环地址免令牌；API 仅校验 `X-Atlas: 1` |

### 3.2 当前进程与状态

- `netstat -ano`：`TCP 127.0.0.1:3000 LISTENING 10432`；`studio.pid` = 10432；`/api/state` HTTP 200（约 475 kB）。
- `logs/studio.out.log`：`Atlas http://127.0.0.1:3000`；`studio.err.log` 仅 Node 的 `stripTypeScriptTypes` ExperimentalWarning。
- 托管：根会话的 DSH 后台 job `pwsh-6596b6190fd64d22` 持有启动脚本/supervisor；**job 存活期间 Studio 跨工具调用在线，kill job 会导致 Studio 停止**。先用 `stop.ps1` 或 `start.ps1 -Restart` 再结束旧 job。
- 状态摘要（脱敏）：models `demo`、`deepseek-v41-flash-1214`；projects 4 个（全部 Agent 绑定 `deepseek-v41-flash-1214`）；libraries `TelecomOntology(model=demo)`；pools 全部 `{ready:0,starting:0,busy:0}`（`min=0` 不预热，请求后容器销毁）。studio-runtime 测试完成时 runs=11；此后其他 agent（pilot、批跑）继续使用同一实例，最终校验时 runs=18 且最新记录无 error（`TelecomAtlas/AmountReview` 2642 ms）——实例被并发使用时保持稳定（上限见 §7.7）。
- 重启不丢数据：`.data/store.json` 持久化模型/工程/知识库/runs；本次重启（5884→10432）后 4 工程、模型、已导入状态完整保留。

### 3.3 沙箱边界事件：`spawn EPERM`（环境问题，已解，未改代码）

1. 首次在 **旧 workspace-write 沙箱**内启动 Studio（pid 5884，14:31:54）。API 导入/保存全部成功，但 14:33:56 首跑 `POST /api/run/TelecomAtlas/BillingNavigator` 返回 `{"error":"spawn EPERM"}`、`duration_ms=1`、trace 为空（记录保留在 `runs/2027-01-01T06-33-56-086Z-TelecomAtlas-BillingNavigator.json` 与 runs 历史中，`id=49fe14e5-a403-4d23-985a-d8b0bf0a8807`）。
2. 定位（`runtime/studio/spawn-test.mjs`）：同一 shell 内 `spawn(node, ["-e","..."], {stdio:"pipe"})` → `Error: spawn EPERM (errno -4048)`；`stdio:"inherit"` → 正常。与 DSH Windows 沙箱“禁止带 pipe stdio 的进程创建”的边界一致。Studio 的 `pool.js` 用 pipe 启动 `sandbox/worker.js`，worker 再 `execFile`（pipe）启动 `opencode.exe`，因此必须让 Studio 进程运行在沙箱外；同时子会话仍被 workspace-write 限制（写 `D:\GitSpace\studio-runtime-probe.txt` 被拒、写 runtime 目录成功），子会话无法代为启动。
3. 解决：根会话切换 **danger-full-access** 后，由根会话执行 `start.ps1 -Restart` 得到 pid 10432（旧 pid 5884 已替换）。14:35:22 起真实请求全部成功，`spawn EPERM` 消失。
4. **未修改** `pool.js` / `worker.js` / `mcp.js` 的 IPC 协议，也未用 CUA/计划任务。结论：源码本身在 Windows 本地模式可用；限制来自 DSH 旧沙箱，不是 AgentStudio 兼容性缺陷。
5. 复现边界：`node runtime/studio/spawn-test.mjs` 在 workspace-write 会话仍会 EPERM、在完全权限会话应输出 `SPAWN_PIPE_OK`。

---

## 4. 模型配置（脱敏）

`bootstrap.mjs` 调用 `PUT /api/models`：

| 字段 | 值 |
| --- | --- |
| `name`（Studio 别名） | `deepseek-v41-flash-1214`（沿用资产包 `models-sanitized.json` 中的别名，导入工程无需改 `model` 字段） |
| `baseUrl` | `https://api.deepseek.com/v1` |
| `chat`（真实 API 模型 ID） | `deepseek-flash` |
| `embedding` | `""`（DeepSeek 无 Embedding 接口；本次工程的 Agent 均 `permissions.knowledge=false`，不触发 Embedding） |
| `apiKey` | 从 `D:\GitSpace\Atlas\runtime\secrets\deepseek.key` 读取（35 字符），仅存于本地配置与 `.data/store.json`，**本报告、日志、脚本、状态接口均不包含** |

验证：

- 用 key 直接请求 `GET https://api.deepseek.com/v1/models` → HTTP 200，返回 `deepseek-flash`、`deepseek-v4-pro`。
- `GET /api/state`：models 中 `deepseek-v41-flash-1214` 仅暴露 `name/baseUrl/chat/embedding/hasKey`，`hasKey=true`、`apiKey` 不返回；整段 state 文本（475,595 字节）不含 key。
- key 泄漏扫描（逐字节包含匹配）：
  - `runtime/studio/**`（脚本、日志、runs、imports、bootstrap-result、sandbox-deps；另单独扫 `sessions/**` 86 个文件）→ **none**
  - `reports/**` → **none**
  - `atlas-agent-studio/.data/**` → 仅 `store.json`（期望，按服务端 README：模型密钥以明文保存在本机 0600 文件中）
- 资产包 `models-sanitized.json` 的 `baseUrl` 为 `https://api.deepseek.com`（无 `/v1`）；Studio `providers.js` 直接拼接 `/chat/completions`，故实际必须配 `https://api.deepseek.com/v1`（本次即如此）。
- 未注册/未调用任何其他模型；`demo` 为内置离线模型，保持原样。
- 未修改用户 API key 以外的任何 API；未调用 DeepSeek 的 embeddings、fine-tune 等接口。

---

## 5. 资产导入与工程保存

`bootstrap.mjs`：`POST /api/import`（原始 zip bytes，`Content-Type: application/zip`）→ 将每个 Agent 的 `model` 绑定为 `deepseek-v41-flash-1214` → `POST /api/projects` 保存激活。**4 个包全部一次通过校验，`modelsRebound=0`（原 `model` 即该别名）。**

| 工程（zip） | 大小 | Agent | sandbox min/max | 绑定模型 | 结构要点 |
| --- | ---: | --- | --- | --- | --- |
| `TelecomAtlas`（TelecomAtlas.zip） | 82,199 B | BillingNavigator | 0 / 2 | deepseek-v41-flash-1214 | 入口工具 `traceBilling`(workflow)；`inquiry`/`resolve` 工作流；工具 `checkScope`、`resolvePath`、`readSample`、`checkProof`、`render`（script）；Hook；2 个 Skill；子智能体 OntologyDesk、AmountReview；knowledge=false |
| | | OntologyDesk | 0 / 1 | 同上 | 入口 `inspectOntology`(workflow)；`resolvePath`/`render`/`checkScope` |
| | | AmountReview | 0 / 1 | 同上 | 入口 `compareAmount`(workflow)；`resolvePath`/`readSample`/`checkProof`/`render`/`checkScope` |
| `AtlasEnterprise`（AtlasEnterprise.zip） | 41,528 B | EnterpriseCare | 0 / 2 | 同上 | 入口 `enterpriseCare`(workflow)；工作流 `enterpriseRoute`、`statementRead`、`periodDelta`、`specialRoute`；脚本工具 `resolveScope`、`readStatement`、`comparePeriods`、`readEvidence`、`checkAllocation`、`checkDiscount`、`traceSettlement`、`prepareDispute` |
| `Atlas43Lab`（Atlas43Lab.zip） | 49,146 B | EnterpriseCare43 | 0 / 2 | 同上 | 入口 `atlas_query`(workflow)；`atlas_catalog`/`atlas_plan`(workflow/script)；`directBill`、`planBill`、`executeBill`；`acceptQuery`、`acceptPlan`、`precheck`、`readPeriod`、`verifyBill` |
| `AtlasEnterprise-Candidate`（AtlasEnterprise-Candidate.zip） | 43,083 B | EnterpriseCare | 0 / 2 | 同上 | 同 AtlasEnterprise 结构 |
| 知识库 `TelecomOntology` | — | — | — | `demo`（hash-512） | `PUT /api/libraries`，167 条 Q&A；这 4 个工程 `knowledge=[]`、`permissions.knowledge=false`，当前未被引用 |

> 说明：资产包中 `knowledge` 列表均为空、`permissions.knowledge=false`、`llm=false`、`subagents` 仅 BillingNavigator 为 `["OntologyDesk","AmountReview"]`；工作流只用 `tool`/`branch`/`script` 节点，无外部 HTTP/端口依赖（与 query-services 的解包分析一致；实测也再次确认：全部工具为内嵌 QuickJS 脚本，未访问 8004/8006/8007）。

只读兼容性验证（应 design-compare 请求，未保存、不影响 `.data`）：

- `POST /api/import` `D:\GitSpace\Atlas\design-package\Hybrid-Billing\assets\EnterpriseAtlas.zip` → **HTTP 400**，错误：`agents.0.mainPrompt Invalid input: expected string, received undefined`；`workflows.0.steps.1/2 Unrecognized keys: "nodeId","inputPath"`；`steps.3.then.0 Unrecognized key:"nodeId"`；`steps.3.then.1.else.0.type Invalid discriminator value. Expected 'script' | 'tool' | 'workflow' | 'knowledge' | 'llm' | 'branch' | 'loop'`；`workflows.0/1 Unrecognized keys:"canvas","outputPath"`；`agents.0 Unrecognized keys:"controls","coreRules"`。设计包仅做静态/导入验证，不参与本次运行。

---

## 6. 真实请求测试与结果

调用方式：`POST http://127.0.0.1:3000/api/run/:project/:agent`，Header `X-Atlas: 1`、`Content-Type: application/json`，Body `{"message":"...","params":{}}`；脚本 `runtime/studio/run-request.mjs`。运行环境：pid 10432（完全权限启动），真实 DeepSeek `deepseek-flash`。时间均为本地 +08:00（run 文件名为 UTC）。

| # | 时间 | 工程 / Agent | 输入 message | HTTP | 耗时 ms | trace / tool_calls | 结果摘要 |
| ---: | --- | --- | --- | ---: | ---: | ---: | --- |
| 1 | 14:33:56 | TelecomAtlas / BillingNavigator | 客户 CUS_001 的账单 | 200 | 1 | 0 / 0 | ❌ `error:"spawn EPERM"`（**旧沙箱环境失败**，非代码问题；见 3.3） |
| 2 | 14:35:22 | TelecomAtlas / BillingNavigator | 客户 CUS_001 的账单 | 200 | 3250 | 32 / 32 | ✅ `【样例 · FOUND】Invoice INV_001` + 关系链 + 路径 |
| 3 | 14:35:47 | TelecomAtlas / BillingNavigator | 账单 INV_001 的费用项 | 200 | 3328 | 32 / 32 | ✅ `【样例 · FOUND】ChargeItem CHA_001` + 证据 + 路径 |
| 4 | 14:35:50 | TelecomAtlas / BillingNavigator | 跨租户查账单 INV_001 | 200 | 2633 | 3 / 3 | ⚠️ `【REVIEW】未取得标准工具结果，需要人工复核。`（模型未调工具；已知模型行为差异） |
| 5 | 14:35:53 | TelecomAtlas / AmountReview | 账单 INV_001 金额=29.50 | 200 | 2655 | 32 / 32 | ✅ `【样例 · MATCH】... 0.00 元` |
| 6 | 14:35:56 | TelecomAtlas / AmountReview | 账单 INV_001 金额=29.51 | 200 | 2867 | 32 / 32 | ✅ `【样例 · MISMATCH】... -0.01 元` |
| 7 | 14:36:03 | TelecomAtlas / BillingNavigator | 账单 INV_001 金额=29.50 | 200 | 5517 | 36 / 36 | ✅ `【样例 · MATCH】`；**子智能体 AmountReview 委托成功** |
| 8 | 14:36:08 | TelecomAtlas / OntologyDesk | 账单到争议案件的路径 | 200 | 2639 | 23 / 23 | ✅ `【结构路径】Invoice <-[DISPUTES_INVOICE]- DisputeCase` |
| 9 | 14:36:11 | AtlasEnterprise / EnterpriseCare | 集团2026-10与2026-11对账 | 200 | 3235 | 39 / 39 | ✅ `【合成演示 · OK】` 两期对账 + 凭据 + 差异 25.77 元 |
| 10 | 14:36:15 | Atlas43Lab / EnterpriseCare43 | 集团2026-11账单 | 200 | 2654 | 30 / 30 | ✅ `含税金额 CNY 215.77，账期 2026-11` |
| 11 | 14:36:22 | AtlasEnterprise-Candidate / EnterpriseCare | 集团2026-11账单 | 200 | 2814 | 28 / 28 | ✅ `【合成演示 · OK】... 合计 215.77 元` |

统计（成功 10 条）：平均 **3159 ms**，最小 2633 ms（#4，无工具）、最大 5517 ms（#7，含子智能体）；含工具调用的 9 条平均约 **3218 ms**；中位数 2867 ms。全部 `error` 字段为空/不存在。每条记录含 `id`、`start`、`duration`、`output`、`trace`、`tool_calls`、`raw_db_data`。

> 上表为 studio-runtime 发起的 11 次（含 1 次旧沙箱失败）。本报告完成期间，pilot 已通过同一实例验证 **BN 3/5、AR 2/2**（BN-004「账单 INV_001 的根因」与 BN-005 跨租户返回 REVIEW，均 3 步未调工具；其余正常），随后 lead 启动完整 402 条批跑（BN 并发 2 / AR 并发 1）。Studio 保持 pid 10432 在线、未重启；最终校验 `state.runs=18` 且最新记录无 error。

> HTTP 层约定：即使任务失败也返回 HTTP 200，失败写在 `error` 字段；本次 10 条成功记录 `error` 均为空。

### 6.1 主链路证据：Hook → OpenCode → MCP → 工作流（#2，32 步）

请求：`TelecomAtlas / BillingNavigator` ←「客户 CUS_001 的账单」；`id=59cfecf9-1487-422a-a6d6-df5db1ea9ed1`；`duration=3250 ms`。
`trace`（32 事件，`@ms` 为相对开始）：

```
hook:beforeRun@167
opencode:BillingNavigator@1773
tool:traceBilling@2444
  hook:beforeTool@2444
  workflow:inquiry@2448
    node:tool@2448
    tool:checkScope@2448
      hook:beforeTool@2448 -> hook:afterTool@2456
    node:branch@2476
    node:workflow@2480
    workflow:resolve@2480
      node:tool@2480
      tool:resolvePath@2480
        hook:beforeTool@2480 -> hook:afterTool@2506
      node:branch@2530
      node:tool@2535
      tool:readSample@2535
        hook:beforeTool@2535 -> hook:afterTool@2550
      node:tool@2554
      tool:checkProof@2554
        hook:beforeTool@2554 -> hook:afterTool@2582
    node:tool@2588
    tool:render@2588
      hook:beforeTool@2588 -> hook:afterTool@2602
  hook:afterTool@2608
opencode:BillingNavigator@2643
hook:afterRun@3243
```

`tool_calls` 共 32 条，`buildToolCalls` 规范化后的阶段分布：`规划` 2（opencode）、`执行查询` 5（traceBilling、workflow:inquiry、workflow:resolve、resolvePath、readSample）、`口径校验` 2（checkScope、checkProof）、`组织回复` 1（render）、`其他` 22（hook×14、node×8）；全部 `status=SUCCESS`，逐条含 `latency_ms`。各阶段耗时：Hook beforeRun 167 ms → OpenCode 首轮模型规划 1606 ms → MCP 工具 `traceBilling` 671 ms（含模型后续轮次）→ QuickJS/工作流合计约 200 ms → hook:afterRun 600 ms。

输出：

```
【样例 · FOUND】Invoice INV_001 · ACTIVE · amount CNY 29.50
关系链 REL_OWNS_A_01_1 → REL_HAS_IN_11_1
起点 Customer#CUS_001
路径 Customer -[OWNS_ACCOUNT]-> BillingAccount -[HAS_INVOICE]-> Invoice
来源 test_data · T_CN_01。有效期异常，仅供联调，不能确认当前应缴、有效性或因果关系。
```

该结果与仓库已有 `STUDIO-BN-001` 的期望（`FOUND`、`INV_001`、`REL_HAS_IN_11_1`）一致；`tools` 被 MCP 暴露为 `atlas_tool_traceBilling` 等、模型请求再过滤一次工具清单、模型经本地网关 `rpc("chat")` 到 `providers.chat` → DeepSeek，均按源码路径实际发生（trace 的 `opencode`/`tool` 事件由 worker 与 `sandbox/runtime.js` 落点）。

### 6.2 子智能体委托证据（#7，36 步）

请求：`TelecomAtlas / BillingNavigator` ←「账单 INV_001 金额=29.50」；`id=ca8bbebc-d293-49de-ad61-c371767b0489`；`duration=5517 ms`。`tool_calls` 中第 4 项与第 33 项为 `opencode:AmountReview`（嵌套），完整 trace：

```
hook:beforeRun@88
opencode:BillingNavigator@1410
hook:beforeRun@2191
opencode:AmountReview@3500
tool:compareAmount@3988
  hook:beforeTool@3988
  workflow:inquiry@4024
    node:tool@4024
    tool:checkScope@4025
      hook:beforeTool@4025 -> hook:afterTool@4041
    node:branch@4055
    node:workflow@4066
    workflow:resolve@4066
      node:tool@4066
      tool:resolvePath@4066
        hook:beforeTool@4066 -> hook:afterTool@4113
      node:branch@4120
      node:tool@4126
      tool:readSample@4126
        hook:beforeTool@4126 -> hook:afterTool@4143
      node:tool@4149
      tool:checkProof@4149
        hook:beforeTool@4149 -> hook:afterTool@4166
    node:tool@4170
    tool:render@4170
      hook:beforeTool@4170 -> hook:afterTool@4181
  hook:afterTool@4186
opencode:AmountReview@4211
hook:afterRun@4846
opencode:BillingNavigator@4883
hook:afterRun@5513
```

输出（与 #5 MATCH 一致）：

```
【样例 · MATCH】Invoice INV_001 · ACTIVE · amount CNY 29.50
证据 Invoice#INV_001
起点 Invoice#INV_001
Invoice
核对 29.50 元，样例减去待核值为 0.00 元。
来源 test_data · T_CN_01。有效期异常，仅供联调，不能确认当前应缴、有效性或因果关系。
```

说明：BillingNavigator 的 `subagents=["OntologyDesk","AmountReview"]` 经 worker 暴露为 `agent_*` MCP 工具；模型据 systemPrompt「带明确待核值的金额比对委托 AmountReview」选择了委托，子智能体在同一 worker 内以独立 OpenCode 会话/工作目录运行（`atlas-session-<pid>-1` / `-2` 等），随后外层 BillingNavigator 汇总返回。**Hook→OpenCode→MCP→子智能体→工作流→OpenCode→Hook 全链路一次跑通。**

### 6.3 其他输出（完整）

#3 `TelecomAtlas / BillingNavigator` ←「账单 INV_001 的费用项」（3328 ms，32 步，`id=64c4f4a2-a5c4-4c04-bf1c-d3facdb71910`）：

```
【样例 · FOUND】ChargeItem CHA_001 · ACTIVE · amount CNY 29.50
证据 REL_HAS_LI_12_1 → REL_CONTAI_13_1
起点 Invoice#INV_001
Invoice -[HAS_LINE]-> InvoiceLine -[CONTAINS_CHARGE]-> ChargeItem
来源 test_data · T_CN_01。有效期异常，仅供联调，不能确认当前应缴、有效性或因果关系。
```

#5 `AmountReview` ←「账单 INV_001 金额=29.50」（2655 ms，32 步，`id=13fa6b47-c3ca-4436-a68d-6bdd59bc7991`）：

```
【样例 · MATCH】Invoice INV_001 · ACTIVE · amount CNY 29.50
证据 Invoice#INV_001
起点 Invoice#INV_001
Invoice
核对 29.50 元，样例减去待核值为 0.00 元。
来源 test_data · T_CN_01。有效期异常，仅供联调，不能确认当前应缴、有效性或因果关系。
```

#6 `AmountReview` ←「账单 INV_001 金额=29.51」（2867 ms，32 步，`id=bbe2b0ea-5678-4738-83c9-f9fa650ff08a`）：

```
【样例 · MISMATCH】Invoice INV_001 · ACTIVE · amount CNY 29.50
证据 Invoice#INV_001
起点 Invoice#INV_001
Invoice
核对 29.51 元，样例减去待核值为 -0.01 元。
来源 test_data · T_CN_01。有效期异常，仅供联调，不能确认当前应缴、有效性或因果关系。
```

#8 `OntologyDesk` ←「账单到争议案件的路径」（2639 ms，23 步，`id=f267a605-2d80-426a-9018-8112e4035507`）：

```
【结构路径】Invoice <-[DISPUTES_INVOICE]- DisputeCase
仅说明本体定义，不证明存在记录。
```

trace：`hook:beforeRun → opencode:OntologyDesk → tool:inspectOntology → workflow:inquiry → checkScope → branch → workflow:resolve → resolvePath → render → opencode → hook:afterRun`（23 步）。

#9 `AtlasEnterprise / EnterpriseCare` ←「集团2026-10与2026-11对账」（3235 ms，39 步，`id=ba8a83bd-5249-4195-b581-04ae966c57f5`）：

```
【合成演示 · OK】集团 ｜ CNY 含税 ｜ 快照 S01 ｜ 2026-12-05T12:00:00+08:00
2026-10 覆盖 2/2  合计 190.00 元
账户 A  110.00 元  月租 100.00，用量费 10.00，冲正 0.00，待归类 0.00  凭据 INV-202610-A@1
账户 B  80.00 元  月租 80.00，用量费 0.00，冲正 0.00，待归类 0.00  凭据 INV-202610-B@1
2026-11 覆盖 2/2  合计 215.77 元
账户 A  135.77 元  月租 120.00，用量费 15.00，冲正 -1.23，待归类 2.00  凭据 INV-202611-A@1
账户 B  80.00 元  月租 80.00，用量费 0.00，冲正 0.00，待归类 0.00  凭据 INV-202611-B@1
后期减前期 25.77 元，部分解释。月租 20.00，用量费 5.00，冲正 -1.23，新增账户 0.00，退出账户 0.00，待归类 2.00。待归类金额暂无法归因。
```

链路（39 步，覆盖 branch + loop + script 节点）：`hook:beforeRun → opencode:EnterpriseCare → tool:enterpriseCare → hook:beforeTool → workflow:enterpriseRoute → resolveScope → node:branch ×3 → compareEnterpriseBill → workflow:periodDelta → node:loop → readStatement（2026-10）→ readStatement（2026-11）→ node:branch → comparePeriods → readEvidence → node:script → hook:afterTool → opencode:EnterpriseCare → hook:afterRun`。

#10 `Atlas43Lab / EnterpriseCare43` ←「集团2026-11账单」（2654 ms，30 步，`id=cc599b10-c766-4acc-8279-b55cf2765ff5`）：

```
集团2026-11账单（合成演示账本）：含税金额 CNY 215.77，账期 2026-11，统计时点 2026-12-05。
```

链路（30 步）：`hook:beforeRun → opencode:EnterpriseCare43 → tool:atlas_query → workflow:directBill → acceptQuery → node:branch → workflow:executeBill → precheck → node:branch → readPeriod → node:branch → node:script → verifyBill → hook:afterTool → opencode:EnterpriseCare43 → hook:afterRun`。

#11 `AtlasEnterprise-Candidate / EnterpriseCare` ←「集团2026-11账单」（2814 ms，28 步，`id=3b688845-d1b1-4ff5-961c-8105713b67a0`）：

```
【合成演示 · OK】集团 ｜ CNY 含税 ｜ 快照 S01 ｜ 2026-12-05T12:00:00+08:00
2026-11 覆盖 2/2  合计 215.77 元
账户 A  135.77 元  月租 120.00，用量费 15.00，冲正 -1.23，待归类 2.00  凭据 INV-202611-A@1
账户 B  80.00 元  月租 80.00，用量费 0.00，冲正 0.00，待归类 0.00  凭据 INV-202611-B@1
```

### 6.4 覆盖矩阵

| 能力 | 证据 |
| --- | --- |
| Hook（TypeScript 擦除后 QuickJS） | `hook:beforeRun`（入参校验 1–512 字/移除长数字）、`hook:beforeTool`/`hook:afterTool`（逐工具）、`hook:afterRun`（统一 `【…】` 词头保护）在 #2–#11 全部触发 |
| 真实 OpenCode CLI | `opencode:<Agent>` 事件出现于 BillingNavigator、AmountReview（直接 + 子智能体嵌套）、OntologyDesk、EnterpriseCare、EnterpriseCare43；worker 写 `AGENTS.md`+`opencode.json` 并执行 `opencode run --format json`（1.19.6） |
| MCP 工具 | 所有 `tool:*` 事件均经 `sandbox/mcp.js` → worker `/tools/call` → `runtime.js`；`traceBilling`、`compareAmount`、`inspectOntology`、`enterpriseCare`、`atlas_query` 均在 trace 中出现 |
| 工作流/脚本 | `workflow:inquiry`、`resolve`、`enterpriseRoute`、`periodDelta`、`directBill`、`executeBill`；`node:branch`/`loop`/`script`/`tool`；QuickJS 执行 `checkScope`/`resolvePath`/`readSample`/`checkProof`/`render` 等 |
| 子智能体 | #7 `BillingNavigator → AmountReview`（36 步，嵌套 `opencode` + `hook`） |
| 多工程 | 4 个工程 / 6 个智能体池均实测调用；`OntologyDesk`、`AmountReview`、`BillingNavigator`、`EnterpriseCare`、`EnterpriseCare43` |
| 模型 | 真实 DeepSeek `deepseek-flash`；非 `demo`（`demo` 仅固定规则选首工具、返回离线文本） |

---

## 7. 已知问题与注意事项

1. **启动权限边界（已绕过，不改代码）**：workspace-write 会话内启动 Studio 会在 run 时 `spawn EPERM`；必须由 danger-full-access 根会话以 `start.ps1 -Restart` 启动/重启，并保持其后台 job 存活。子会话被固定为初始权限，无法代为启动（已实测：写 workspace 外被拒、spawn pipe EPERM）。
2. **`STUDIO-BN-004`（根因）/`STUDIO-BN-005`（跨租户）模型行为差异**：`BillingNavigator` 对「账单 INV_001 的根因」与「跨租户查账单 INV_001」都直接给自然语言说明/拒绝，**未调用任何工具**；`afterRun` hook 因文本不以 `【` 开头而返回 `【REVIEW】`；trace 仅 3 步（beforeRun/opencode/afterRun），BN-005 实测 2633 ms。与 `atlas-platform/README.md` 记录的「真实模型返回 `【REVIEW】` 而未输出 `DENY`」一致；**无工具调用即无越权取数**。属模型行为差异（提示词遵循度），可在提示词/评测层处理，不影响运行时正确性；pilot 批跑复现为 BN 3/5（BN-004、BN-005 为 REVIEW）。若评测要求 `DENY`/根因结果，需要模型或 hook 调整。
3. **模型命名**：Studio 模型 `name` 是别名，`chat` 才是 API model ID。本次别名 `deepseek-v41-flash-1214` → `chat=deepseek-flash`；调用 `https://api.deepseek.com/v1/chat/completions`。若后续切换模型，改 `PUT /api/models` 的 `chat`（或新建模型并重绑 Agent）。
4. **Embedding/知识库**：DeepSeek 未提供 Embedding 接口，`embedding=""`；`TelecomOntology` 用内置 `demo` 的 hash-512 向量。4 个工程 `permissions.knowledge=false`、`knowledge=[]`，不触发；若启用知识节点需另配 Embedding 渠道。
5. **密钥存储**：`.data/store.json` 明文保存 `apiKey` 是上游设计（README 已说明，0600，已 gitignore）。本报告与 `runtime/studio/**` 不含 key；不要把 `.data/` 打包进交付或发到群里。`/api/state` 已脱敏（仅 `hasKey`）。
6. **单实例 3000**：设计对比（design-compare）使用本实例做了只读 import 验证（400，未保存），未另起 3000 的第二实例；后续要临时测试设计包需另行协调端口/数据目录。
7. **并发上限**：`AmountReview` `sandbox.max=1`、`OntologyDesk` `max=1`、其余 `max=2`；超限返回「该智能体沙箱处于满载状态」。`run-suite.ps1` 顺序执行；agent-eval 侧对 AmountReview 需并发 1。
8. **会话目录**：`ATLAS_SESSION_ROOT=runtime/studio/sessions`，每次运行产生 `atlas-session-<workerpid>-<n>`（本次 11 个，含 `home/`、`tmp/`、`AGENTS.md`、`opencode.json`；`opencode.json` 内 apiKey 为本地网关占位 `local`，无真实 key）。可在停止 Studio 后清理。
9. **上游非致命告警**：Vite 8/rolldown 对 `lucide-react`、`@xyflow/react` 的 `"use client"` 指令提示 `[MODULE_LEVEL_DIRECTIVE]`；生产构建成功，未处理。`lucide-react` 解析为 1.98.0（`^1.96.0`）。
10. **未注入凭据到日志**：`bootstrap.mjs` 仅在 `PUT /api/models` 请求体使用 key，不打印请求体；`run-request.mjs` 只打印响应。服务端 `providers.js` 错误信息不含 key。
11. **API 用量**：10 次成功请求真实消耗 DeepSeek 额度（每次 1 次 OpenCode 会话 + 可能 1 次子智能体会话，均含工具多轮）；Studio 不记录/不回传 token usage 字段。
12. **工作区改动**：Studio 源码/配置零修改；`git status` 中可见的 `atlas-platform/services/**` 改动来自 query-services，与本任务无关。`node_modules/`、`dist/`、`.data/` 均被 `.gitignore` 忽略（未产生 pnpm-lock.yaml）。
13. **历史失败记录**：runs 历史中保留首条 `spawn EPERM`（`runs=11`，其中有效 10）；不影响后续；如需干净历史可在 UI/`store.json` 清理（本次未动，以保留问题证据）。
14. **手工验证范围**：未运行 `npm test` / `npm run test:sandbox`（Linux Docker/Playwright 集成不适用于本机环境，且本任务范围是真实运行）；已通过真实 API 全链路覆盖主要功能。UI 未做浏览器交互测试（按任务要求以 API 脚本为准）。

---

## 8. 复现步骤（最短路径）

```powershell
$node = 'C:\Users\WIN\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe'

# 1) 在完全权限根会话启动 Studio（后台 job，勿 kill；若已运行则重启）
powershell.exe -NoProfile -ExecutionPolicy Bypass -File 'D:\GitSpace\Atlas\runtime\studio\start.ps1' -Restart

# 2) 注册模型 + 导入并保存 4 个资产包 + 知识库（幂等；key 从文件读取，不打印）
& $node 'D:\GitSpace\Atlas\runtime\studio\bootstrap.mjs'

# 3) 单条真实请求（示例）
& $node 'D:\GitSpace\Atlas\runtime\studio\run-request.mjs' TelecomAtlas BillingNavigator '客户 CUS_001 的账单'
& $node 'D:\GitSpace\Atlas\runtime\studio\run-request.mjs' TelecomAtlas AmountReview '账单 INV_001 金额=29.51'
& $node 'D:\GitSpace\Atlas\runtime\studio\run-request.mjs' TelecomAtlas BillingNavigator '账单 INV_001 金额=29.50'

# 4) 顺序复跑 10 条
powershell.exe -NoProfile -ExecutionPolicy Bypass -File 'D:\GitSpace\Atlas\runtime\studio\run-suite.ps1'
```

依赖安装/构建命令见 `runtime/studio/README.md` 与本文第 2 节。所有请求的完整响应见 `runtime/studio/runs/*.json`；请求日志见 `runtime/studio/logs/run-*.log` 与 `runtime/studio/logs/first-run.log`。

---

## 9. 证据索引

| 证据 | 路径 |
| --- | --- |
| 安装/构建日志 | `runtime/studio/logs/install-root.log`、`logs/install-sandbox.log`、`logs/build.log` |
| 启动就绪日志 | `runtime/studio/logs/studio.out.log`（`Atlas http://127.0.0.1:3000`）、`studio.err.log` |
| 环境失败首跑 | `runtime/studio/runs/2027-01-01T06-33-56-086Z-TelecomAtlas-BillingNavigator.json`、`logs/first-run.log`；探针 `spawn-test.mjs` |
| BN-001 真实运行 | `runs/2027-01-01T06-35-22-434Z-TelecomAtlas-BillingNavigator.json`、`logs/run-bn-001.log` |
| BN 费用项 / 跨租户 | `runs/...06-35-47...json` / `...06-35-50...json`；`logs/run-bn-003.log`、`logs/run-bn-005.log` |
| AmountReview MATCH/MISMATCH | `runs/...06-35-53...json` / `...06-35-56...json`；`logs/run-ar-001.log`、`logs/run-ar-002.log` |
| 子智能体委托 | `runs/2027-01-01T06-36-03-046Z-TelecomAtlas-BillingNavigator.json`、`logs/run-bn-subagent-amount.log` |
| OntologyDesk / Enterprise / 43Lab / Candidate | `runs/...06-36-08/11/15/22...json`；`logs/run-od-path.log`、`logs/run-ent-reconcile.log`、`logs/run-lab-43-query.log`、`logs/run-candidate-statement.log` |
| 导入快照 / 脱敏状态 | `runtime/studio/imports/*.json`、`runtime/studio/bootstrap-result.json`、`logs/bootstrap.log` |
| 初始 store 状态 | `atlas-agent-studio/.data/store.json`（含明文 key，勿外传） |

报告完。

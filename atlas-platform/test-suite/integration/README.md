# agent-eval ↔ Atlas Agent Studio 本地对接说明

## 服务地址

| 服务 | 地址 | 说明 |
| --- | --- | --- |
| agent-eval 前端 | http://127.0.0.1:5173/ | Vue SPA（Vite dev，`/api` 代理到 8000） |
| agent-eval 后端 API | http://127.0.0.1:8000/api/v1 | FastAPI；文档 `/api/v1/docs` |
| 平台管理员 | `admin` / `admin123` | 干净初始化（无 demo 业务数据） |
| Atlas Agent Studio | http://127.0.0.1:3000/ | 已导入 Atlas43Lab / TelecomAtlas / AtlasEnterprise / AtlasEnterprise-Candidate |
| GDE 批跑平台 | http://127.0.0.1:4310/ | 资产总览与批跑控制台 |
| PostgreSQL 18+（实际 19.0 二进制） | 127.0.0.1:5432 | 数据目录 `D:\Atlas\agent-eval-runtime\pgdata` |
| Memurai（Redis 兼容） | 127.0.0.1:6379 | winget 服务 `Memurai` |
| Mock Judge LLM | http://127.0.0.1:8001/v1 | 仅作本地裁判，`adjudge` 返回固定 94 分 |

## Studio 本地免 Docker 运行改造

本机无 Docker/WSL，因此给 `D:\Atlas\atlas-agent-studio` 增加了本地沙箱模式：

- `sandbox/node_modules` 安装 `quickjs-emscripten@0.32.0` 与 `opencode-windows-x64@1.19.6`；
- `src/pool.js`：`ATLAS_SANDBOX_LOCAL=1` 时直接 `spawn(process.execPath, sandbox/worker.js)`，不再调用 `docker run`；
- `sandbox/worker.js`：会话目录为 `<项目>/.sessions/atlas-session-<pid>-<n>`（可用 `ATLAS_SESSION_ROOT` 覆盖），并将会话内 `HOME` / `USERPROFILE` / `XDG_*` / `TEMP` / `TMP` 全部隔离到会话目录，避免 Temp 目录 EPERM 与共享 opencode 日志冲突；`ATLAS_OPENCODE_BIN` 指向 Windows OpenCode 可执行文件，MCP 使用当前 `process.execPath`；
- 启动命令（使用系统 Node；runtime 下的旧 Node 24 与 Bun/opencode 在本机 Temp 目录 mkdir 会 EPERM）：

```powershell
$env:ATLAS_SANDBOX_LOCAL = "1"
node src/server.js
```

## Studio 调用链接入批跑平台

- Studio `POST /api/run/:project/:agent` 响应新增：`trace` 事件带 `at`（相对开始毫秒）；`tool_calls`（按 trace 规范化的步骤，含 `kind/name/tool/phase/status/latency_ms`）；`raw_db_data = { trace, tool_calls }`。
- agent-eval 的 Studio 环境（`STUDIO-TELECOM-ONTO`=4、`STUDIO-TELECOM-AR`=5、`STUDIO-TELECOM-BN`=6）extractors 已改为 `final_answer=$.output`、`session_id=$.id`、`tool_calls=$.tool_calls`、`raw_db_data=$.raw_db_data`；执行详情「Agent 调用链」与裁判白盒取数即可看到完整 Studio 步骤链（如 `BillingNavigator` 正常运行为 32 步：hook→opencode→tool traceBilling→workflow inquiry→node→tool checkScope…）。
- Studio 模型 `deepseek-v41-flash-1214` 已切换到 DeepSeek 直连（`https://api.deepseek.com`，`chat=deepseek-flash`）。

Agent 仍执行真实的 Studio 工作流（QuickJS）、MCP 工具与 OpenCode CLI，只是模型使用 Studio 内置 `demo` 模型（固定规则选择首个工具）。

## agent-eval 中已配置的对接资产

- 业务域：`atlas-studio`（id=1），项目：`atlas-studio-dev`(1) / `atlas-studio-qa`(2)；对接数据建在 QA 项目。
- 模型：`STUDIO-MOCK-JUDGE`（JUDGE，OpenAI 兼容，指向 8001 Mock）。
- 环境 1：`STUDIO-TELECOM-BN`（id=1）
  - `POST http://127.0.0.1:3000/api/run/TelecomAtlas/BillingNavigator`
  - Header `X-Atlas: 1`，Body `{"message":"{{query}}","params":{}}`
  - 提取 `final_answer=$.output`、`session_id=$.id`
- 环境 2：`STUDIO-TELECOM-AR`（id=2）
  - `POST http://127.0.0.1:3000/api/run/TelecomAtlas/AmountReview`
- 用例 7 条（均绑定环境与 Mock 裁判）：
  - `STUDIO-BN-001..005`：关系查询 4 条（FOUND 主键/证据） + 越权拒绝 1 条（DENY）
  - `STUDIO-AR-001..002`：金额 MATCH / MISMATCH（差一分）
- 批跑任务（已实跑）：
  - Task 3：BillingNavigator 5 条，并发 2 → `5/5 PASS`，平均分 94，P95 ≈ 4.46s
  - Task 7：AmountReview 2 条，并发 1 → `2/2 PASS`，平均分 94，P95 ≈ 3.62s
- 注意：TelecomAtlas 的 `AmountReview` 在 Studio 中 `sandbox.max=1`，agent-eval 任务对该环境需设 `concurrency=1`（或调大 Studio 智能体沙箱上限），否则第二路会收到“该智能体沙箱处于满载状态”。

## 复杂业务场景用例（真实 NL→Cypher 8006）

- 环境 `TELECOM-CYPHER-AGENT`（DEV id=15）：`POST http://127.0.0.1:8006/run`，Body `{"query":"{{query}}"}`，提取 `final_answer=$.answer`、`session_id=$.id`、`raw_db_data=$.raw_db_data`（把真实 Cypher 与取数行喂给裁判，避免把真实附加字段误判为幻觉）。
- 25 条用例 `CYPHER-BIZ-001..025`，5 个主题各 5 条：投诉与争议溯源、欠费与催收链路、超套与资费核查、账单明细与金额对账、余额/信用/合同；均为 2–6 跳真实链路，数据源为 `telecom_billing_ontology_neo4j`（360 节点 / 94 边）。
- 文件：`cypher-biz-cases.mjs`（用例 + 真值 Cypher + 期望答案/must_contain）、`ae-cypher-biz-setup.mjs`（建环境与用例，幂等）、`ae-cypher-biz-run.mjs`（批跑并生成 `cypher-biz-report.md`）、`cypher-biz-state.json`、`cypher-biz-batch-state.json`。
- 模型通道：DashScope 免费额度耗尽且旧 key 被封锁后，8006 与裁判模型 `STUDIO-DEEPSEEK-JUDGE` 已切到 DeepSeek 直连（`https://api.deepseek.com`，model=`deepseek-flash`，key 取 `~/.local/share/opencode/auth.json` 的 `deepseek`）。8006 生成/摘要 `max_tokens` 分别为 2000 / 1200，schema 已注入中文实体名与关系名，生成结果会校验标签/关系名并自动重试一次。

## 复跑

- UI：登录 http://127.0.0.1:5173/ → 项目 `atlas-studio-qa`（QA 团队）→ 用例/任务/观测。
- 脚本：`integration/ae-setup.mjs`（幂等创建模型/环境/用例）、`integration/ae-run.mjs`（BN 任务）、`integration/ae-run-ar.mjs`（AR 单并发任务）。
- 重启顺序：Memurai 服务 → PostgreSQL（`pg_ctl -D D:\Atlas\agent-eval-runtime\pgdata start`，PATH 含 `D:\Atlas\agent-eval-runtime\pg-native\bin`）→ agent-eval API（backend venv uvicorn）→ Mock LLM（8001）→ agent-eval 前端（5173）→ Studio（3000，`ATLAS_SANDBOX_LOCAL=1`）→ GDE（4310）。

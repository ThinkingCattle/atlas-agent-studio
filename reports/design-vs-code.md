# 设计包 vs 最新代码：版本、架构、资产与用例兼容性对比

- 对比对象：`Atlas-Hybrid-Billing-Windows-x64.zip`（设计包） ↔ `atlas-agent-studio` 仓库（main@`57db1ad`、feature/studio-v2-runtime@`8b7a126`） ↔ 独立 `agent-eval`（master@`9deca16`）
- 报告日期：2027-01-01（Asia/Shanghai）
- 负责人：design-compare（task-1）
- 写入范围：仅 `reports/design-vs-code.md` 与 `runtime/compare/`；未改 `.data`、agent-eval 数据库、查询服务或任何资产包；未在报告中写入任何 API Key 或运行令牌。

> **测试边界（先说明）**
> 本次会话中，**实际端到端运行（真实 Windows 本地 OpenCode 1.19.6 + DeepSeek 真实调用 + 仓库真实资产/用例）的是 main@`57db1ad` 栈**，由 studio-runtime / eval-infra / query-services 完成（Studio 侧详见已落盘的 `reports/studio-runtime.md`；评测/查询服务以各 task 最终报告为准）。
> 本报告对设计包做的是：静态代码/文档对比、资产解包与双版本 schema 校验、设计 Studio 2.3 的隔离导入/目标注册、设计 Studio 2.3 的进程内单测基线、Optimizer 2.1 用例加载与本地金标复算。**设计 EnterpriseAtlas 未能在 main Studio 中导入，也没有在本机完成设计栈（Docker OpenCode + Hybrid 网关 + 880 条）的真实模型批跑**；原因见 §5、§6。设计包自带的 Windows 原生图库还存在未捆绑 OpenSSL 3 运行库的问题（§5.6）。

---

## 0. 结论速览

### 0.1 两个核心问题

| 问题 | 结论 |
| --- | --- |
| 1) main@`57db1ad`（Atlas 4.3/telecom）与 zip 的设计（Atlas 企业问账 3.1 / Hybrid-Billing）是同一产品线吗？ | **不是同一版本线，也不是同一套业务本体；但同源。** zip 里的 Studio 2.3 与仓库 **远端分支 `feature/studio-v2-runtime@8b7a126`（2027-01-01）逐字节一致（63 个受控文件）**，而 main 停在 2026-12-31 的 Atlas 4.3 平台资料 + 较旧 Studio（package 0.1.0）+ Windows 本地 OpenCode 改造。两条分支自 `b2eb5a0` 分叉：main 独有 3 个提交，feature 独有 5 个提交，互不包含。业务上，两者共享同一份 120 实体/47 关系原始 schema，但设计包把本体重构为 120 实体/250 关系（仅 48 个原始实体、32 个原始关系保留，其余仿真扩展），并增加 23 个列存实体、DuckDB + LadybugDB 双引擎、33,287 facts / 56,555 edges、880 条问账用例；main 是 47 关系、360 节点/94 边、仅 Cypher 仿真的电信本体测试体系。**可以说“同源分叉的两条产品线”，不能说“main 的最新版本就是设计包”或反之。** |
| 2) zip 的 `EnterpriseAtlas.zip` 能否被最新 Studio 导入并真实运行？`all.jsonl` 880 条能否直接导入 agent-eval？ | **导入 main@`57db1ad`：不能**（实测 HTTP 400，schema 严格拒绝 `mainPrompt` 缺失、`controls/coreRules`、`nodeId/inputPath/canvas/outputPath`、`business/checkpoint/assert` 等）。**导入设计 Studio 2.3（feature@`8b7a126`）：能**（解包校验通过；隔离实例 `POST /api/import` 200、`POST /api/projects` 200、`GET /api/targets/EnterpriseAtlas/BillingAdvisor` 200）。**真实运行**：设计 2.3 的真实模型只支持 Docker OpenCode（本机无 Docker），本地 quickjs 模式只接受 demo 模型；还需要 Hybrid-Billing 的只读宿主服务（3421，`atlas.resolve.v1`/`atlas.read.v1`）与 3420 Studio。main 栈没有这套协议，设计包也未在本机完成真实模型运行。`all.jsonl` **不能直接导入 agent-eval 1.2.0**：上游只接受 `.xlsx/.xlsm` 导入、不再提供 JSON 文件格式；字段模型和用例绑定也不同。**但 all.jsonl 是 Optimizer 2.1 `eval` 的合法输入**（实测 880/880 通过 `loadCases`，836 条 replay 输出与本地金标 836/836 通过 `grade`），设计包预期的桥接是 `Optimizer 2.1 → agent-eval 任务 → Studio 2.3 /api/eval`，不是直接导入。 |

### 0.2 关键数字对照

| 维度 | 设计包（2027-01-01） | main@`57db1ad`（2026-12-31） |
| --- | --- | --- |
| 产品自述 | Atlas 企业问账 3.1（Hybrid-Billing 3.1.0） | Atlas 4.3 电信计费本体（atlas-platform 资料总仓） |
| Studio 版本 | 2.3.0（feature@`8b7a126`） | 0.1.0（root `package.json`） |
| 真实模型执行 | Docker OpenCode；本地 quickjs 仅 demo | Windows 本地 OpenCode（`ATLAS_SANDBOX_LOCAL`，opencode-windows-x64@1.19.6）+ DeepSeek 已实测 |
| 治理/评测协议 | `/api/targets`、`/api/eval`、运行令牌、幂等键、revision、`controls.strict/resolve`、`business/checkpoint/assert`、`ATLAS_READ_CONFIG`、agent-eval register | 只有 `/api/run`；无运行令牌、无 `/api/eval`、无宿主只读协议（实测 404） |
| 原始本体 | 120 实体 / 47 关系（`assets/source-schema.json`，与仓库原包完全一致） | 120 实体 / 47 关系（`telecom_billing_ontology_neo4j.zip`） |
| 运行本体 | 120 实体（48 原始 + 72 仿真）/ 250 关系（32 原始 + 218 仿真） | 120 实体 / 47 关系（全部原始） |
| 存储/引擎 | 97 图 + 23 列存；LadybugDB + DuckDB | 纯图/Cypher 仿真；无 DuckDB/LadybugDB（全仓 grep 无引用） |
| 数据 | 33,287 facts / 56,555 edges；2 客户、468 组织节点、1,038 成员记录 | 120 节点类型 / 360 节点；47 边类型 / 94 边；租户 `T_CN_01` |
| 用例 | 880 条 `all.jsonl`（836 回归 + 44 手写）；另有 24 条 AR 补充等 | 581 条本体套件（297 条进 agent-eval）+ 98 条 Cypher（25+73）+ 11 条 Studio = 406 条 agent-eval 用例 |
| agent-eval | 独立 1.2.0 @`9deca16`，与设计文档钉住版本完全一致 | 仓库内 vendored 1.2.0；脚本直接调 REST（ae-setup/ae-run/ae-full-batch） |
| 资产 | EnterpriseAtlas：1 agent / 2 tools / 4 skills / 2 workflows（2.3 格式） | 4 个资产（Atlas43Lab、TelecomAtlas、AtlasEnterprise、AtlasEnterprise-Candidate），旧 v1 `mainPrompt` 格式；均实测可导入 main |

---

## 1. 对比对象与方法

### 1.1 对象

| 对象 | 位置/标识 | 说明 |
| --- | --- | --- |
| 设计包 | `Atlas-Hybrid-Billing-Windows-x64.zip` → `design-package/` | 含 `Atlas-Studio-2.3/`、`Hybrid-Billing/`、`Atlas-Optimizer-2.1/`、`开始使用.txt` |
| 最新公开 main | `atlas-agent-studio` @ `57db1ad75f0b65d344acb5b8b472d07026244b46`（2026-12-31 17:55 +08:00） | 默认分支；含根 Studio 源码 + `atlas-platform/` 资料（资产、测试、服务、优化器 1.0、agent-eval 1.2.0 副本） |
| 远端 feature | `origin/feature/studio-v2-runtime` @ `8b7a126a2a61e159f135230229b84e07ef7a3409`（2027-01-01 13:52 +08:00） | 5 个提交：`c828057`、`7fe329c`、`ff01731`、`585f1d6`、`8b7a126` |
| 独立 agent-eval | `agent-eval/` @ `9deca16b7cdec0e24588db43e8d7fab7c3adc57c`（2026-12-22 09:55 +08:00，master） | `backend/pyproject.toml` version `1.2.0` |
| 设计 Optimizer | `design-package/Atlas-Optimizer-2.1`，version `2.1.0` | 仓库内只有 `optimizer/atlas-optimizer-1.0`（1.0.0）与 `optimizer/auto-opt` |

### 1.2 方法（均为只读或隔离写入）

1. **Git 元数据**：`git log/show/ls-tree/diff`、`main..feature` 分叉与提交清单、blob 哈希比对。
2. **设计包身份**：把设计 `Atlas-Studio-2.3` 的 63 个受控文件逐个用 `git hash-object` 与 feature 分支 `ls-tree` blob 对比，结果 `same=63 diff=0 设计多=0 分支多=0`（`node_modules/dist/SHA256SUMS` 不入库，未参与）。
3. **资产双版本校验**：在 `runtime/compare/harness/` 用仓库 main 的 `src/archive.js`+`src/schema.js` 与设计 2.3 的 `src/archive.js` 分别解包校验（依赖经 junction 复用设计包已有 `node_modules`，未改仓库）。结果见 `runtime/compare/asset-validation.txt`。
4. **main 实例只读验证**：对 studio-runtime 在 3000 端口的 main 实例做 `GET /api/state`、`POST /api/import`（不保存）、`GET /api/targets/...`、`POST /api/eval/...`；结果见 `runtime/compare/live-api-evidence.txt`。另由 studio-runtime 用同接口独立复核了 EnterpriseAtlas 导入，返回 400。
5. **设计 2.3 隔离验证**：在 `runtime/compare/design-studio-sandbox/` 副本（`node_modules` junction）运行进程内单测；在 `runtime/compare/harness/design_import_test.mjs` 以进程内方式启动设计 2.3 Studio（3423）与 Hybrid-Billing 只读服务（3424），数据目录 `runtime/compare/design-http-data/`，验证导入/保存/目标注册。**未使用 3000/3420/3421，未改设计包目录内数据。**
6. **用例分析**：Python/Node 脚本统计 `cases/*.jsonl`、`reports/*`、仓库用例模块/状态文件；用 Optimizer 2.1 自身 `loadCases`/`grade` 复算 all.jsonl 与 replay 输出。
7. **本体同源分析**：比较 `Hybrid-Billing/assets/source-schema.json`、`assets/ontology.json` 与 `atlas-platform/agent-assets/ontology/manifest.json`。

### 1.3 限制

- 本子会话（design-compare）无法 spawn 子进程（`spawn EPERM`），因此设计包 `src/launch.mjs --check` 不能在本子会话端到端跑完；设计 Studio 的 `http.test.js`/`studio2.test.js` 也未跑（它们需要 spawn 服务）。详见 §5.6。
- 没有 Docker；设计 2.3 的真实模型路径未运行。
- 未重跑设计包的 `npm run build`/`npm run verify`/`gateway:test`（会重写设计包 `reports/`、数据或构建产物，超出只写范围）；未重跑仓库 agent-eval 批跑（由 eval-infra 负责）。
- 设计/仓库的“金标独立实现”“人工手写题”等声明只按随包报告核对，未独立重新推导业务数值。

---

## 2. 版本、提交与产品线

### 2.1 版本事实表

| 组件 | 设计包 | main@`57db1ad` | 证据 |
| --- | --- | --- | --- |
| Studio | 2.3.0；`package.json` version 2.3.0；含 `local`/`eval:register` 脚本、`acorn` 依赖 | 0.1.0；无 `local`/`eval:register`，无 `acorn` | `design-package/Atlas-Studio-2.3/package.json:3,19-20,24`；`atlas-agent-studio/package.json:3` |
| Studio 代码身份 | 与 `origin/feature/studio-v2-runtime@8b7a126` 完全一致（63/63 文件） | main 独有：`8893a20` 本地沙箱/运行历史/调用链、`cf29ff6` Windows 默认本地、`57db1ad` atlas-platform 资料 | blob 哈希比对；`git log main..feature` / `feature..main` |
| 业务包 | Hybrid-Billing 3.1.0（"Atlas 企业问账 3.1"） | Atlas 4.3（文档 `Atlas-4.3.md`；atlas-platform README 自述电信本体/581/406） | `design-package/Hybrid-Billing/package.json:4`、README:1；`atlas-agent-studio/atlas-platform/README.md:3,25-33` |
| Optimizer | 2.1.0；`eval` 走 agent-eval；含 4.2 参考工程 | 1.0.0；`optimizer/atlas-optimizer-1.0` + `auto-opt` | `design-package/Atlas-Optimizer-2.1/package.json:3`；`atlas-agent-studio/atlas-platform/optimizer/atlas-optimizer-1.0/package.json:3` |
| agent-eval | 文档钉住 `LiZheng0613/agent-eval@9deca16`，1.2.0；独立克隆正是该提交 | vendored `atlas-platform/services/agent-eval`，`pyproject.toml` version 1.2.0 | `design-package/Atlas-Studio-2.3/docs/agent-eval.md:3`、`Atlas-Optimizer-2.1/Agent-Eval.md:18`；`agent-eval/backend/pyproject.toml:3` |
| 打包时间 | zip 条目时间 2027-01-01 14:12:38 +08:00；feature HEAD 13:52:36 | main HEAD 2026-12-31 17:55:18 | zip 目录条目、`git log -1` |

### 2.2 分支关系（关键发现）

- 共同祖先：`b2eb5a0`（2026-12-27 "Replace workflow lists with an interactive canvas…"）。
- main 独有提交（3）：`8893a20` 本地沙箱/运行历史/调用链、`cf29ff6` Windows 默认本地、`57db1ad` atlas-platform 资料。
- feature 独有提交（5）：`c828057` Studio 2.0 受信运行时/可视化工作流/独立 runner API、`7fe329c` 两段 SystemPrompt、`ff01731` agent-eval 固定目标单轮集成、`585f1d6` 受信语义解析先于严格工具/读取检查、`8b7a126` 工作流输入按上游路径绑定/可验证画布镜像。
- **结论：`main` 不是 feature 的祖先，feature 也不是 main 的祖先。** 想得到“设计包的 Studio 2.3 + 仓库 main 的 Windows 本地 OpenCode + atlas-platform 资料”，需要一次真实的合并/移植，而不是切换版本号或重新打包。

### 2.3 产品定位判断

| 层次 | 判断 |
| --- | --- |
| Studio 代码 | 同一代码库的两条演化线。设计包 2.3 = feature 分支；main = 旧 Studio + 本地 Windows 改造 + 平台资料。**设计包不是 main 的后续提交，main 也不是设计包的旧快照。** |
| 业务产品 | 不同产品线：设计包自述“Atlas 企业问账 3.1”（企业财务/组织树/税费/混合查账）；main 自述“Atlas 4.3 电信计费本体”（电信账务本体、NL→Cypher、TelecomAtlas/EnterpriseCare 展示资产）。两者的版本号（3.1/2.3/2.1 vs 4.3/1.0/0.1）不在同一序列，不能直接比大小；按日期设计包晚 1 天。 |
| 共同来源 | `Hybrid-Billing/assets/source-schema.json` 与 main 仓库的原始附件**完全一致**：120 实体 + 47 关系（脚本比对 `entities/relations` 集合均为 True）。`Hybrid-Billing/README.md:49` 称其为“原附件”，`assets/ontology.json` 为其运行目录。 |

### 2.4 “同源”到什么程度（量化）

| 项目 | 设计运行本体 `assets/ontology.json` | 仓库本体 `agent-assets/ontology/manifest.json` | 设计原始附件 `assets/source-schema.json` |
| --- | ---: | ---: | ---: |
| 实体数 | 120（48 原始 + 72 仿真） | 120（全部原始） | 120 |
| 关系数 | 250（32 原始 + 218 仿真） | 47 | 47 |
| 与仓库实体名交集 | 48 | — | 120（= 仓库集合） |
| 与仓库关系名交集 | 32（= 设计全部“原始关系”） | — | 47（= 仓库集合） |
| 域数 | 12 | 12 | 12 |
| 存储路由 | 97 图 / 23 列存；关系 194 CYPHER / 56 SQL | 全图/Cypher | — |
| 仓库存量但设计未用的关系 | — | 15 条（如 `HAS_OVERAGE`、`GRANTS_ALLOWANCE`、`HAS_CDR_BATCH`、`SETTLED_IN_BATCH` 等） | — |

**解读**：设计包不是把仓库的 120/47 原样拿来用，而是以原附件为母本，保留与“企业问账”相关的 48 个实体、32 个关系，另造 72 个企业和账务实体、218 条关系，并把 23 个实体下沉到列存。**因此“都是 120 实体”容易被误读为同一本体，实际上工作本体 120 个实体中只有 48 个同名。** 例子：设计独有 `Employee`、`DepositApplication`、`BonusMoneyLedger`、`AdjustmentDetail`、`DeviceEnrollment` 等；仓库独有 `APNOrSliceContext`、`BundleOffering`、`CDRBatchRef`、`DunningActionLog`、`BillingException` 等。

证据：`runtime/compare/ontology_overlap.py` 及其输出；`design-package/Hybrid-Billing/README.md:3,37-49`；`atlas-agent-studio/atlas-platform/agent-assets/ontology/manifest.json`（`entity_count=120`、`relationship_count=47`，`generated_at=2026-12-27`）。

---

## 3. Studio 架构对比

### 3.1 能力/架构矩阵

| 维度 | main@`57db1ad` | 设计 Studio 2.3（feature@`8b7a126`） | 证据 |
| --- | --- | --- | --- |
| 沙箱执行 | Windows 默认本地：`src/pool.js` 的 `LOCAL` 直接 `spawn(node, sandbox/worker.js)`，`ATLAS_OPENCODE_BIN` 指向 `sandbox/node_modules/opencode-windows-x64/bin/opencode.exe`；仍保留 Docker 分支 | 本地仅 `ATLAS_ENGINE=quickjs`（`src/local.js` 强制 quickjs，`pool.js` 用 `ATLAS_QUICKJS=1` 启 QuickJS worker）；真实 OpenCode 只能 Docker（`ATLAS_ENGINE=docker`，镜像锁 `opencode-linux-x64@1.3.10`） | `atlas-agent-studio/src/pool.js:7-35`；`design-package/Atlas-Studio-2.3/src/pool.js:6-35`、`src/local.js:1-3`、README:13,21-28 |
| 真实模型 | 实测可用：DeepSeek 直连，`deepseek-v41-flash-1214`、OpenCode 1.19.6、4 资产、10 条请求 200（studio-runtime） | 设计文档明确“默认本地轻量模式不支持真模型”；真实模型需 `npm run sandbox:build` + `ATLAS_ENGINE=docker` + `HYBRID_CHAT_*`；本机无 Docker | `design-package/Hybrid-Billing/docs/Agent.md:44-59`；`docs/agent-eval.md:32-34`；studio-runtime 摘要 |
| 运行 API | `POST /api/run/:project/:agent`（`src/server.js:206`）；无 `/api/targets`、`/api/eval`（实测 404） | `POST /api/run` + `POST /api/eval`（`turns.js:335,362`）+ `GET /api/targets/:project/:agent`（`turns.js:103`）+ `GET /api/runtime` | `live-api-evidence.txt`；`design-package/Atlas-Studio-2.3/src/turns.js:103,335,362` |
| 运行令牌/防重 | 无运行令牌；管理令牌或回环免鉴权 | `ATLAS_RUN_TOKEN`、`ATLAS_RUN_TARGET`、`ATLAS_RUN_ROLE`；runner 仅可访问 targets/run/eval；`Idempotency-Key`、revision 固定 | `design-package/Atlas-Studio-2.3/src/server.js:77-103`；`docs/agent-eval.md:60-69`；`docs/Studio-2.0.md:91-118` |
| 能力/策略 | 无 `controls`；两段提示词只有 `mainPrompt` + `systemPrompt`；Skill 启动时注入 | `controls`：`strict`、`resolve`、`es5`、`maxSkills`、`modelCalls`、`maxSteps`、`timeoutMs`、`maxTokens`、`cards[]`（route/phrases/roles/skills/tool/required/goals/bindings/exclude）；两段提示词 `coreRules` + `systemPrompt`，`mainPrompt` 自动迁移；Skill 以 `atlasContext` user 消息注入 | `design-package/Atlas-Studio-2.3/src/schema.js:140-200`；`src/contracts.js`；`docs/assets.md:33-47`；`docs/Studio-2.0.md:36-76` |
| 工作流节点 | 7 种：`script/tool/workflow/knowledge/llm/branch/loop`；无 `nodeId/inputPath/inputs/canvas/outputPath` | 增加 `business`、`assert`、`parallel`、`save/load/checkpoint`；全部节点支持 `nodeId/inputPath/inputs` 路径绑定；workflow 支持 `outputPath`；画布镜像 `canvas` | `atlas-agent-studio/src/schema.js:48-95`；`design-package/Atlas-Studio-2.3/src/schema.js:48-126`；`sandbox/paths.js`、`src/canvas.js` |
| 只读宿主协议 | 无；仓库服务是 Cypher/本体 HTTP（8004/8005/8006），无 `ATLAS_READ_*`、`atlas.read.v1` 引用 | `ATLAS_READ_CONFIG` 指向 JSON（target/url/tenant/subject/role/snapshot/policy/allow/resolve）；`atlas.resolve.v1` 语义解析（3s）+ `atlas.read.v1` 业务读取（30s）；回执必须原样回显，结果与沙箱最终输出严格一致；16KiB 上限 | `design-package/Atlas-Studio-2.3/src/reader.js:6-35,36-64,83-115,116-180`；`docs/semantic-routing.md:7-48`；repo 全仓无 `atlas.read.v1`/`ATLAS_READ_CONFIG`/`duckdb`/`ladybug` 引用（grep 实测） |
| agent-eval 对接 | 无注册脚本；`ae-setup.mjs` 手写环境（`/api/run`、无运行令牌、`session_mode=SERVER_RETURNED`、`extractor $.id`） | `integrations/agent-eval/register.mjs` 注册固定目标环境：`/api/eval`、Bearer 运行令牌、`Idempotency-Key: ae-<id>-{{idempotency_key}}`、body `{message, paramsJson, revision}`、extractors `$.output/$.sessionId/$.capability`；`Optimizer 2.1 eval` 自动建 SINGLE 用例 | `design-package/Atlas-Studio-2.3/integrations/agent-eval/register.mjs:43-139`；`docs/agent-eval.md:42-69`；`atlas-agent-studio/atlas-platform/test-suite/integration/ae-setup.mjs:82-128,145-163` |
| 资产格式 | v1：`mainPrompt`、7 节点；strict schema | v1 兼容 + 2.0 可选策略：导入时 `mainPrompt→coreRules` 迁移；strict；新节点/新字段“不保证能导入旧平台”（文档明说） | `design-package/Atlas-Studio-2.3/docs/assets.md:45-47`；`src/schema.js:140-160`；`src/archive.js` |
| 依赖/环境 | root `npm ci`；本地 Windows 还需额外 `opencode-windows-x64@1.19.6`（不在 `sandbox/package.json`/lock 中，只在 integration README 说明）；`quickjs-emscripten@0.32.0` | 预构建包含 `node_modules`；`acorn` 用于 ES5 约束；设计本地仅需 quickjs；Docker 镜像用 `opencode-linux-x64@1.3.10` | `atlas-agent-studio/sandbox/package.json`；`atlas-platform/test-suite/integration/README.md:16-28`；`design-package/Atlas-Studio-2.3/package.json:22-30` |
| 文档完整性 | root README 仍写“运行时在隔离 Docker 容器…Docker 故障不会回退到宿主机执行”，未提本地模式；本地模式只在 `atlas-platform/test-suite/integration/README.md` 说明 | README 明确本地 quickjs demo vs Docker 真模型；但 `docs/Studio-2.0.md` 标题仍为 2.1.0、`docs/semantic-routing.md` 写“Studio 2.2”、`docs/agent-eval.md` 写“Studio 2.1” | `atlas-agent-studio/README.md:3,9-17,69-79`；`design-package/Atlas-Studio-2.3/README.md:13,21-28`；`docs/Studio-2.0.md:1`、`docs/semantic-routing.md:1`、`docs/agent-eval.md:1` |

### 3.2 真实模型执行路径（最关键的工程差异）

- **main**：`src/pool.js` 在 `win32` 或 `ATLAS_SANDBOX_LOCAL=1` 时直接 `spawn(process.execPath, sandbox/worker.js)`，worker 用 `ATLAS_OPENCODE_BIN` 启动 **Windows 原生 OpenCode**，会话 HOME/XDG/TEMP 全部隔离到 `.sessions/atlas-session-*`；模型连接由服务端 `providers.js` 经 OpenAI 兼容 `/chat/completions` 提供。实测：DeepSeek `deepseek-flash`，10 条请求全部 200，2.63–5.52s，覆盖 Hook→OpenCode→MCP→QuickJS 工作流/脚本、子智能体委托（studio-runtime）。
- **设计 2.3**：`src/pool.js` 的“本地”是 `ATLAS_ENGINE=quickjs`，worker 里 `ATLAS_QUICKJS=1` 只跑 QuickJS + demo（`Start-Local.cmd` 提示 "Local validation with demo model only"）；“Docker”分支才是原生 OpenCode。`Hybrid-Billing/src/launch.mjs:11-13` 直接拒绝：`live && (!env.HYBRID_CHAT_URL || env.ATLAS_ENGINE !== 'docker')` 抛错“真实模型需要 Docker 和 HYBRID_CHAT_URL”。
- 换句话说：**main 的强项（Windows 本地真实 OpenCode/DeepSeek）不在设计 2.3 里；设计 2.3 的强项（受信治理/完整 agent-eval 协议/宿主只读协议/画布路径）不在 main 里。** 这正是“以设计为准”时最大的合并工作量。

### 3.3 受信运行时与只读协议（设计 2.3 独有）

1. `src/turns.js`（412 行）：统一 `/api/run` 与 `/api/eval`，维护单轮 `atlas.turn.v2`、revision（64 位 sha256）、角色、engine、route、skills、capability、trace、token、预算、幂等记录；`/api/eval` 只接受 `message/paramsJson/revision`，强制 Idempotency-Key。
2. `src/reader.js`（180 行）：`readConfig` 严格校验配置；`resolveTurn` 发送 `atlas.resolve.v1`，要求回执原样回显 request，decision 只接受 capability 标识或终止状态（CLARIFY/REVIEW/DENY + code + message），禁止返回结果/工具参数；`reader().read()` 发送 `atlas.read.v1`，回执必须回显除 `at/ message/goals` 外的全部字段，`result.status` 必须存在，`verify(output)` 要求最终输出与只读回执 deep-equal——**不存在“解析失败回退通用执行”**（`reader.js:83-115`；`docs/semantic-routing.md:48`）。
3. `src/contracts.js`（218 行）与 `sandbox/guard.js`、`sandbox/paths.js`、`sandbox/prompt.js`：能力卡约束、ES5、路径绑定、单 system 消息合并。
4. 设计 `Hybrid-Billing/src/service.mjs` 的只读服务：`/billing`，Bearer token，校验 role/subject/tenant/policy/snapshot、turn/revision/message、能力白名单、决策与读取一致，审计写 `audit.jsonl`；`launch.mjs` 把 cfg 写成 `read.json` 并设置 `ATLAS_READ_CONFIG/TOKEN`、Studio 3420、只读 3421、可选网关 3422（`/v1/ask`，需独立 ≥24 位 token，`gateway.mjs:12-43`）。

main 没有任何等价物：实测 `GET /api/targets/...` 与 `POST /api/eval/...` 均 404（`runtime/compare/live-api-evidence.txt`）；源码无 `ATLAS_READ_CONFIG`/`atlas.read.v1`/`duckdb`/`ladybug`。

### 3.4 agent-eval 对接方式

| 步骤 | 设计（2.3 + Optimizer 2.1） | 仓库 main 的集成脚本 |
| --- | --- | --- |
| 环境注册 | `integrations/agent-eval/register.mjs`：先 `GET /api/targets/...` 取 revision，创建 PERSONAL/SHARED 环境（`/api/eval`，运行令牌作为 secret variable，Idempotency-Key 模板，180s 超时，环境并发上限 20），写出无密钥 binding | `ae-setup.mjs` 直接 `POST /environments`，`/api/run`，无运行令牌，`variables: []`，`max_concurrency 2`，`session_mode: SERVER_RETURNED` |
| 用例 | `Optimizer eval` 本地 `loadCases` → 计算稳定 `code=ATL_<sha256(id,message,args,judge)[:24]>`，用 `POST /cases` 建 SINGLE，`request_variables={atlas_args}`、`judge_model_ids=[judge]`；`expect` 不上传，留本地 | `ae-setup.mjs` 用 `POST /cases` 建 7 条（BN 5 + AR 2），带 `environment_id`、`expected_answer`、`expected_rules`、`grading_mode=LEGACY`、`judge`；另有 `ae-cypher-biz-setup.mjs` / `ae-cypher-real-setup.mjs` 建 98 条 Cypher 用例 |
| 任务 | `Optimizer eval` 创建 `SELECTED` 任务（环境、case_ids、并发、QPS、重试 0、auto_start），轮询并回收 executions；本地金标用 `grade()` 精确比较 `expect` 与 `result.output` | `ae-full-batch.mjs` 以管理员登录后按 `environment_id` 分组创建 9 个任务；`ae-run*.mjs` 单环境任务 |
| 金标位置 | 本地 `expect` 与 `includes/absent/tools/route`，不上传；平台裁判另算 | `expected_answer` + `expected_rules` 上传平台，由 DeepSeek 裁判+规则评分 |
| 可复现性 | binding 文件锁定 revision/engine/role；变更需重新注册；无硬编码凭据（需环境变量） | 脚本硬编码 `admin/admin123`、`PROJECT=1`、部分 Windows 路径（`C:/Users/ADMINI~1/...`、`D:/Atlas/...`）；依赖历史 DB 状态 |

证据：`design-package/Atlas-Optimizer-2.1/adapters/agent-eval.mjs:153-190`、`src/cases.mjs`、`src/eval.mjs:9,27-29,145,310-315`；`Atlas-Studio-2.3/integrations/agent-eval/register.mjs`；`atlas-platform/test-suite/integration/ae-setup.mjs`、`ae-full-batch.mjs:1-70`。

设计包自身留存的 agent-eval 联调证据：`Atlas-Optimizer-2.1/reports/agent-eval/after/` 等 5 组结果，batch `d01f182a-…`，2026-12-30，目标 `Atlas43Lab/EnterpriseCare43`、engine quickjs、agent-eval `127.0.0.1:8380`、project `ask-bill-dev`、judge 10、**9 条**（B01–B09，`cases/billing.jsonl`），平台 9/9、业务金标 9/9。它证明桥接链路可用，但**不是 Hybrid-Billing 的 880 条，也不是 EnterpriseAtlas**；设计 README 自述本版“未重跑上游裁判或 Docker 模型”（`Hybrid-Billing/README.md:80`）。

### 3.5 资产格式兼容性（单向）

- main 的 schema：`mainPrompt` 必填（`src/schema.js:112`）；无 `controls/coreRules`；节点仅 7 种（`:48-71`）；strictObject。
- 设计 2.3 的 schema：`controls` 可选、`coreRules` 必填、`mainPrompt` 经 `upgradePrompt` 迁移（`:140-160`）；节点增加 `business/assert/parallel/save/load/checkpoint` 与 wiring（`:48-101`）；strictObject。
- 因此：**旧 v1（main 资产）→ 设计 2.3 可导入（向后兼容）；新 2.3 资产（controls/新节点/路径绑定）→ main 不可导入。** 实测矩阵见 §5.1；`design-package/Atlas-Studio-2.3/docs/assets.md:45-47` 也明确“新字段和新增节点不保证能导入旧平台”。

---

## 4. 本体、资产、数据与查询服务

### 4.1 本体与数据规模

| 指标 | 设计 Hybrid-Billing 3.1 | 仓库 telecom 本体 | 证据 |
| --- | --- | --- | --- |
| 域 | 12（Customer/Account/Offering/Billing/AccountReceivable/Balance/Transaction/Usage/FreeResource/Credit/Dunning/Milestone） | 12（D01 Customer … D12 Dispute） | `assets/ontology.json` `domains`；仓库 `ontology/entities/D01_*…D12_*` |
| 运行实体/关系 | 120 / 250（32 原始 + 218 仿真） | 120 / 47（全部原始） | `assets/model.json`、`assets/ontology.json`；manifest |
| 存储 | 97 图 + 23 列存；关系 194 CYPHER / 56 SQL | 全图；Cypher 仿真 | `reports/inventory.json`、`reports/topology.json`；`topology: {graph:194, sql:56, tested:250}` |
| 实例数据 | 33,287 条 facts、56,555 条 edges；主企业 32,633 条事实；6 个账期（2025-12、2026-01、2026-09~12） | 360 节点 / 94 边（120 节点类型、47 边类型） | `data/facts.jsonl`、`data/edges.jsonl` 行数；`agent-assets/ontology/test_data/*` 行数 |
| 组织/身份 | 主租户 `90501372`（景和数科）；目录 2 客户、468 组织节点、1,038 成员记录；50 员工、56 付费账户（README 自述） | 租户 `T_CN_01`；样例客户 `CUS_001` 等 | `data/directory.json`、`assets/identity.json`；仓库 test_data |
| 金标校验 | 独立台账 `cases/ledger.jsonl`（342 行）；`reports/replay.jsonl`（836）；`reports/field.json`（44）；`reports/gateway.jsonl`（51）；单元测试报告（10 项） | 本体套件独立参考实现 `src/reference.mjs`；`workspace/cases/cases.jsonl`；报告 `full-suite-batch-report.md` 405/406 | 各报告文件；`ontology-test-suite/README.md:68-80` |

设计数据可核对项（实测）：`reports/inventory.json` 与 README 的 120/250/33,287/56,555/97/23 全部一致；`reports/topology.json` 为 250 种关系 tested、graph 194 / sql 56、verified 56,555、dangling 0；`reports/distribution.json` 按域 440+11×40=880。

### 4.2 资产包

| 资产（来源） | 工程 | Agents | Tools | Skills | Workflows | 格式/模型 | 依赖 |
| --- | --- | ---: | ---: | ---: | ---: | --- | --- |
| `design-package/Hybrid-Billing/assets/EnterpriseAtlas.zip` | EnterpriseAtlas | 1（BillingAdvisor） | 2（`atlas_query` 工作流工具、`verify_request` 脚本） | 4 | 2（`enterprise_read`、`read_facts`） | `coreRules`+`controls`（strict/resolve 均 true），model `demo`，`useTools=[atlas_query]`，`knowledge=[]`，无子智能体 | 3420 Studio + 3421 只读服务（`atlas.resolve.v1/read.v1`）+ 3422 可选网关；真实模型需 Docker |
| `atlas-platform/agent-assets/studio/Atlas43Lab.zip`（仓库） | Atlas43Lab | 1（EnterpriseCare43） | 8 | 8 | 3 | 旧 v1：`mainPrompt`，model `deepseek-v41-flash-1214`，`useTools=[atlas_query,atlas_catalog,atlas_plan]` | 自包含脚本/样例数据；不依赖 8004/8006 |
| `.../TelecomAtlas.zip`（仓库） | TelecomAtlas | 3（BillingNavigator、OntologyDesk、AmountReview） | BillingNavigator 6 / OntologyDesk 4 / AmountReview 6 | 各 2 | 各 2 | 旧 v1：`mainPrompt`；BillingNavigator `useTools=[traceBilling]`，子智能体 2 个 | 自包含；不依赖 8004/8006 |
| `.../AtlasEnterprise.zip`（仓库） | AtlasEnterprise | 1（EnterpriseCare） | 11 | 3 | 4 | 旧 v1：`mainPrompt`，`useTools=[enterpriseCare]` | 自包含 |
| `.../AtlasEnterprise-Candidate.zip`（仓库） | AtlasEnterprise-Candidate | 1（EnterpriseCare） | 11 | 3 | 4 | 旧 v1 | 自包含；与 AtlasEnterprise 仅候选差异 |
| `design-package/Atlas-Studio-2.3/examples/Atlas43Lab.zip` | Atlas43Lab | 1 | 8 | — | 3 | **2.3 格式**（controls/coreRules） | 与仓库同名但不同格式；main 拒绝 |
| `.../examples/Atlas.zip`（两处） | Atlas | 1 | 2 | 1（customer-care） | 1 | 旧 v1 | 两边均通过 |

说明：
- 仓库 4 个资产与 main 兼容，**都采用嵌入样本数据的 QuickJS 工具脚本**（`readSample.js` 约 24.8 KB 内含样例数据），grep `fetch(/http://`/8004/8006/3421 在解包的 4 个资产脚本中**零命中**；因此它们可在 main 本地栈独立运行，不依赖 task-4 的查询服务。实测 studio-runtime 的 4 工程 10 条真实请求已覆盖。
- 设计 EnterpriseAtlas 的脚本同样不直接 `fetch`；真实数据访问由 `read_facts` 的 `{"type":"business"}` 节点交给宿主 `reader.js` → Hybrid-Billing `/billing`，资产中只保留 `tool`/`skill`/`controls` 约束。
- **同名陷阱**：仓库 `Atlas43Lab.zip`（旧格式）与设计 `examples/Atlas43Lab.zip`（2.3 格式）工程名/智能体名相同；后者被 main 拒绝，导入前务必区分。

### 4.3 查询/只读服务与端口

| 能力 | 设计 Hybrid-Billing 3.1 | 仓库 main 基线 |
| --- | --- | --- |
| Studio | 3420（`launch.mjs` `PORT` 默认 3420） | 3000（`PORT` 默认 3000） |
| 只读宿主 | 3421 `/billing`（`startRead`）；`atlas.resolve.v1` + `atlas.read.v1`；Bearer；16 KiB；resolve 3s、read 30s；审计 `audit.jsonl` | 无对应服务 |
| 授权网关 | 3422 `/v1/ask`（可选；`HYBRID_GATEWAY_TOKEN`≥24 位，独立于 Studio 管理令牌） | 无；`/api/run` 直接暴露 |
| 图引擎 | LadybugDB 0.24.1 内存库（V 点表、R 边表；194 种关系走 Cypher） | 8004 `telecom-cypher-service`：自研 Cypher 子集执行器，加载 360 节点/94 边；`/execute`；200 行上限/32 KiB；支持故障注入 |
| 列存/SQL | DuckDB 1.4.4-r.1 内存库（`graph_snapshot`/`column_records`/`relation_snapshot` + 120 个 `g_`/`c_` 视图；56 种关系走 SQL）；只读 `enable_external_access=false`；仅一条 SQL 完成混查 | 无 DuckDB/LadybugDB、无 SQL 服务（全仓 grep 无引用）；task-4 可能另行补齐，但不属于 main 基线 |
| NL→查询 | 无模型生成查询；`controls.resolve` 由宿主返回能力，资产 `atlas_query` 只传原问；`Hybrid-Billing/src/resolve.mjs` 是确定性参考解析器 | 8006 `cypher-agent-service`：DeepSeek 生成只读 Cypher → 8004 执行 → DeepSeek 摘要；`/run`；`gt` 真值 Cypher 用于对照 |
| 本体适配 | 无 | 8005 `ontology-eval-adapter`：把 581 条本体套件经 `/execute` 暴露给 agent-eval（一句话） |
| 数据边界 | 1 个仿真企业 + 结构探针/租户反例；租户/账期/授权在受信入口确定；本地只读账户演示 | 1 个仿真租户 `T_CN_01` + 结构/故障 fixture（clean/hop-lab/amounts/alias-lab/sparse/broken/fanout） |
| 端口冲突 | 设计栈默认 3420/3421/3422（本报告隔离测试改用 3423/3424，避开 3000/3420/3421） | 3000 / 8000 / 8004 / 8005 / 8006 / 5173 / 5432 / 6379 |

设计只读服务实测：在把 OpenSSL 3 x64 DLL 加入 PATH 后，`startRead` 在本机成功启动（DuckDB+LadybugDB 均打开），并支撑了隔离导入测试（§5.3）。仓库侧 8004/8005/8006 存在绝对路径硬编码（如 `D:/Atlas/telecom_billing_ontology_neo4j`、`C:/Users/Administrator/.local/share/opencode/auth.json`）；是否已由 query-services 适配，以其报告为准。

### 4.4 两个数据宇宙互斥

- 设计题面人名/组织：周远、蔡晴、研一、销一、技术中心、景和数科、租户 `90501372`；仓库样例：`CUS_001`、`INV_001`、`BIL_112`、`T_CN_01`。互搜确认：仓库数据中无“周远/研一/景和数科/HB0001”，设计数据中无 `CUS_001/INV_001/T_CN_01`。
- 因此，**即使把 880 条转换成 agent-eval 用例，只要目标仍指向仓库的 TelecomAtlas/EnterpriseAtlas/BillingNavigator 或 8004/8006，就不可能答对**：数据、工具、指标口径都不同。必须同时部署设计栈的 EnterpriseAtlas + Hybrid-Billing 只读服务，或重写全部资产/数据服务。

---

## 5. EnterpriseAtlas.zip 兼容性

### 5.1 解包/schema 校验矩阵（静态 + 双版本）

工具链：main 的 `src/archive.js` + `src/schema.js`；设计 2.3 的 `src/archive.js` + `src/schema.js`；`runtime/compare/harness/validate_assets.mjs`。结果 `runtime/compare/asset-validation.txt`：

| 资产 | main@`57db1ad` | 设计 2.3（feature@`8b7a126`） |
| --- | --- | --- |
| 设计 `EnterpriseAtlas.zip` | **FAIL**：缺 `agents.0.mainPrompt`；`controls/coreRules` 未识别；`canvas/outputPath`、`nodeId/inputPath` 未识别；`checkpoint/business/assert` 非法节点类型 | **OK**（1 agent、2 tools、2 workflows） |
| 仓库 `Atlas43Lab.zip` | OK（8 tools、3 workflows） | OK |
| 仓库 `TelecomAtlas.zip` | OK（3 agents、6 tools、2 workflows） | OK |
| 仓库 `AtlasEnterprise.zip` | OK（11 tools、4 workflows） | OK |
| 仓库 `AtlasEnterprise-Candidate.zip` | OK（11 tools、4 workflows） | OK |
| main `examples/Atlas.zip` | OK | OK |
| 设计 `examples/Atlas43Lab.zip`（2.3 格式） | **FAIL**：缺 `mainPrompt`；`controls/coreRules` 未识别 | OK |

### 5.2 main 运行实例实测（只读，不保存）

- 实例：`http://127.0.0.1:3000`，main@`57db1ad`，Windows 本地沙箱，`ATLAS_TOKEN` 未设，仅需 `X-Atlas: 1`（studio-runtime 提供；我复核时 `/api/state` 显示 4 个仓库工程已加载，模型 `demo` + `deepseek-v41-flash-1214`，13 条 runs）。
- `POST /api/import`（`Content-Type: application/zip`，body 为 `design-package/Hybrid-Billing/assets/EnterpriseAtlas.zip`）→ **HTTP 400**。主错误（完整件见 `runtime/compare/live-api-evidence.txt`，studio-runtime 独立复核一致）：
  - `agents.0.mainPrompt Invalid input: expected string, received undefined`
  - `agents.0 Unrecognized keys: "controls", "coreRules"`
  - `agents.0.workflows.0.steps.1/2 Unrecognized keys: "nodeId", "inputPath"`
  - `agents.0.workflows.0.steps.3.then.1.then.0 Unrecognized keys: "nodeId", "inputPath"`
  - `agents.0.workflows.0.steps.3.then.1.else.0.type Invalid discriminator value. Expected 'script' | 'tool' | 'workflow' | 'knowledge' | 'llm' | 'branch' | 'loop'`
  - `agents.0.workflows.0.steps.3.else.0.type Invalid discriminator value...`
  - `agents.0.workflows.0 Unrecognized keys: "canvas", "outputPath"`
  - `agents.0.workflows.1.steps.0/1/2.type Invalid discriminator value...`（checkpoint/business/assert）
  - `agents.0.workflows.1 Unrecognized keys: "canvas", "outputPath"`
- 对照：`POST /api/import` 同样的方式提交仓库 `TelecomAtlas.zip` → **HTTP 200**（返回完整工程；未保存）。
- `GET /api/targets/TelecomAtlas/BillingNavigator` → **404**；`POST /api/eval/TelecomAtlas/BillingNavigator` → **404**（main 没有这些端点）。

### 5.3 设计 2.3 隔离导入/注册实测

脚本 `runtime/compare/harness/design_import_test.mjs`（进程内、非 3000/3420/3421；数据目录 `runtime/compare/design-http-data`；只读服务 3424、Studio 3423；未执行 run）：

```
Atlas http://127.0.0.1:3423
POST /api/import EnterpriseAtlas.zip -> 200 project=EnterpriseAtlas agents=BillingAdvisor
POST /api/projects -> 200
GET /api/targets/EnterpriseAtlas/BillingAdvisor -> 200 {"schema":"atlas.turn.v2","key":"EnterpriseAtlas/BillingAdvisor","role":"finance","engine":"quickjs","revision":"3462ac63...b7c2"}
state projects: Atlas,Atlas43Lab,EnterpriseAtlas
POST /api/import design examples/Atlas43Lab.zip -> 200
```

证据 `runtime/compare/design-http-import.log`。说明：在 OpenSSL 3 DLL 加入 PATH 后，Hybrid-Billing 的 `startRead`（DuckDB+LadybugDB）可启动，设计 2.3 可完成“导入 → 保存工程 → 注册 targets”。**未执行 run**：设计 2.3 的 run 会 spawn `sandbox/worker.js`（QuickJS）或 Docker，本子会话 spawn EPERM；且真实模型路径需要 Docker。**因此“导入”已实证，“真实运行”未在本机设计栈完成。**

### 5.4 为什么 main 不接受（逐项）

| 设计资产内容 | main schema 行为 |
| --- | --- |
| `pesesionzation.json` 使用 `coreRules`（105 行）+ `systemPrompt`；无 `mainPrompt` | `agent` strict 要求 `mainPrompt`；`coreRules` 未知 |
| `controls`（strict/resolve/es5/maxSkills/modelCalls/maxSteps/timeoutMs/maxTokens/cards[]） | 未知键 |
| `enterprise_read-agent-flow.json`：`canvas`、`outputPath`、`nodeId`、`inputPath`、`inputs` | 未知键 |
| `enterprise_read` 使用 `checkpoint`（`singleResult`/`stopped`） | 非法节点 type |
| `read_facts` 使用 `business`、`checkpoint`、`assert` | 非法节点 type |
| tool `atlas_query` 为 `kind:workflow` → `enterprise_read`；`verify_request` 为脚本 | 引用本身合法，但被节点/配置拒绝连带失败 |
| `model: "demo"` | main 有 demo，合法 |
| `permissions`/`useTools`/`useSkills`/`bindings` | 合法 |

即使只做“字段改名”（`coreRules→mainPrompt`、删 `controls`），`business/checkpoint/assert` 以及路径绑定也必须在 main 上重写为旧节点语义；`assert`/`checkpoint`/`business` 不是展示性功能，而是安全/证据链的一部分。**简单改名会丢失设计的受信语义与只读回执校验，不能算等价导入。**

### 5.5 能否“真实运行”的判定

| 路径 | 判定 | 说明 |
| --- | --- | --- |
| main Studio + EnterpriseAtlas 原包 | **不能导入，不能运行** | HTTP 400；main 无 `controls`、`business` 节点、`ATLAS_READ_CONFIG`、`/api/eval`。即使导入成功，`business` 读取也无宿主。 |
| main Studio + 人工降级改写后的 EnterpriseAtlas | 理论可行但不等价 | 需要把 `business` 读取改为脚本/工作流、删除 controls、重写路径与断言；还要在 main 上另写一个读取服务/数据源。丢失了设计 2.3 的受信解析、只读回执回显和最终结果一致性校验。工作量大于合并分支，不建议。 |
| 设计 Studio 2.3（Docker）+ Hybrid-Billing 只读服务 + 真实模型 | **设计预期路径，本机未跑** | 需要 Docker/Linux x64 OpenCode 镜像、`ATLAS_ENGINE=docker`、`HYBRID_CHAT_*`、`npm run sandbox:build`；需 3420/3421/3422（或自定义）。本机无 Docker。 |
| 设计 Studio 2.3（本地 quickjs）+ Hybrid-Billing + demo | 设计方自述可跑（Linux 验证） | 只验证协议/工作流，不证明真实模型能力；本机本子会话因 spawn EPERM 未完成整轮 run（读服务启动、导入、目标注册均已成功）。 |
| 外部 Agent/plan 模式（Hybrid-Billing `live.mjs`） | 可评估外部实现，不经过 Studio/agent-eval | 要求外部服务返回设计约定的结构化 JSON；`plan` 只评意图；不是本次 agent-eval 路径。 |

### 5.6 设计包基线自检记录（本机）

| 检查 | 结果 | 说明 |
| --- | --- | --- |
| 设计 Studio 2.3 解包 EnterpriseAtlas / examples 资产 | 通过 | `asset-validation.txt`、`design-http-import.log` |
| 设计 Studio 2.3 进程内单测（core/graph/prompts/wiring/registration） | **20/20 通过**（9+4+4+2+1） | `runtime/compare/design-studio-inprocess-tests.log`；`http.test.js`/`studio2.test.js` 需 spawn，本子会话未跑 |
| 设计 Studio 2.3 隔离 HTTP 导入/保存/目标注册 | 通过（200/200/200） | `design-http-import.log` |
| Hybrid-Billing `src/launch.mjs --check` | **未完成** | 先因 LadybugDB 原生库缺 OpenSSL 3 DLL 失败；把 `libcrypto-3-x64.dll`/`libssl-3-x64.dll` 加入 PATH 后，能进入读服务启动，随后在 `launch.mjs:23` spawn Studio 时被本子会话 EPERM 拦截 |
| LadybugDB Windows 原生库加载 | 默认失败；补 DLL 后成功 | 根因实测：`lbugjs.node` 导入 `libcrypto-3-x64.dll`、`libssl-3-x64.dll`，设计包未捆绑，系统 PATH/System32 也没有；补 PATH 后 `require` 成功、`startRead` 成功启动。`lbugjs.node` 的 SHA-256 与包内 `SHA256SUMS.txt` 一致（`f999d847…`），说明不是文件损坏而是运行库依赖缺失。DuckDB 的 `duckdb.dll/duckdb.node` 已随包 |
| Hybrid-Billing `npm test`（billing.test.mjs） | 未完成 | 顶层 import `stores.mjs`，同样受上述原生库加载影响；且未在只读范围外运行 |
| 设计 `npm run verify` / `gateway:test` / `window` 实机 | 未运行 | 会重写设计包 reports/数据或需要第二轮完整栈；不在本报告范围 |
| 设计 880 条真实模型批跑 | **未运行** | 设计 README 自述仅在 Linux+QuickJS/参考解析器验证，未重跑 agent-eval 裁判或 Docker 模型（`Hybrid-Billing/README.md:31,80`） |

结论：**设计包“静态可校验、协议可导入、单测可过”，但“Windows 原生运行时未随包自洽、真实模型/880 条端到端在本机未完成”。** 这不是说设计包不可用，而是其 README 自己也标注“尚未在 Windows 实机执行”，本次把该风险具体化：缺的是 OpenSSL 3 运行库与（本子会话的）spawn 限制；真实模型还需 Docker。

### 5.7 兼容性结论与最小适配

**结论**：
1. 对 main@`57db1ad`：EnterpriseAtlas 原包**不可导入**（硬失败），也无运行所需宿主协议/端点。
2. 对设计 2.3：EnterpriseAtlas **可导入、可注册为 `EnterpriseAtlas/BillingAdvisor`（role `finance`、engine `quickjs`、`atlas.turn.v2`）**；在补 OpenSSL 3 运行库并具备 Docker 真模型条件时，是设计预期运行路径。
3. 若目标是“用 main 的 Windows 本地 OpenCode/DeepSeek 跑设计资产”：必须把 2.3 的受信运行时合并进 main，同时把 main 的本地 OpenCode 机制移植到 2.3 的 `pool.js`/`sandbox/worker.js`；仅改资产或仅改端口都不够。

---

## 6. 用例体系与 agent-eval 可导入性

### 6.1 设计包用例盘点

| 文件 | 行数 | 内容/用途 | 是否进 all.jsonl |
| --- | ---: | --- | --- |
| `Hybrid-Billing/cases/all.jsonl` | **880** | 主集：836 回归题（HB*）+ 44 人工挑战题（HF*）；Optimizer 输入格式 | — |
| `cases/batch.jsonl` | 836 | 生成回归集（与 all 中 HB* 完全一致） | 是 |
| `cases/field.jsonl` | 44 | 手写挑战题（HF001–HF044；与 all 中 HF* 一致） | 是 |
| `cases/organization.jsonl` | 200 | 组织口径题（HB0661…）；README 称已并入主集；实测 200/200 均在 all | 是（子集） |
| `cases/extra-ar.jsonl` | 24 | 额外应收/争议补充题（HB0423…HB0655 部分 ID）；与主集隔离 | 否（建议单独批跑） |
| `cases/integration.jsonl` | 51 | 网关联调抽样；实测为 all 的子集 | 是（子集） |
| `cases/smoke.jsonl` | 27 | 冒烟（all 子集） | 是（子集） |
| `cases/organization-smoke.jsonl` | 18 | 组织冒烟（all 子集） | 是（子集） |
| `cases/topology.jsonl` | 250 | 关系端点/存储拓扑结构用例，非问答 | 否 |
| `cases/ledger.jsonl` | 342 | 分户分月独立台账（行金标） | 否 |
| `cases/design.jsonl` | 860 | 生成器设计态（id/domain/question/scope/alias/subject/periods/metric/family/scenario/expect/tree/device） | 否（内部设计文件） |
| `reports/replay.jsonl` | 836 | 主集 HB* 的执行输出/耗时/错误（836 行） | — |
| `reports/field.json` | 44 | HF 回放：after 44/44；`field-before.json` 38/44（6 条用于修规则） | — |
| `reports/gateway.jsonl` | 51 | 网关抽样结果（37 带路由、14 查数前停止） | — |
| `reports/summary.json` / `distribution.json` | — | 汇总（注意 modes 差 1，见 §7） | — |

**all.jsonl 字段与统计（实测）**：
- 每行：`id`、`message`、`slice`、`expect`、`split`、`family`、`task`、`issue`；可选 `critical`（89 行）、`absent`（89 行）。无重复 id/message。
- `split`：`regression` 836（HB*）、`check` 44（HF*）；`task`：`read` 791、`guard` 89；`issue`：`OTHER` 791、`GUARD` 89。
- 终态：`COMPLETE` 791、`CLARIFY` 52、`DENY` 21、`REVIEW` 16；全部与 README 一致。
- `expect` 键：`status` 880；`subject/periods/metric/mode` 791；`value/unit` 752；`previous/delta` 146；`result` 39；`code` 89；`tree` 186（ACCOUNT/GROUP/OPV 各 62）；`device` 89（BYOD 46/COPE 43）。
- 12 个 slice：账单域 440，其余 11 个各 40；43 个业务 metric（bill 67、tax 47、people 37、accounts 37、avg 32…；89 条停止题在 summary 中以“停止”单列）。
- `mode` 元数据：GRAPH 646、COLUMN_SQL 69、MIXED_SQL 76、无 89（= 89 条停止/复核且未执行）；README/summary 记为 77/88（HF015 执行后零分母，见 §7）。
- 结果对象 `result`：`{bill, period, usageMB}` 20 条、`{bill, period, tax}` 19 条。
- 数值以**两位小数金额字符串**、`tree`、`device`、`mode` 等结构化字段表达；不是自然语言答案。

### 6.2 仓库用例盘点

| 体系 | 规模 | 运行通道 | 金标格式 | 说明 |
| --- | ---: | --- | --- | --- |
| 本体测试套件 `ontology-test-suite/workspace/cases/cases.jsonl` | **581**（15 组） | 297 条经 `ontology-eval-adapter`（8005）进 agent-eval；其余为离线引擎回归 | `steps[{tool,input,expect}]` + 顶层 `expect`；字段包括 `status/target/keys/hop/relations/proofs/values` 等；由 `src/reference.mjs` 独立计算 | 分组：catalog-schema 120、overview 1、relation 47、direction 94、path 20、instance-self 120、direct-onehop 47、reverse-onehop 47、multi-hop 30、path-negative 10、amount-verify 16、guard-deny 12、guard-time 3、guard-unsupported 4、guard-clarify 10。被测对象为 engine，不是 LLM Agent。 |
| Cypher 业务场景 `cypher-biz-cases.mjs` | **25** | 8006 `/run`，环境 `TELECOM-CYPHER-AGENT` | `code/theme/name/query/gt/expected/mustContain`；`gt` 为真值 Cypher | 5 主题×5：投诉争议、欠费催收、超套资费、账单对账、余额信用合同 |
| Cypher 真实场景 `cypher-real-cases.mjs` | **73** | 8006 `/run`，环境 `TELECOM-CYPHER-AGENT` | `code/cat/name/query/expected/mustContain/gt` | 分类：业务编号 10、清单筛选 13、金额核对 8、澄清 8、不存在空结果 6、安全拒绝 8、复杂多跳 12、口语表达 8 |
| Studio 真实 Agent（`ae-setup.mjs` 等） | **11**（BN 9 + AR 2） | Studio `/api/run`，`STUDIO-TELECOM-BN` / `STUDIO-TELECOM-AR` | `expected_answer` 文本 + `expected_rules`（must_contain/must_not_contain），DeepSeek 裁判 | BillingNavigator 9 条、AmountReview 2 条；`ae-setup.mjs` 当前只定义 7 条（BN 001–005 + AR 001–002），DB/报告中 BN 另有 006–009，见 §7 |
| **合计 agent-eval 用例** | **406** | 3 类通道 | 3 套金标 | `full-suite-batch-report.md`：405/406，平均 99.67；唯一失败 `STUDIO-BN-005`（模型返回 REVIEW 而非 DENY，行为差异） |

**仓库 406 的构成校验**（`full-suite-batch-state.json` rows=406）：ONTO-CLEAN-QUERY 120、ONTO-HOP-LAB-QUERY 154、ONTO-SPARSE-QUERY 4、ONTO-BROKEN-QUERY 1、ONTO-FANOUT-QUERY 2、ONTO-AMOUNTS-VERIFY 16（合计 297）；TELECOM-CYPHER-AGENT 98；STUDIO-TELECOM-BN 9、STUDIO-TELECOM-AR 2。README 的 581/406/11 与代码/状态一致（除上述脚本 7 vs DB 11 的可复现性问题）。

### 6.3 设计 880 vs 仓库 406：差异

| 维度 | 设计 880 | 仓库 406 |
| --- | --- | --- |
| 单位 | 同一条 End-to-End 自然语言问账，全部面向 EnterpriseAtlas/BillingAdvisor | 3 类不同被测对象：本体引擎（297，确定性结构/金额用例）、NL→Cypher 服务（98）、Studio 真实 Agent（11） |
| 本体/数据 | 120 实体/250 关系（48 原始实体/32 原始关系 + 仿真）；33,287 facts/56,555 edges；企业财务 12 域 | 120 实体/47 关系；360 节点/94 边；电信计费 12 域；两套数据不重叠 |
| 问题风格 | 企业问账口语：员工/部门/组织树/账期/税费/户均/人均/混合 SQL/越权/歧义；含 146 跨月、39 双目标、182 多路径对账 | 实体名/主键/关系路径/金额核对等结构性查询；Cypher 真实场景含业务编号、口语、澄清、拒绝；Studio 用例是 CUS_001/INV_001 样例 |
| 金标 | 结构化 `expect`（精确金额字符串、periods、metric、mode、tree、device、delta、result、code）；`absent` 禁出字段；本地 `grade` 递归精确比较 | 本体：`steps` 期望对象（keys/hop/relations/proofs/values）；Cypher：`gt` + 期望文本 + `mustContain`；Studio：自然语言 `expected_answer` + must_contain/must_not_contain + LLM 裁判 |
| 运行链路 | Studio 2.3 `/api/eval` → Agent → `atlas_query` → `enterprise_read` → `read_facts`(business) → 宿主 `atlas.resolve.v1`/`atlas.read.v1` → Hybrid-Billing（DuckDB+LadybugDB） | agent-eval → 8005 本体适配器 / 8006 NL→Cypher（8004）/ Studio `/api/run`（QuickJS 工具脚本） |
| 证据/报告 | README 自述 836 replay + 44 field + 51 gateway + 10 unit；本报告复算 836/836（见 §6.6） | 状态/报告齐全：405/406；73/73 real；唯一 BN-005 失败；`full-suite-batch-state.json` 406 行 |
| 真实模型验证 | 本机未跑；设计自带报告仅 Linux + QuickJS/reference 解析器 + 早先 9 条优化器/agent-eval 联调 | 本轮 main 栈真实 DeepSeek + OpenCode 实跑（studio-runtime）；agent-eval 基础设施由 eval-infra 搭建（见其报告） |

**因此**：不能用“880 条 vs 406 条”直接比较覆盖率或难度；二者不是同一被测对象、同一数据或同一金标口径。设计 880 的定位是**企业问账 E2E 回归/挑战集**；仓库 406 是**电信本体引擎 + NL→Cypher + Studio Agent** 的混合测试体系。

### 6.4 能否直接导入独立 agent-eval 1.2.0

**不能直接导入**，原因分层：

1. **文件格式**：agent-eval 用例导入只支持 `.xlsx/.xlsm`（单文件 ≤20 MB、≤5000 行）；文档明确“用例资产统一使用 Excel 导入导出，**不再提供 JSON 文件格式**”（`agent-eval/docs/architecture/04-case-grading-and-trace-contract.md:18,23-24,65`；`backend/agent_eval/api/v1/cases.py:1384-1400`）。`all.jsonl` 是 JSONL，且是 Optimizer 本地格式。
2. **字段模型**：agent-eval 的 `CaseBase` 需要 `code/name/case_type`；SINGLE 必须有 `query`；执行需绑定环境，`environment_id`/`environment_code`；评分字段是 `expected_answer`（字符串）、`expected_rules`（RuleConfig）、`judge_model_ids` 等（`schemas/case.py:326-380`；Excel 列见 `services/io/excel.py:19-67`）。`all.jsonl` 的 `id/message/slice/expect/split/family/task/issue/critical/absent` 均不是这些列；`expect` 是结构化对象，没有对应的标准列。
3. **绑定与目标**：agent-eval 用例/任务要指定执行环境；设计 880 的目标是 `EnterpriseAtlas/BillingAdvisor` + 3421 只读服务 + Studio 2.3 的 `/api/eval`。独立 agent-eval 即使导入成功，也没有可运行该目标的 Studio 2.3/Hybrid 服务（main 无 `/api/eval`，EnterpriseAtlas 不可导入）。
4. **金标语义**：设计是本地精确 `grade`（逐字段/逐数组/对象投影比较 + `absent` 禁出字段 + `route/tools` 检查）；agent-eval 标准路径是 LLM 裁判 + `expected_rules`（must_contain/must_not_contain 等）。直接转 `expected_answer` 文本会丢失 `previous/delta/value` 的精确数值对账与 `tree/device/mode` 约束；`must_contain` 规则也无法完整表达“mode/route/tree/对象结构”。

**结论**：`all.jsonl` **不能作为 agent-eval 的导入文件直接使用**；直接导入需要格式+字段+环境+目标四重适配，且仅转换格式仍无法运行。若用设计预期路径（Optimizer 2.1），则**无需转换 all.jsonl**，由 Optimizer 自动创建 SINGLE 用例，金标留本地。

### 6.5 可行路径与限制

**路径 A（设计预期，推荐用于保留全部 880 条语义）**：
`Optimizer 2.1 eval --binding atlas.binding.json --judge <MODEL_ID> --cases cases/all.jsonl --out ...`
- 前置：设计 Studio 2.3（3420）+ EnterpriseAtlas + 3421 只读服务 + 3422 可选网关；`register.mjs` 生成的 binding（target `EnterpriseAtlas/BillingAdvisor`、role finance、engine、revision）；agent-eval 项目/裁判模型数字 ID/临时令牌；环境注册权限。
- Optimizer 将 880 条本地用例通过 `POST /cases` 建为 SINGLE（`request_variables={atlas_args}`、`judge_model_ids=[judge]`；`expect` 不上传），再 `POST /tasks`（SELECTED、环境、case_ids、auto_start），回收 executions；本地 `grade` 用 `expect/includes/absent/tools/route` 精确判分，平台裁判独立评分，二者都通过才算通过（`atlas.mjs:97-120`；`src/eval.mjs:145,160`；`adapters/agent-eval.mjs:153-190`）。
- **限制**：需真实模型（Docker OpenCode 或移植 main 本地 OpenCode）；需真实只读服务与数据；880 条会创建 880 个 SINGLE 用例/一次任务，注意 `--concurrency`/`--qps`/`--wait`（README 建议先评估成本）；设计包自身只跑过 9 条 Optimizer/agent-eval 联调，880 条未验证；裁判和模型会对问题/输出计费，输出进入上游。
- **本机现状**：Docker 缺失、设计栈未完成真实模型运行，因此路径 A 当前不可直接执行；需先完成 §8 的合并/运行环境。

**路径 B（把 all.jsonl 转成 agent-eval 原生用例）**：
- 写转换器生成 `.xlsx`（或逐条 `POST /api/v1/cases`），列映射建议：
  - `用例编号` ← `id`（HB0001/HF001，≤64）；`用例名称` ← `id + " · " + slice`；`用例类型` ← `SINGLE`；`用例状态` ← `ACTIVE`；`优先级` ← `P1`；`业务域标签` ← `slice,family`；
  - `环境编码` ← 新建的 `ATLAS-ENTERPRISEATLAS` 环境（`/api/eval/EnterpriseAtlas/BillingAdvisor`，带运行令牌、revision、Idempotency-Key 模板与 `atlas_args` 模板；或目标 main 的自定义环境）；
  - `请求变量(JSON)` ← `{"atlas_args":"{}"}`（设计 2.3 注册模板）或按 main 环境模板为空；
  - `固定输入` ← `message`；`预期口径/数值` ← 将 `expect` 渲染为可读文本/JSON；`规则校验配置(JSON)` ← 由 `expect.code/value/absent` 生成 must_contain/must_not_contain（仅近似）；
  - `裁判模型编码` ← 项目已有裁判；必要时 `judge_strategy`/`grading_mode`。
- 用 `POST /api/v1/cases/import?dry_run=true` 预览后正式导入（5000 行上限内）；再建任务/环境。
- **限制**：金标精度下降（尤其 delta/prev/result/tree/device/mode/route/absent）；仍需可运行目标与数据；若目标换成仓库 main 资产，数据宇宙不重叠，答不对。**因此路径 B 只能作为“格式转换 + 近似规则判分”的应急方案，不能替代路径 A 的精确业务金标。**

**路径 C（不经过 agent-eval，直接用设计 `live.mjs`）**：
- `HYBRID_AGENT_TYPE=agent|plan|atlas` 可对单条/子集做协议/意图/Studio `/api/run` 验证（`docs/Agent.md:5-69`），但不是 agent-eval 的用例库/任务/裁判体系，也不支持直接 `all.jsonl` 的批量并发管理（需逐条循环/自定义脚本）。可作设计基线的快速验证，不替代评测平台。

### 6.6 本地金标与 Optimizer 兼容性实测

脚本 `runtime/compare/optimizer-compat.mjs`，直接使用设计 Optimizer 2.1 的 `src/cases.mjs` 的 `loadCases`/`grade`（未改代码）：

```
all loadCases OK rows=880
extra-ar loadCases OK rows=24
organization loadCases OK rows=200
integration loadCases OK rows=51
smoke loadCases OK rows=27
field loadCases OK rows=44
optimizer billing loadCases OK rows=9
replay-vs-all: total=880, replay=836, pass=836, missing=44, fails=0
```

含义：
- `all.jsonl` 的 880 条完全满足 Optimizer 2.1 的输入约束（字段白名单、ID、expect.status、split/family/task/issue、`critical/absent` 等均通过；`task=read/guard` 与 `issue=OTHER/GUARD` 是 Optimizer 的合法词表）。
- 以设计自带的 `reports/replay.jsonl` 输出对 836 条 HB* 复算，`grade` 逐字段精确比较 **836/836 通过**（44 条 HF 不在 replay，见 `field.json` 44/44、`field-before.json` 38/44）。
- 这证明：**all.jsonl 是 Optimizer 2.1 的合法评测集，且本地金标与设计 replay 输出自洽**；但它不是 agent-eval 的直接导入格式。

证据：`runtime/compare/optimizer-compat.txt`、`runtime/compare/optimizer-compat.mjs`。

---

## 7. 文档与代码一致性核查

### 7.1 设计包

| 编号 | 发现 | 证据/影响 | 等级 |
| --- | --- | --- | --- |
| D1 | README 的“路由”统计（646/69/77/88）与 `all.jsonl` 元数据（646/69/**76**/**89**）差 1；`distribution.json` 与 all 一致（76/89），`summary.json` 与 README 一致（77/88） | README:71-72；`reports/summary.json` vs `reports/distribution.json`。README 已解释“含一条执行后发现分母为零的复核（HF015），终态按终态、路由按实际执行”，所以不是造假，但下游若只读 all.jsonl 无法复现 77/88；建议给 HF015 补实际路由字段或从 all 统计中注明排除 | 低（数据口径说明） |
| D2 | 文档版本漂移：Studio `README` 2.3.0；`docs/Studio-2.0.md` 标题 2.1.0；`docs/semantic-routing.md` 写 Studio 2.2；`docs/agent-eval.md` 标题“Studio 2.1”；`Atlas-Optimizer-2.1/Agent-Eval.md` 图示写 Studio 2.1 | 读者可能误以为注册/运行协议对应 2.1/2.2 而非 2.3；实际代码为 2.3.0 | 低（文档） |
| D3 | Windows 包“附带 x64 原生库”未包含 LadybugDB 依赖的 `libcrypto-3-x64.dll`/`libssl-3-x64.dll`；默认加载 `lbugjs.node` 报 “The specified module could not be found”；README 自述“尚未在 Windows 实机执行” | 本机实测：默认失败；补 PATH 后成功。DuckDB 的 `duckdb.dll` 已捆绑。这是 Windows 可运行性的实际缺口 | 中（打包/运行） |
| D4 | 设计包完整性清单：`SHA256SUMS.txt` 共 1,636 项，覆盖 `dist/`、`node_modules/` 与源码；本次**未逐项校验全部 1,636 个哈希**，只做了文件/版本抽取与定向加载 | 若用于正式发布/供应链验收，应完整跑 `SHA256SUMS` 校验；本次未发现包内缺失文件，但未做全量完整性证明 | 低（未做全量校验） |
| D5 | 880 条主集的“验证结果”来自自带参考解析器/QuickJS（服务器端确定性解析），并非真实模型；README 已明确“QuickJS 演示模型没有调用真实推理服务”“不能推断未知问法准确率/Token/长尾/20并发” | README:76-80；本次复算仅验证本地金标，不构成精度证据 | 说明性（须引用边界） |
| D6 | `reports/agent-eval/` 归档 9 条历史批次（B01–B09，2026-12-30，Atlas43Lab，quickjs，judge=10），并非 Hybrid-Billing 880 / EnterpriseAtlas；README 的“此前 3.0 33 条联调”与本版“未重跑上游裁判”需结合阅读 | `Atlas-Optimizer-2.1/reports/agent-eval/after/manifest.json`、`summary.json`；`Hybrid-Billing/README.md:80`。不矛盾，但容易把 9 条历史证据误当 880 验证 | 低（呈现） |
| D7 | 设计 `Hybrid-Billing/README.md:15` 的启动流程依赖 `Atlas-Studio-2.3` 与 `Hybrid-Billing` 同级；`launch.mjs` 用 `io.mjs` 的 `studio` 探测 `/../Atlas-Studio-2.3` 或 `/../../atlas-agent-studio`，移动目录会失败或误选仓库旧 Studio | `src/io.mjs:18-22`；`launch.mjs:23`。部署时需保持目录布局或设 `STUDIO_HOME` | 低（部署） |

### 7.2 仓库 main

| 编号 | 发现 | 证据/影响 | 等级 |
| --- | --- | --- | --- |
| R1 | 根 README 仍写“运行时在隔离 Docker 容器启动 OpenCode”“Docker 故障会导致运行失败，不会回退宿主机执行”，与代码 `pool.js`（Windows 默认本地 OpenCode）和提交 `8893a20`/`cf29ff6` 矛盾 | `atlas-agent-studio/README.md:3,9-17,69-79` vs `src/pool.js:7-35`；本地模式只写在 `atlas-platform/test-suite/integration/README.md:16-28` | 中（文档误导部署） |
| R2 | root `package.json` version 0.1.0，而 atlas-platform README 称本仓库为 Atlas 4.3 本地改造版；版本未随功能/资料更新 | `atlas-agent-studio/package.json:3`；`atlas-platform/README.md:3,55-57` | 低 |
| R3 | 本地 Windows 真实模型所需的 `opencode-windows-x64@1.19.6` **不在** `sandbox/package.json`/`package-lock.json`（锁的是 `opencode-linux-x64@1.3.10`），只在 integration README 说明；全新 `npm ci` 后直接 `node src/server.js` 会在启动 OpenCode 时找不到二进制 | `sandbox/package.json:1`；`integration/README.md:20-23`；studio-runtime 实际另行安装 | 中（可复现性） |
| R4 | 仓库 main 没有 Studio 2.3（`/api/targets`、`/api/eval`、运行令牌、受信解析、controls、business/checkpoint/assert、register.mjs、Reader）；这些只存在于远端 feature 分支 | `live-api-evidence.txt` 404；`git diff main..feature`；`feature` 63 文件不含 `atlas-platform` | 高（架构差异，非 bug） |
| R5 | 集成脚本与 DB 状态的可复现性：`ae-setup.mjs` 只定义 7 条 Studio 用例（BN 001–005、AR 001–002），但 `full-suite-batch-state.json`/报告有 11 条（BN 009 条 + AR 2 条）；integration README 写“BN 5 条”、环境 `STUDIO-TELECOM-ONTO=4/AR=5/BN=6`，而全量报告中 Studio 只有 BN/AR 两环境、9/2 条 | `ae-setup.mjs:145-183`；`full-suite-batch-state.json` rows；`integration/README.md:33,48-54`；`full-suite-batch-report.md` 表 | 中（复现 11 条需手工补/DB 现状） |
| R6 | `ae-setup.mjs`/`ae-full-batch.mjs` 等硬编码 `admin/admin123`、`PROJECT=1`、`C:/Users/ADMINI~1/...`/`D:/Atlas/...` 路径；不适合作为通用部署脚本 | `ae-setup.mjs:2-3,28-36`；`ae-full-batch.mjs:1-30` | 低（本地演示） |
| R7 | 8004/8005/8006 服务源码硬编码 `D:/Atlas/...`、`C:/Users/Administrator/.local/share/opencode/auth.json` 等绝对路径/密钥读取路径 | `telecom-cypher-service/server.mjs`、`cypher-agent-service/server.mjs:10-25`、`ontology-eval-adapter/server.mjs:4-8`；本次不改，query-services 负责适配 | 中（可移植性） |
| R8 | 581/406/405/11、405/406、73/73 等核心数字与代码/状态一致；4 个仓库资产与 main 兼容且端到端可运行（本轮实测 4 工程 10 条请求） | `full-suite-batch-state.json`、`full-suite-batch-report.md`、`asset-validation.txt`、studio-runtime 摘要 | 正面 |
| R9 | 仓库 vendored agent-eval 版本 1.2.0；与独立克隆 1.2.0 一致（版本层面） | `atlas-platform/services/agent-eval/backend/pyproject.toml:3`；`agent-eval/backend/pyproject.toml:3` | 正面 |
| R10 | 仓库资产与设计资产同名不同格式（Atlas43Lab） | §4.2；`asset-validation.txt` | 低（易误用） |

---

## 8. 若要以设计为准，还缺什么

### 8.1 P0（缺了就不能跑通设计主线）

| 缺口 | 现状 | 需要做什么 |
| --- | --- | --- |
| Studio 2.3 受信运行时进入 main | 仅在 `feature/studio-v2-runtime@8b7a126`；main 无 `/api/targets`、`/api/eval`、run token、Idempotency、revision、controls、`business/checkpoint/assert`、reader、register | 合并/移植 feature 的 `c828057…8b7a126` 到 main（或把 main 资料合入 feature 作为发布分支）；解决与 main `8893a20/cf29ff6` 在 `pool.js`/`sandbox/worker.js`/`server.js` 的冲突 |
| Windows 本地真实 OpenCode 与 2.3 的兼容 | main 的本地 OpenCode 只在 main 分支；2.3 的本地仅 QuickJS+demo | 把 `ATLAS_SANDBOX_LOCAL`/`ATLAS_OPENCODE_BIN`/Windows 会话隔离逻辑移植进 2.3 的 pool/worker；用真实模型跑 2.3 的 turns/eval 路径（不要只跑 main 的旧 `/api/run`） |
| Hybrid-Billing 3.1 运行资产 | 只在 zip；仓库无 Hybrid-Billing/HybridOntology/33k 数据/880 用例/参考解析器 | 把 Hybrid-Billing 纳入发布物/仓库（或明确外置依赖）；Windows 需同时带 `duckdb.dll/duckdb.node` 与 `lbugjs.node` 的 OpenSSL 3 依赖，或文档化安装 OpenSSL 3 x64 |
| 只读宿主服务 | 设计依赖 3421 的 `atlas.resolve.v1`/`atlas.read.v1` + `ATLAS_READ_CONFIG/TOKEN`；main 无 | 部署 `Hybrid-Billing/src/service.mjs`（或实现协议的生产网关）；配置 target/role/finance/allow/tenant/subject/snapshot/policy；确保 3420/3421 不冲突 |
| agent-eval 桥接 | 独立 agent-eval 1.2.0 可用；但 main 无 register、无 `/api/eval` | 采用设计 `register.mjs` + Optimizer 2.1 `eval`；在 agent-eval 项目建裁判模型/环境；运行 880 条；保留本地 gold 精确判分 |
| 真实运行环境 | 本机无 Docker；设计 2.3 真模型需 Docker | 二选一：① 合入 main 的 Windows 本地 OpenCode，走本地真实模型；② 提供 Linux x64 Docker/BuildKit 运行 2.3 镜像。无论哪条，都需单独验证 `ATLAS_READ_CONFIG` 路径与 2.3 的 `/api/eval` |

### 8.2 P1（决定“以设计为准”是否可信/可复现）

- **880 条真实模型批跑 + 盲测**：设计仅做 QuickJS/参考解析器回归与 9 条历史 Optimizer/agent-eval 联调；要宣称准确率/成本/时延，需在真实模型上跑 880，并按设计 README:106 的建议另建按客户/时间/语义家族隔离的盲测集，区分“可直接回答/必须澄清/应拒绝”。
- **金标与数据的生产边界**：设计为单一仿真企业+探针；`Hybrid-Billing/README.md:94` 明确币种/冲正/异步水位/历史汇率未纳入；Gauss 现场接入未知（`docs/Gauss.md`）。生产化需按现场口径重做数据/映射，并实现 `stores.mjs` 的 `query/cypher` 或接生产网关。
- **可复现性**：把 880、extra-ar 24、integration 51、field 44 纳入固定版本；在仓库/CI 中固化报告；给 `summary.json` 与 `distribution.json` 的 1 条差异补注；设计 Optimizer/agent-eval 的 880 批量运行脚本与成本设置。
- **文档版本统一**：README 2.3、docs 2.1/2.2、agent-eval 1.2.0 对齐；根 README 更新 Windows 本地模式；`ae-setup.mjs` 的 7 vs 11 条对齐。
- **Windows 打包**：补 OpenSSL 3 DLL 或明确前置条件；在 Windows 实机重跑 `launch --check`/`npm test`/`verify`/`gateway:test`；设计 README 已标注“尚未在 Windows 实机执行”，这一步必须补。

### 8.3 P2（治理/工程化，设计已明显优于 main）

- 用 `ATLAS_RUN_TOKEN`/`Idempotency-Key`/revision/角色白名单替代 main 的裸 `/api/run`；agent-eval 环境通过 `register.mjs` 锁定 target/engine/role/revision，不把管理令牌写入绑定。
- 把只读回执校验（`reader.js`）作为硬门禁；保留 `absent` 禁出字段、金额不泄露、零分母复核等规则。
- 清理 main 集成脚本中的硬编码凭据/绝对路径、仓库服务的 `D:/Atlas` 绝对路径，改为配置。
- 对设计 `atlas.read.v1` 服务做多用户/轮换/审计/权限的正式网关（当前 `service.mjs` 明确是单进程/单身份仿真，不能当生产 IAM）。

### 8.4 建议的合并顺序（若目标是“以设计为准”）

1. 以 `feature/studio-v2-runtime@8b7a126` 为基线创建 `integrate/design-3.1`，保留其 2.3 受信运行时；
2. cherry-pick main 的 `8893a20`（本地沙箱/运行历史/调用链）、`cf29ff6`（Windows 默认本地）并适配到 2.3 的 `pool.js/worker.js`（2.3 的 turns/controls 与本地 OpenCode 并行不冲突；注意 2.3 的 `ATLAS_ENGINE` 与 main 的 `ATLAS_SANDBOX_LOCAL` 语义要二选一统一）；
3. 合并 `atlas-platform` 资料到同一分支（资产/测试/服务/优化器），保留旧资产可导入性（设计 2.3 已兼容 v1）；
4. 纳入 Hybrid-Billing 3.1 + Optimizer 2.1；补 OpenSSL 3 运行库；在 Windows 上跑 `launch --check`/`npm test`/`verify`/`gateway:test`；
5. 启动设计栈（3420/3421/3422 或隔离端口）→ 真实模型（本地 OpenCode 或 Docker）→ 注册 agent-eval 环境 → Optimizer 2.1 跑 880（先小批量，按成本评估）；
6. 按 §8.2 做盲测/生产数据边界/文档与 CI 固化。

---

## 9. 最终结论（对用户的两个问题）

1. **同产品线吗？** 不是同一条发布线；是同一代码库/同一原始本体母本分叉出的两条演化线。设计包 Studio 2.3 = 仓库的 feature 分支（不在 main），Hybrid-Billing 3.1/Optimizer 2.1/880 用例/33k 数据**不在仓库任何分支**；main 的 Atlas 4.3 电信资料、Windows 本地 OpenCode、Atlas43Lab/TelecomAtlas/AtlasEnterprise、本体 581/评测 406 也**不在设计包**。二者共有的是 Studio 基础理念 + 原始 120 实体/47 关系 schema + agent-eval 1.2.0 版本；运行本体/数据/用例/服务已经分叉（设计 120 实体中仅 48 个与仓库同名；关系仅 32/250 与仓库重合）。
2. **EnterpriseAtlas 能导入/真实运行吗？880 能直接进 agent-eval 吗？** EnterpriseAtlas 对 main：**不能导入**（HTTP 400，硬 schema 失败），也无运行所需的 `/api/eval`、受信解析/只读协议；对设计 2.3：**能导入/注册**（隔离实测 200；需要 Docker 才能真模型运行，本地 quickjs 仅 demo；还需 Hybrid-Billing 3421 只读服务）。880 条 `all.jsonl` 对独立 agent-eval：**不能直接导入**（只收 xlsx/xlsm、字段/环境/目标/金标四重不匹配）；它是 **Optimizer 2.1 的合法输入**（880/880 加载、836/836 replay 金标复算通过），应走 `Optimizer 2.1 eval + binding + Studio 2.3 /api/eval`，或者写转换器生成 xlsx/SINGLE 用例（但金标精度下降、目标仍需能答 880 的设计栈）。
3. **本轮实际端到端**：跑通的是 **main 栈**（Windows 本地 OpenCode 1.19.6 + DeepSeek + 仓库 4 个真实资产，10 条请求 200；studio-runtime/eval-infra/query-services 证据）；**设计栈真实模型 880 条批跑未完成**，不能把设计自带 QuickJS/参考解析器回归或 9 条历史 optimizer/agent-eval 联调当作 880 真实模型结果。

---

## 10. 附录：证据与复现

### 10.1 本报告生成的证据文件（均在 `runtime/compare/`）

| 文件 | 内容 |
| --- | --- |
| `asset-validation.txt` | 7 个 zip 在 main 57db1ad 与设计 2.3 两个 unpack 下的结果 |
| `live-api-evidence.txt` | main 3000 实例：`/api/state`、设计 EnterpriseAtlas 导入 400 全文、TelecomAtlas 导入 200、`/api/targets` 与 `/api/eval` 404 |
| `design-http-import.log` | 设计 2.3 隔离实例 3423 + 只读服务 3424：EnterpriseAtlas 导入 200、保存 200、target 200、revision、设计 examples/Atlas43Lab 导入 200 |
| `design-native-load-failure.log` / `design-native-load-with-openssl.log` | LadybugDB `lbugjs.node` 缺 OpenSSL 3 DLL 的加载失败；把 OpenSSL 3 DLL 加入 PATH 后的成功加载（exports=NodeConnection 等） |
| `design-studio-inprocess-tests.log` | 设计 Studio 2.3 进程内 5 个测试文件 20/20 通过 |
| `design-studio-tests.log` | `node --test` 7 文件在本子会话因 spawn EPERM 的失败记录（环境限制，非设计代码断言失败） |
| `design-check.log` | `Hybrid-Billing/src/launch.mjs --check`（3423/3424 隔离，BILLING_DIR 指向 `runtime/compare/design-check`）失败记录 |
| `optimizer-compat.txt` | Optimizer 2.1 `loadCases` 对 7 个用例集（含 all 880）加载 + replay 836/836 复算 |
| `main-studio-state.txt` | main Studio 状态快照（4 工程、模型、runs、pools；不含密钥） |
| `harness/validate_assets.mjs`、`harness/live_api.mjs`、`harness/design_import_test.mjs` | 复现脚本 |
| `harness/main-src/` | 复制自 main 的 `archive.js/schema.js/example.js`，仅用于只读校验 |
| `enterprise-design/`、`studio-*/` | 7 个 zip 的解包对照（只读副本） |
| `analyze_cases.py`、`analyze_assets.py`、`analyze_zip_assets.py`、`ontology_overlap.py` | 统计脚本 |

### 10.2 设计中未生成/未改动的范围

- 未改 `atlas-agent-studio/.data`、`atlas-agent-studio/atlas-platform`、`agent-eval` 数据库/代码、`runtime/secrets`、任何查询服务。
- 未在报告中输出 API Key、运行令牌；main 实例只读了脱敏 `/api/state`（`hasKey` 布尔），未读取模型密钥。
- 未启动设计包的 3420/3421（隔离用 3423/3424）；未运行设计真实模型或 Docker；未重跑 880 真实批跑。
- 设计 2.3 单测/导入在隔离副本/隔离数据目录执行（`design-studio-sandbox`、`design-http-data`、`design-check`），避免污染设计包原始目录。

### 10.3 关键文件行号索引

| 主题 | 位置 |
| --- | --- |
| 设计包三套件/版本 | `design-package/Atlas-Studio-2.3/package.json:3`、`design-package/Hybrid-Billing/package.json:4`、`design-package/Atlas-Optimizer-2.1/package.json:3` |
| 设计 README 定位/数据/用例 | `design-package/Hybrid-Billing/README.md:1-3,37-49,51-80` |
| 设计只读协议 | `design-package/Atlas-Studio-2.3/src/reader.js:6-35,83-115,116-180`；`docs/semantic-routing.md:25-48` |
| 设计 agent-eval 协议/注册 | `design-package/Atlas-Studio-2.3/docs/agent-eval.md:3,42-73`；`integrations/agent-eval/register.mjs:43-139` |
| 设计 Optimizer 金标/用例映射 | `design-package/Atlas-Optimizer-2.1/src/cases.mjs:58-150`、`adapters/agent-eval.mjs:153-190`、`Agent-Eval.md:58-78` |
| 设计真实模型限制 | `design-package/Hybrid-Billing/docs/Agent.md:44-59`、`src/launch.mjs:11-13` |
| main 本地 OpenCode | `atlas-agent-studio/src/pool.js:7-35`、`sandbox/worker.js:197-256`、`atlas-platform/test-suite/integration/README.md:16-36` |
| main 旧 schema/无治理 | `atlas-agent-studio/src/schema.js:48-71,109-140`、`src/server.js:120-206` |
| main 406/581/11 数字 | `atlas-agent-studio/atlas-platform/README.md:25-33`、`test-suite/integration/full-suite-batch-report.md`、`full-suite-batch-state.json` |
| 本体套件 581 | `atlas-agent-studio/atlas-platform/test-suite/ontology-test-suite/README.md:68-80`、`workspace/cases/cases.jsonl` |
| agent-eval 导入格式 | `agent-eval/docs/architecture/04-case-grading-and-trace-contract.md:18-24,65`、`agent-eval/backend/agent_eval/api/v1/cases.py:1384-1400`、`.../schemas/case.py:326-380`、`.../services/io/excel.py:19-67` |
| 原附件一致性 | `design-package/Hybrid-Billing/assets/source-schema.json`（120+47）vs `atlas-platform/agent-assets/ontology/manifest.json` |
| 设计运行本体 | `design-package/Hybrid-Billing/assets/ontology.json`、`reports/inventory.json`、`reports/topology.json` |

---

**一句话总结**：设计包是“同源但分叉”的企业问账 3.1 新战线（Studio 2.3 在 feature 分支 + 非仓库 Hybrid-Billing/Optimizer/880 用例），main 是 Atlas 4.3 电信资料 + Windows 本地 OpenCode 的旧 Studio 线；EnterpriseAtlas 只能进 2.3 不能进 main，880 条只能走 Optimizer 2.1+2.3 桥接而不能直接进 agent-eval；要以设计为准，先合并两条分支并补齐 Windows/Docker、只读服务、OpenSSL 3 运行库与真实模型/880 批跑验证。

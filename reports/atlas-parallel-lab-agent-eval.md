# Atlas Parallel Lab · DeepSeek 替代 Qwen + agent-eval 本地批跑验证报告

- 时间：2027-01-02 17:00–17:09（Asia/Shanghai）
- 对象：`design-package-3.2.1/Atlas-Parallel-Lab`（`AtlasParallel/EnterpriseRecall`）与 `design-package-3.2.1/Atlas-Studio-2.3`
- 平台：本机 agent-eval（`http://127.0.0.1:8000`，前端 `http://127.0.0.1:5173`，项目 `atlas-studio-qa`）
- 结论：**已注册真实 agent-eval 环境 #33，并完成 12 条平台批跑：11 PASS / 1 FAIL / 0 ERROR，通过率 91.67%；计划与答案的严格核对也是 11/12。** Qwen3-4B 未参与；规划器改用 `deepseek-flash`，缺失的向量模型由本地 BGE-small-en-v1.5（ONNX）补齐。

## 1. 结果摘要

| 指标 | 结果 |
| --- | --- |
| agent-eval 环境 | **#33** `ATLAS_b88f776a0a885e3c`，共享、启用、健康状态 UP |
| 目标与版本 | `AtlasParallel/EnterpriseRecall`，revision `7073cbf6d17cce72a3a4ef97632c0924531f0843afcfab66540758dfc77d4280`，role=finance，engine=quickjs |
| 平台用例 | **12 条**：`PARALLEL-DS-01`…`PARALLEL-DS-12`（平台用例 ID 596–607） |
| 完整批跑任务 | **#90**，`COMPLETED`，12 条执行（execution ID 612–623），26.12 秒，无环境重试 |
| 平台判定 | **11 PASS / 1 FAIL / 0 ERROR = 91.67%**；平均分 92.42；P95 延迟 2,247.42 ms |
| 平台裁判 | 真实 `deepseek-flash`（`DEEPSEEK-FLASH-JUDGE`），13,711 judge tokens |
| 严格语义核对 | 计划匹配 11/12；答案匹配 11/12；计划且答案同时匹配 **11/12** |
| 规划模型 | `deepseek-flash`；批跑共 12 次调用，全部 HTTP 200、`finish_reason=stop`，6,645 tokens（5,469 prompt + 1,176 completion） |
| 总模型 tokens（批跑内） | 规划 6,645 + 裁判 13,711 = **20,356** |
| 唯一失败 | `PARALLEL-DS-01`：首轮检索 shortlist 没有 `bill`，DeepSeek 输出 `CLARIFY`；平台判 FAIL、14 分 |

试跑与修正记录：

- 任务 **#88**（1 条）在请求发出前报 `请求模板变量缺失: atlas_args`，执行状态为 ERROR，**不计入结果**。原因是注册模板要求单轮空参数为字符串 `"{}"`，首次建用例时 `request_variables` 为空；已为 12 条用例补上 `request_variables.atlas_args = "{}"`。
- 任务 **#89**（1 条，`PARALLEL-DS-02`）修正后试跑：执行 #611，**PASS / 100 分**；随后创建完整任务 #90。

## 2. 这次接入实际跑的是哪条链路

```text
agent-eval worker
  └─ POST http://127.0.0.1:3010/api/eval/AtlasParallel/EnterpriseRecall   （Idempotency-Key + 运行令牌）
       └─ Atlas-Studio-2.3（AtlasParallel 资产，QuickJS 沙箱，finance / L1–L3 卡片）
            └─ 宿主受信解析与读取服务 http://127.0.0.1:3440/billing
                 ├─ 五路检索：dict 4.2 / BM25 / BGE 向量 / 结构 / 历史
                 ├─ DeepSeek 规划：http://127.0.0.1:18544/v1/chat/completions
                 ├─ 本地 BGE 向量：http://127.0.0.1:18548/v1/embeddings
                 └─ 真实 DuckDB + LadybugDB 查询、核账与最小回执
       └─ agent-eval 采集回执 → 硬规则校验 + DeepSeek Flash 裁判
```

这不是包内 `replay.mjs` 的离线回放，也不是 `offline/live.mjs` 的本地 harness 成绩：平台侧有真实的 **environment #33、case 596–607、task #90、execution 612–623**，执行由 agent-eval worker 调度并调用 Studio 的 `/api/eval` 入口。

### 2.1 规划模型：Qwen3-4B → DeepSeek Flash

新增回环适配器 [`runtime/integration/atlas321/parallel-deepseek-planner.mjs`](../runtime/integration/atlas321/parallel-deepseek-planner.mjs)：

- 接收 `runtime/model.mjs` / `runtime/expand.mjs` 原本发给 `llama-server` 的请求；
- 将 `response_format.json_schema` 转成 DeepSeek 的 JSON Object 模式，并在系统提示中附上原 JSON Schema；`/no_think` 指令被移除；
- 模型固定为 `deepseek-flash`，Key 只在代理进程内从 `runtime/secrets/deepseek.key` 读取，不写日志、不进命令行、不进 Studio 数据；
- 规划结果仍由原 `verifyPlan`、`reviewChoice`、`prepare` 校验；代理不修改计划、不补答案、不绕过守卫；
- 日志：[`planner-calls.jsonl`](../runtime/integration/atlas321/parallel-lab/logs/planner-calls.jsonl)。

DeepSeek Flash 是推理模型，`completion_tokens` 含隐藏推理。最初沿用 256 token 上限时，有一道题出现 `finish_reason=length` 且无 JSON；改为 `max_tokens=2048` 后批跑 12 次全部 `stop`。那次截断发生在正式批跑前，不计入 12 条结果。

### 2.2 向量通道：补上真实 BGE-small-en-v1.5

设计包没有附带权重，DeepSeek 本身也不提供 embeddings。本次没有绕过向量通道，而是在 [`runtime/integration/atlas321/parallel-embed/embed-server.mjs`](../runtime/integration/atlas321/parallel-embed/embed-server.mjs) 用 `transformers.js` 加载 **`Xenova/bge-small-en-v1.5` ONNX fp32**：

- 384 维、CLS 池化、L2 归一化，输出与 `runtime/vector.mjs` 的 `bge-small-en-v1.5` 契约一致；
- 模型从 Hugging Face 下载到 `runtime/integration/atlas321/parallel-lab/models/`（约 134 MB），未写入设计包；
- **12/12 题的 shortlist 顺序与 band 与厂商 `results/audit.recall.json` 完全一致**；
- 厂商实测使用 GGUF F16 + llama.cpp，这里使用同模型的官方 ONNX 导出；模型能力相同但实现不同，未声称 embedding 数值逐位一致，只核对了这 12 条的检索结果。详见 [`embed-calls.jsonl`](../runtime/integration/atlas321/parallel-lab/logs/embed-calls.jsonl)。

### 2.3 宿主服务与 Studio

- [`parallel-lab-read-service.mjs`](../runtime/integration/atlas321/parallel-lab-read-service.mjs)：端口 3440，持有只读宿主。按 `read-policy.json` 校验目标、租户、角色、快照口径与只读令牌；执行检索、规划、守卫、`prepare` 和真实查询；把计划失败转换为受控的 CLARIFY/REVIEW 回执。日志 [`read-service.jsonl`](../runtime/integration/atlas321/parallel-lab/logs/read-service.jsonl)。
- [`parallel-lab-studio.mjs`](../runtime/integration/atlas321/parallel-lab-studio.mjs)：端口 3010，启动当前 `Atlas-Studio-2.3`，加载 `AtlasParallel/EnterpriseRecall` 资产，QuickJS 引擎，角色 finance，`ATLAS_RESOLVE_MS=150000`，运行令牌与管理令牌分离。
- 环境与资产由官方 `register.mjs` 和 `studio/AtlasParallel.zip` 产生；资产导入记录见 [`studio-run-q2.json`](../runtime/integration/atlas321/parallel-lab/logs/studio-run-q2.json)。
- 平台注册回执：[`atlas.binding.json`](../runtime/integration/atlas321/parallel-lab/atlas.binding.json)。

> 探活说明：注册脚本把受保护的 `/api/targets/AtlasParallel/EnterpriseRecall` 设为 `health_path`。平台探活不带运行令牌，因此该路径返回 HTTP 401；agent-eval 按其 `< 500 即 UP` 的口径记录为 UP，真实执行路径带运行令牌成功完成 12 次。这是官方注册模板的行为，不是鉴权失败。

## 3. 平台注册与环境状态

| 项目 | 值 |
| --- | --- |
| 环境 ID / 编码 | **33** / `ATLAS_b88f776a0a885e3c` |
| 显示名 | `Atlas Parallel Lab · DeepSeek planner + BGE (12 cases)` |
| base_url / API path | `http://127.0.0.1:3010` / `/api/eval/AtlasParallel/EnterpriseRecall` |
| 健康状态 | **UP**（可见于环境列表） |
| 可见性 | SHARED |
| 环境变量 | `atlas_run_token`（secret，值不回显）；另注册了用例级 `atlas_args="{}"` |
| 平台项目 | `atlas-studio-qa`（id=7） |
| 平台裁判 | `DEEPSEEK-FLASH-JUDGE`（id=10，`deepseek-flash`） |
| 当前平台规模 | 用例 **113**（旧 101 + 新 12）；环境 **4**；任务 **8**（旧 5 + 试跑/修正 3） |
| 前端 | `http://127.0.0.1:5173/login?redirect=/p/atlas-studio-qa/cases` 可访问 |

旧 101 条用例、5 个旧任务、旧环境 #31/#32/#24 未被修改；新用例只属于环境 #33。注册元数据见 [`cases.json`](../runtime/integration/atlas321/parallel-lab/cases.json)。

### 3.1 用例构造

12 条问题、金标答案和期望计划均来自 `design-package-3.2.1/Atlas-Model-Trial/results.json` 的 12 条完整参考；硬规则要求答案包含参考数值（第 12 题要求 `Du Hong`），并禁止出现 `CLARIFY`。未自定义字段（平台不允许未登记的自定义字段），未修改金标去迁就 DeepSeek。

## 4. 12 条批跑逐题结果

任务 #90，`COMPLETED`；执行 612–623。平台判定与严格核对一致。

| 用例 | 执行 | 问题 | 平台 | 分数 | 计划/答案 | 实际回执 |
| --- | ---: | --- | --- | ---: | --- | --- |
| PARALLEL-DS-01 | 612 | What did November set us back altogether? | **FAIL** | 14 | ✗/✗ | `CLARIFY`：度量需澄清 |
| PARALLEL-DS-02 | 613 | How much extra … beyond our plan in November? | PASS | 100 | ✓/✓ | Overage 3682.02 CNY |
| PARALLEL-DS-03 | 614 | How big was the government's cut …? | PASS | 100 | ✓/✓ | Tax 435.36 CNY |
| PARALLEL-DS-04 | 615 | How much money did you receive … before reversals? | PASS | 100 | ✓/✓ | Payments 6021.09 CNY |
| PARALLEL-DS-05 | 616 | How much money had actually come back …? | PASS | 100 | ✓/✓ | Refunds received 141.03 CNY |
| PARALLEL-DS-06 | 617 | At the end of November how much was left …? | PASS | 100 | ✓/✓ | Outstanding 1808.82 CNY |
| PARALLEL-DS-07 | 618 | How many megs … across all our lines? | PASS | 100 | ✓/✓ | Usage 1507670 MB |
| PARALLEL-DS-08 | 619 | How much of November's included data went untouched? | PASS | 100 | ✓/✓ | Allowance remaining 64091 MB |
| PARALLEL-DS-09 | 620 | If November's bill were split evenly …? | PASS | 96 | ✓/✓ | Cost per account 137.30 CNY/account |
| PARALLEL-DS-10 | 621 | … November payments … net of refunds? | PASS | 100 | ✓/✓ | Net paid 5880.06 CNY |
| PARALLEL-DS-11 | 622 | Where did the jump in this month's spend come from? | PASS | 100 | ✓/✓ | Bill change +501.51、Overage +473.12、Tax +28.39 CNY |
| PARALLEL-DS-12 | 623 | Who chewed through the most bandwidth in November? | PASS | 100 | ✓/✓ | Du Hong |

- 平台 11/12 = **91.67%**；严格计划+答案 11/12；答案本身 11/12。
- 正确题的裁判分数为 96–100（第 9 题 96、第 4 题 99），差异来自裁判对表述完整度的主观评分，不是业务值错误。
- 没有环境错误、超时、重试或缺失执行；任务 26.12 秒完成。逐题完整详情、裁判理由与硬规则结果见 [`platform-results-batch.json`](../runtime/integration/atlas321/parallel-lab/platform-results-batch.json)；与计划日志的连接结果见 [`platform-analysis-batch.json`](../runtime/integration/atlas321/parallel-lab/platform-analysis-batch.json)。

### 4.1 失败题根因

`PARALLEL-DS-01` 的 shortlist 为：

```text
refund, wait, write, latefee, adjust, paid, transfer, open
```

其中没有 `bill`。DeepSeek 在授权集合内无法选择 `bill`，返回 `unknown/clarify`，守卫将其作为 `CLARIFY` 回执；平台硬规则同时失败（缺 `7688.88`、出现 `CLARIFY`），裁判给 14 分。这不是 DeepSeek 调用失败、JSON 不合规或平台故障，而是**首轮召回没有覆盖目标度量**。

对照厂商同口径 `short` 结果：也是 **11/12**，失败同样是第 1 题，但当时 Qwen3-4B 在缺少 `bill` 的 shortlist 里误选 `write`，给出了“Write-offs 5880.06 CNY”的错答；DeepSeek 改为澄清，避免了一个自信错答，但严格通过率没有提高。厂商 `full` 回放为 9/12、`adaptive` 为 10/12；本次 Studio 资产只走“单次 shortlist 规划”路径，没有启用 `expand.mjs` 的弱证据改写补检，所以与 `short` 对照最接近。详见 [`Atlas-Parallel-Lab 集成报告`](atlas-parallel-lab-integration.md) 和厂商 `results/replay.json`。

## 5. 限制与未完成项

1. **只有 12 条完整金标**：这是新设计自带的完整答案验证集，不是 469、240 或 178 条；不能据此宣布企业问账整体准确率或生产就绪。设计评审本身也建议继续实验、暂缓生产发布。
2. **没有运行 Qwen3-4B**：按本次要求由 DeepSeek 替代规划器；因此没有 Qwen vs DeepSeek 的同条件对照，不能把本次 11/12 归因于模型升级或退化。
3. **DeepSeek 存在运行间波动**：平台批跑中第 3 题选 `tax` 得 435.36 CNY；批跑前一次 `offline/live.mjs 3` 单测选 `taxpct` 得 5.66%。两次提示、检索与模型相同。平台结果只代表本次一次批跑，不是稳定总体准确率。建议后续做 3 次以上重复或扩大可复核用例后再比较。
4. **BGE 实现不同**：本次是 ONNX fp32（transformers.js）；厂商是 GGUF F16 + llama.cpp。12 条 shortlist/band 完全一致，但未逐向量比对，不能外推到全部语料。
5. **只走 short 路径**：平台环境使用资产当前的单轮回执流程，未实现 `adaptive` 的弱证据改写补检，也未验证多目标/多轮。
6. **探活 401 的语义**：平台把 <500 视为 UP；受保护目标本身返回 401。真实任务执行成功，但若后续平台改为严格 2xx 探活，需要为 Studio 增加独立公开健康端点或调整健康路径。
7. **未推送 Git**：根目录仍不是 Git 仓库，目标远端/分支与 GitHub 认证尚未提供；本次没有 push。
8. **运行依赖本机后台进程**：DeepSeek 代理、BGE 服务、只读宿主、Studio 3010 都是本地后台进程；重启后需重新启动，命令见 [`runtime/integration/atlas321/parallel-lab/README.md`](../runtime/integration/atlas321/parallel-lab/README.md)。

## 6. 证据与复现入口

| 证据 | 位置 |
| --- | --- |
| 环境注册回执 | [`atlas.binding.json`](../runtime/integration/atlas321/parallel-lab/atlas.binding.json) |
| 12 条用例定义/期望计划/规则 | [`cases.json`](../runtime/integration/atlas321/parallel-lab/cases.json) |
| 任务 #90 全量执行详情 | [`platform-results-batch.json`](../runtime/integration/atlas321/parallel-lab/platform-results-batch.json) |
| 平台+计划审计连接结果 | [`platform-analysis-batch.json`](../runtime/integration/atlas321/parallel-lab/platform-analysis-batch.json) |
| 试跑/修正记录 | [`platform-results-pilot.json`](../runtime/integration/atlas321/parallel-lab/platform-results-pilot.json)、[`platform-pilot.log`](../runtime/integration/atlas321/parallel-lab/logs/platform-pilot.log)、[`platform-batch.log`](../runtime/integration/atlas321/parallel-lab/logs/platform-batch.log) |
| 规划与裁判调用证据 | [`planner-calls.jsonl`](../runtime/integration/atlas321/parallel-lab/logs/planner-calls.jsonl)、[`read-service.jsonl`](../runtime/integration/atlas321/parallel-lab/logs/read-service.jsonl) |
| 向量服务证据 | [`embed-calls.jsonl`](../runtime/integration/atlas321/parallel-lab/logs/embed-calls.jsonl)、[`embed-server.log`](../runtime/integration/atlas321/parallel-lab/logs/embed-server.log) |
| 服务启动与批跑脚本 | [`parallel-lab/README.md`](../runtime/integration/atlas321/parallel-lab/README.md) |
| 平台内查看 | 前端任务页任务 **#90**；环境 **#33**；用例 `PARALLEL-DS-01`…`12` |

关键脚本：

- [`parallel-deepseek-planner.mjs`](../runtime/integration/atlas321/parallel-deepseek-planner.mjs)
- [`parallel-lab-read-service.mjs`](../runtime/integration/atlas321/parallel-lab-read-service.mjs)
- [`parallel-lab-studio.mjs`](../runtime/integration/atlas321/parallel-lab-studio.mjs)
- [`parallel-lab-register.mjs`](../runtime/integration/atlas321/parallel-lab-register.mjs)
- [`parallel-lab-platform-cases.mjs`](../runtime/integration/atlas321/parallel-lab-platform-cases.mjs)
- [`parallel-lab-platform-run.mjs`](../runtime/integration/atlas321/parallel-lab-platform-run.mjs)
- [`parallel-embed/embed-server.mjs`](../runtime/integration/atlas321/parallel-embed/embed-server.mjs)

密钥处理：DeepSeek Key 与平台运行令牌分别从 `runtime/secrets/` 读取；代理不记录认证头；对 33 个新增/证据文件做密钥与通用 token 扫描，**0 命中**。

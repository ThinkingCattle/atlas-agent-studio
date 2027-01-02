# Atlas 本地真实仿真评测实验室

> 搭建日期：2027-01-01（Asia/Shanghai）  
> 位置：`D:\GitSpace\Atlas` · Windows x64 · 无 Docker/WSL · Node 24 + Python 3.14  
> 原则：**资产、本体、数据是仿真；模型调用、Agent 执行、工具/工作流、数据库、队列、裁判、批跑全部真实运行。**

> **Git 交付（2027-01-02）：** 最新代码、Agent 资产、Atlas-Optimizer-2.1、测试用例与真实数据、全部报告已推送到 [`ThinkingCattle/atlas-agent-studio` 的 `atlas-lab-3.2.1` 分支](https://github.com/ThinkingCattle/atlas-agent-studio/tree/atlas-lab-3.2.1)。该分支以 `main`（`57db1ad`）为基线，先包含查询服务与 SQL 模拟器提交 `fb259ac`，再加入交付提交 `078b81a`；**不修改 `main`**。交付共 905 个文件（约 78 MB），详见 [Git 交付清单](reports/git-delivery-2027-01-02.md)。
>
> **最新变更（2027-01-02 17:09）：** 按“Qwen3-4B 先用 DeepSeek 验证”的要求，已把 Parallel Lab 规划器接到 `deepseek-flash`，并用本地真实 BGE-small-en-v1.5（ONNX fp32）补齐向量通道。已注册 agent-eval 环境 **#33**（`AtlasParallel/EnterpriseRecall`，12 条用例 596–607），真实平台任务 **#90** 完成：**11 PASS / 1 FAIL / 0 ERROR = 91.67%**，平均分 92.42；计划与答案的严格核对也是 **11/12**。失败题为第 1 题，shortlist 缺少 `bill`，模型按守卫返回 `CLARIFY`。批跑 12 次规划调用全部 HTTP 200，规划 6,645 tokens + DeepSeek 裁判 13,711 tokens。详见 [Parallel Lab · DeepSeek + agent-eval 验证报告](reports/atlas-parallel-lab-agent-eval.md)。
>
> **上一变更（2027-01-02 16:40）：** 已将 `Atlas-Parallel-Lab` 最新设计并入当前 3.2.1 工作代码：英文主 Agent / 五路检索 / 置信度实验、`Atlas-Model-Trial`、英文数据层 `Hybrid-Billing/en` 和 `AtlasParallel` Studio 资产。离线验证 **11/11 测试通过**，short/full/adaptive 回放 **11/12、9/12、10/12** 与厂商结果一致；当前 Studio 2.3 可导入资产并取得 `AtlasParallel/EnterpriseRecall` 目标。该设计仍作为独立实验路径保留，未替换现有中文 3.2.1 默认链路。详见 [Atlas-Parallel-Lab 并入报告](reports/atlas-parallel-lab-integration.md)。
>
> **更早变更（2027-01-02 11:36，真实 DeepSeek live）：** 已把真实 DeepSeek 接入 3.2.1 并实跑全量 live：模型经回环代理读取 `runtime/secrets/deepseek.key`，调用 `deepseek-flash`。加固后的 live 全量 **452/469 = 96.38%**（direct 376/393 = 95.67%，guard 76/76 = 100%）；实际调用 **905 次、1,023,607 tokens，全部 HTTP 200**。原样 live 路径（auto tool_choice、无严格卡片提示）在 S01 两次只有 **18/24** 和 **12/24**，模型大量自行追问而不调用工具，原样全量尝试中止；随后加入 `tool_choice` 与 live-only 严格卡片提示。与既有电信 76 条合并后的混合口径为 **526/545 = 96.51%**。详见 [Atlas 3.2.1 真实 DeepSeek 接入与全量 Live 批跑报告](reports/atlas-3.2.1-live-deepseek.md)。
>
> **上一版变更（2027-01-01 15:29，agent-eval 旧栈）：** 活动评测集重建为 **100 条真实业务问法**：**24 条企业月度账单用户问法**（Studio `AtlasEnterprise/EnterpriseCare`）+ **76 条电信业务自然问法**（8006），实测 **92/100 = 92.0%**。ONTO 合成用例、Studio TelecomAtlas 工具探针、Cypher 安全/澄清/空结果探针均已退役归档；旧栈已恢复运行，旧口径见 [真实使用评测集](reports/real-usage-suite.md) 与 [真实使用批跑报告](reports/eval-batch-usage.md)。

## 最新结果：Parallel Lab · DeepSeek + agent-eval 12 条批跑（2027-01-02 17:09）

- **注册与执行**：agent-eval 环境 **#33**（`ATLAS_b88f776a0a885e3c`，共享、启用、UP），目标 `AtlasParallel/EnterpriseRecall`，revision `7073cbf6…`，role=finance，engine=quickjs；12 条用例 **596–607**（`PARALLEL-DS-01`…`12`），真实任务 **#90** 完成，执行 **612–623**，26.12 秒，0 环境错误、0 重试。
- **平台口径**：**11 PASS / 1 FAIL / 0 ERROR = 91.67%**；平均分 92.42；P95 延迟 2,247.42 ms；裁判为真实 `deepseek-flash`，13,711 judge tokens。与平台计划/答案的严格核对一致：**11/12** 同时匹配期望计划与参考回执。
- **模型与检索**：Qwen3-4B 未使用，规划器为 `deepseek-flash`（12 次调用全部 HTTP 200、`finish_reason=stop`，6,645 tokens）；缺失的 BGE 权重由本地 **BGE-small-en-v1.5 ONNX fp32** 补齐，12/12 条 shortlist 与 band 和厂商审计完全一致。总模型 tokens 20,356。
- **失败与对照**：唯一失败为 `PARALLEL-DS-01`，shortlist 无 `bill`，DeepSeek 返回 `CLARIFY`，平台 14 分。厂商 `short` 基线同为 11/12，但当时 Qwen 在缺 `bill` 时误选 `write` 给出错答；DeepSeek 改为澄清，未提高严格通过率。`full` 9/12、`adaptive` 10/12 本次未走，Studio 资产只启用了单次 shortlist 规划。
- **试跑记录**：任务 #88 因首次建用例缺少 `atlas_args="{}"`，执行 ERROR，不计入；补变量后任务 #89（1 条 `PARALLEL-DS-02`）PASS，再跑完整任务 #90。
- **边界**：这是新设计 **12 条完整金标**的一次本地平台批跑，不是 469/240/178 条，也不是生产准确率；DeepSeek 存在运行间波动（批跑前第 3 题单测曾选 `taxpct`，批跑中选 `tax`），Qwen 对照未做。原有中文 3.2.1 默认链路未替换，设计评审仍建议继续实验。
- **平台状态**：现有 113 条用例（旧 101 + 新 12）、4 个环境（旧 3 + 新 1）、8 个任务（旧 5 + 新 3）；旧用例、旧任务和旧环境未改。新旧服务（平台 8000/5173、旧 Studio 3000、查询 8004–8007、新 Studio 3010、宿主 3440、规划 18544、向量 18548）均在线。
- **Git**：已完成本机整理并初始化根目录 Git 仓库（`main`，905 个文件，约 78 MB）；`atlas-agent-studio` 的查询服务改动也已提交到本地分支 `atlas-lab-3.2.1`（`fb259ac`）。**远端推送尚未发生**：目标仓库与 GitHub 认证仍需提供，当前没有可写远端/凭据。详见 [Git 交付清单](reports/git-delivery-2027-01-02.md)、[DeepSeek + agent-eval 验证报告](reports/atlas-parallel-lab-agent-eval.md) 与 [运行说明](runtime/integration/atlas321/parallel-lab/README.md)。

## 上一结果：Atlas-Parallel-Lab 并入当前 3.2.1（2027-01-02 16:40）

- **并入范围**：`design-package-3.2.1/Atlas-Parallel-Lab/`（主 Agent 语义规划、五路检索、置信度、严格守卫、回放/测试/优化经验）、`Atlas-Model-Trial/`、`Hybrid-Billing/en/`；最新设计评审为 `Atlas-Parallel-Lab/Atlas-Review.md`。
- **共用当前代码**：英文数据层已并入当前 `Hybrid-Billing`；`AtlasParallel/EnterpriseRecall` 资产由当前 `Atlas-Studio-2.3` 直接加载，不再保留重复 `Studio-Lab` 副本；`ATLAS_RESOLVE_MS` 超时支持已合入当前 Studio reader。
- **验证结果**：`tests/lab.test.mjs` **11/11 PASS**；short/full/adaptive 回放 **11/12、9/12、10/12** 严格通过，与厂商原始结果一致；`diagnose/risk/memory/report` 退出码 0；资产导入成功，目标 `AtlasParallel/EnterpriseRecall`（role=finance，engine=quickjs）；合入后当前 Studio 2.3 单测 **30/30 PASS**。
- **边界（并入当时）**：Qwen3-4B/BGE 权重未提供，当时没有跑 `offline/live.mjs` / `studio/smoke.mjs` 的真实模型端到端，也未注册 agent-eval 环境；后续已用 DeepSeek 替代 Qwen、BGE-small ONNX 补齐并完成环境 #33 与任务 #90（见上）。现有中文 3.2.1 默认入口和 live DeepSeek 补丁未替换。设计评审建议继续实验、暂缓生产发布。
- **Git 状态**：本地合并已完成；目标远端与 GitHub 认证尚未提供，尚未推送。详见 [并入报告](reports/atlas-parallel-lab-integration.md)。

## 上一结果：Atlas 3.2.1 真实 DeepSeek live（2027-01-02 11:36）

- **真的调用了外部模型**：`deepseek-flash` @ `https://api.deepseek.com/v1`；905 次请求，1,023,607 tokens，全部 HTTP 200。Studio 只配置回环代理 URL，Key 只由代理进程读取。
- **批跑归属**：本轮 469 条是本包 `next/launch.mjs` + `next/eval/replay.mjs` + `next/eval/judge.mjs` 的本地 harness 结果，**不是 agent-eval 的 environment/task/worker/裁判结果**；没有 agent-eval task/execution ID。旧 100 条（92/100）才是 agent-eval 任务 #86/#87；3.2.1 如需平台口径需先注册 Studio 2.3 `/api/eval` 目标并重跑。
- **最终 live 成绩**：**452 PASS / 17 FAIL，469 条 = 96.38%**；direct **376/393 = 95.67%**，guard **76/76 = 100%**。8 条旧金标失败与离线相同；额外 9 条是模型工具遵从失败（3 条未调用工具 `NO_RECEIPT`，6 条 `query` 不是原问 `ORIGINAL_OR_GOALS`）。
- **与离线 461/469 = 98.29% 的差别**：只差这 9 条模型工具遵从失败；8 条旧金标争议不变。真实模型调用中还有 **128 次**展示顺序提示 LLM 节点调用（只给顺序建议，不改数值/权限）。
- **原样 live 路径并不稳定**：未加固时 S01 两次为 18/24、12/24；原样全量尝试在旧客户组 50 条时已记录 28 次 guard 失败（23 次未调用工具、5 次参数错误）并中止。加固措施：本地 `opencode-local` Windows 引擎、`tool_choice` 固定卡片工具、live-only “宿主已解析、不得再追问、query 只复制最后原问”提示；原始资产 ZIP/测试题/金标未改。
- **合并清单**：与既有电信 74/76 合并后的混合口径为 **526/545 = 96.51%**（3.2.1 live 加固 + 旧 8006 真实模型；不当作统一准确率）。
- **Windows/本机限制**：无 Docker，使用旧 main 的 `opencode-windows-x64@1.19.6`；包内 Docker 原本使用 Linux 1.3.10，本地路径没有容器级只读/网络隔离，不能等同生产安全边界。

## Atlas 3.2.1 离线 QuickJS 模拟（2027-01-02 09:02）

- **3.2.1 新包**：AtlasNext/EnterpriseCare 3.2.1，共 469 条交互（8 组：S01 24、旧客户题 240、续答 15、无编号迁移 64、部门/请求 12、压力 42、追加 32、冻结后 40），使用 QuickJS + DuckDB + LadybugDB 本地模拟，默认不调用外部大模型。
- **通过率**：**461/469 = 98.29%**；direct 业务 **385/393 = 97.96%**，guard **76/76 = 100%**。与包方发布快照逐题一致（0 条判定变化）。8 条失败全在旧客户题 240（7 条旧金标额外字段、1 条排序口径）。
- **上一轮 6 条口语变体**：已从 0/6 修复为 **6/6**（“请查询西区…”“帮我对比一下…”“账单是多少？”“贵了多少”、账期前置、`麻烦查一下…` 均返回正确金额/差额与凭据）。
- **首测与回归**：冻结后 40 条首测 **37/40 = 92.5%**；修复后当前复验 **40/40**（已转回归，不能当未见样本准确率）。
- **合并清单**：3.2.1 469 + 既有电信 76 = **545 条唯一交互**；旧企业 24 与 3.2.1 `session` 24 文本完全相同，已去重并以新结果替代；`optimizer-178` 是其中 178 条的子集，不额外计数。**混合口径 535/545 = 98.17%**（3.2.1 本地仿真 + 1 月 1 日电信真实模型），不能当统一产品准确率。
- **自优化/自演化工具**：Atlas-Optimizer-2.1 单测 **19/19**；归档经验入库 114 对 / 9 个修复事件 / 7 张方法卡，全部 `WEAK`；178 条 `optimizer-178` 加载 178/178；迁移实验退出码 0。
- **Windows 问题**：`@ladybugdb/core/lbugjs.node` 依赖包内缺失的 `libssl-3-x64.dll` / `libcrypto-3-x64.dll`；加入 OpenSSL 3 DLL 的 `PATH` 后通过（见运行脚本），正式发布前应补齐依赖。
- **旧栈状态**：本次开始时旧 agent-eval / Studio / 8006 全部停机，新包验证不依赖旧服务；旧电信 76 条沿用 2027-01-01 的 74/76，本次未重跑。

## 一、上一版结果速览（agent-eval，2027-01-01）

- **AgentStudio（公开 main `57db1ad`）已真实运行**：本机无 Docker，使用仓库自带的 Windows 本地沙箱（`ATLAS_SANDBOX_LOCAL`）+ `opencode-windows-x64@1.19.6` + DeepSeek `deepseek-flash`；通过 API 导入并保存 4 个真实资产工程，真实请求覆盖 Hook → OpenCode → MCP → QuickJS 工作流/脚本，含 BillingNavigator 子智能体委托。
- **评测平台（独立下载 `LiZheng0613/agent-eval` master `9deca16`）已真实运行**：便携 PostgreSQL 18.6、原生 Windows Redis 5.0.14.1、FastAPI/worker-qa/worker-dev/cron、Vue 前端全部在本机运行；项目和裁判模型已初始化，**裁判为真实 DeepSeek `deepseek-flash`**。
- **上一版活动真实用例**：`atlas-studio-qa` 项目保留 **100 条真实业务问法**：企业月度账单 24 条（18 标准 + 6 口语变体）+ 电信业务 76 条，覆盖 2 个真实被测环境 + 1 个冒烟环境；另有平台自带的 1 条冒烟用例。旧 402/105 条基线和 29 条功能探针均已归档。
- **上一版真实使用通过率**：**92/100 = 92.0%**（8 FAIL / 0 ERROR，平均 93.22）；只看标准业务问法为 **92/94 = 97.9%**。企业月度账单标准问法 **18/18**，常见口语变体 **0/6**，电信业务 **74/76**。失败均为真实模型/自然语言入口问题，不是平台或工具故障。该企业资产及 6 条口语变体已在 3.2.1 中复验为 6/6。
- **Cypher 与 SQL 仿真**：仓库自带只读 Cypher 仿真/真实 NL→Cypher 服务，未找到独立 SQL 仿真服务，因此**新写了 8007 只读 SQL 仿真服务**（真实 SQLite 执行、167 表、360 节点/94 边），不是硬编码 SQL 结果。
- **归档的全量批跑结果（ONTO 移除前 402 条基线，非当前口径）**：基线 **399 PASS / 2 FAIL / 1 ERROR（平均 99.41）**；唯一 ERROR 是 PostgreSQL 瞬时恢复窗口中的基础设施异常，服务恢复后单条复跑 PASS。最终有效 **400 / 402 通过**，剩余 2 条是真实模型行为失败（`STUDIO-BN-005`、`CYPHER-REAL-066`）；详见 [归档批跑报告](reports/eval-batch-full.md) 与 [归档复跑报告](reports/eval-retry-error.md)。该基线与 29 条旧功能探针均已归档，当前真实使用结果见 4.1。
- **此前的 3.1 设计包不是公开 main 的“新版”**：`Atlas-Hybrid-Billing-Windows-x64.zip` 是“企业问账 3.1 / Studio 2.3 / Hybrid-Billing 3.1”产品线，其 Studio 对应远端 `feature/studio-v2-runtime@8b7a126`，与 main 同源分叉；设计包的 `EnterpriseAtlas.zip` 被 main Studio 拒绝（HTTP 400），880 条设计用例也不能直接导入 agent-eval。详见 [reports/design-vs-code.md](reports/design-vs-code.md)。最新 3.2.1 的本地验证见上方。

## 二、服务拓扑与访问

> 2027-01-02 08:54 检查时，以下旧栈端口（3000 / 5173 / 8000 / 8004 / 8006 / 5432 / 6379）全部停机；本次 3.2.1 验证使用包内临时回环端口，未重启旧栈。需要恢复旧平台时再运行 `runtime/agent-eval/start-all.ps1` 与 `runtime/query/serve-all.ps1`。

| 服务 | 地址 | 当前实现 | 启动/管理 |
| --- | --- | --- | --- |
| Atlas Agent Studio | <http://127.0.0.1:3000> | main `57db1ad`，Windows 本地 OpenCode + QuickJS，DeepSeek | `runtime/studio/start.ps1`（见 [runtime/studio/README.md](runtime/studio/README.md)） |
| agent-eval 前端 | <http://127.0.0.1:5173> | Vue/Vite 开发服务，代理 `/api` 到 8000 | `runtime/agent-eval/start-all.ps1` |
| agent-eval API | <http://127.0.0.1:8000>（文档 `/api/v1/docs`） | FastAPI，项目 `atlas-studio-qa`（#7） | 同上；状态 `runtime/agent-eval/status.ps1` |
| 管理登录（仅本地） | `admin` / `admin123` | SYSTEM_ADMIN，本机实验用固定口令 | 不要暴露到非回环地址 |
| PostgreSQL | `127.0.0.1:5432` | PostgreSQL 18.6 便携二进制，数据 `runtime/db/pgdata` | 由 agent-eval 启动脚本管理 |
| Redis/Valkey 兼容 | `127.0.0.1:6379` | 原生 Windows Redis 5.0.14.1，配置 `runtime/db/redis/redis-atlas.conf` | 由 agent-eval 启动脚本管理 |
| Mock LLM / 被测 / 取数 | 8001 / 8002 / 8003 | 平台自带离线 Mock，仅用于平台自检，**不是真实用例的裁判/被测** | 由 agent-eval 启动脚本管理 |
| Cypher 仿真执行器 | `127.0.0.1:8004` | 仓库 `telecom-cypher-service`，加载仓库内 360 节点/94 边样例图 | `runtime/query/serve-all.ps1` |
| 本体用例适配器 | `127.0.0.1:8005` | 仓库 `ontology-eval-adapter`，120 实体/47 关系，7 个 fixture | 同上 |
| NL→Cypher Agent | `127.0.0.1:8006` | 仓库 `cypher-agent-service`，DeepSeek 生成只读 Cypher → 8004 → 摘要 | 同上 |
| SQL 仿真服务（新增） | `127.0.0.1:8007` | **本次新增**，`atlas-platform/services/sql-simulator`，真实 SQLite、167 表、只读 | 同上 |

Agent-eval 控制器：`runtime/agent-eval/start-all.ps1`、`status.ps1`、`stop-all.ps1`。  
查询服务控制器：`runtime/query/serve-all.ps1`（前台监督，任一退出自动重启）、`start-all.ps1`、`status.ps1`、`stop-all.ps1`。  
说明：在 DSH 会话里，查询服务由后台 job 托管；若在新的普通 PowerShell 终端中复现，可在独立终端前台运行 `serve-all.ps1`。Studio 在 DSH 旧 workspace-write 下会因 `spawn EPERM` 无法启动子进程；当前根会话已是完全权限，直接运行 `start.ps1` 即可。

### 已配置的模型（脱敏）

| 用途 | 配置 | 验证 |
| --- | --- | --- |
| AgentStudio 对话模型 | 别名 `deepseek-v41-flash-1214` → `chat=deepseek-flash`，`baseUrl=https://api.deepseek.com/v1`，`hasKey=true`，Embedding 留空（DeepSeek 无 Embedding 接口；现有资产不启用 knowledge） | 10 条真实请求全部 HTTP 200；见 [reports/studio-runtime.md](reports/studio-runtime.md) |
| agent-eval 裁判模型 | `DEEPSEEK-FLASH-JUDGE`（#10，项目 7 STAGE 私有），`role=JUDGE`，`model_name=deepseek-flash`，`base_url=https://api.deepseek.com/v1` | 模型测试接口实测 `ok=true`；当前 100 条真实使用用例与归档批跑均绑定该真实模型 |
| NL→Cypher 生成/摘要 | 8006 内读取同一密钥，`model=deepseek-flash` | 98 条真实 Cypher 批跑用例与 smoke 测试 |

密钥仅存于本地：`runtime/secrets/deepseek.key`（已限制在本工作区）、Studio 的 `.data/store.json`（上游设计明文存储，勿提交/外传）、agent-eval 的加密数据库/本机 `.env`。**本 README、报告、日志均不包含 API Key 明文。**

## 三、导入的资产与真实用例

### 3.1 Studio 真实资产

通过 `POST /api/import` 导入并经 `/api/state` 确认保存在 main Studio 的 `.data` 中（`runtime/studio/imports/` 留档）：

| 工程 | Agent | 来源 |
| --- | --- | --- |
| `TelecomAtlas` | BillingNavigator / OntologyDesk / AmountReview | `atlas-platform/agent-assets/studio/TelecomAtlas.zip` |
| `AtlasEnterprise` | EnterpriseCare | `AtlasEnterprise.zip` |
| `Atlas43Lab` | EnterpriseCare43 | `Atlas43Lab.zip` |
| `AtlasEnterprise-Candidate` | EnterpriseCare（候选） | `AtlasEnterprise-Candidate.zip` |

另注册了 `TelecomOntology` 知识库（demo hash-512，167 条，未被引用）。设计包的 `design-package/Hybrid-Billing/assets/EnterpriseAtlas.zip` 对 main 导入返回 HTTP 400（schema 不兼容），未保存；对设计 Studio 2.3 的隔离导入实测为 200（见对比报告）。

### 3.2 agent-eval 当前活动真实使用用例（100 条）

清单由 `runtime/integration/build-manifest.mjs` 默认生成到 `runtime/integration/suite-manifest.jsonl`，每条带 `source` 与金标（`expected_answer` + `expected_rules`），再由 `setup-eval.mjs` 导入。当前活动范围：

| 环境 | 用例 | 来源 | 被测目标 |
| --- | ---: | --- | --- |
| `STUDIO-ENTERPRISE-BILLING` | 24 | `runtime/integration/enterprise-usage-cases.mjs`：18 条标准月度账单问法 + 6 条常见口语变体 | Studio `AtlasEnterprise/EnterpriseCare` |
| `TELECOM-CYPHER-AGENT` | 76 | `cypher-biz-cases.mjs` 25 条 + `cypher-real-cases.mjs` 51 条普通问法 | 8006 真实 NL→Cypher → 8004 |

说明：
- **企业月度账单集**：当前 main 的演示账本仅覆盖 集团/东区/西区 × 2026-09/10/11（账户 A/B）；18 条标准问法覆盖全部单期与两期业务组合（含缺户 PARTIAL），6 条口语变体覆盖“请查询/帮我对比一下/账单是多少/贵了多少/账期前置/麻烦查一下”等真实但当前入口解析不支持的问法。金标来自账本事实与独立核算，**不会按 Agent 自己的输出反向造金标**。
- **已退役的功能/合成用例**：① ONTO 合成 fixture 6 环境 / 297 用例 / 12 任务（[清理记录](reports/onto-case-removal.md)）；② Studio `TelecomAtlas` 关系/金额/跨租户工具探针 7 用例、2 环境、4 任务（#4/#5/#13/#14）；③ Cypher 澄清/安全拒绝/空结果探针 22 用例。用例均先备份再软删进回收站；工具探针环境和相关任务已物理删除。详见 [真实使用评测集](reports/real-usage-suite.md)。
- 当前平台另有 1 条平台冒烟用例（`SMOKE-MOCK-001`），不计入真实使用通过率。剩余历史任务 #6/#9/#15 保留（#15 含退役前 98 条 Cypher 的运行记录），当前指标以新任务 #86/#87 为准。
- 581 条本体套件、8005 适配器与服务代码仍保留；旧 402/105 条基线和退役探针已归档。`build-manifest.mjs --include-ontology` + `INCLUDE_ONTOLOGY=1` 现在只会在当前 100 条上追加 297 条 ONTO 供参考（共 397 条），且旧 ONTO 代码仍在回收站占用；它**不能**完整重建旧 402 集（旧 Studio 7 + Cypher 22 已退役）。旧 402/105 原始清单与备份在 `runtime/integration/archive/`。
- 当前 main 的演示账本**不支持按员工个人或相对“上月”**的账单；设计包 `Hybrid-Billing` 的 880 条这类真实问法属于另一套 Optimizer 协议与本体（250 关系、33k facts），**未混入当前 100 条，也未宣称已完成其真实模型批跑**；设计 880 条经 Optimizer 2.1 自身加载 880/880、836 条 replay 金标复算 836/836 通过。详见对比报告。

## 四、批跑结果

### 4.1 当前真实使用通过率（100 条，任务 #86 / #87）

真实 DeepSeek 模型 + DeepSeek 裁判实测，2027-01-01 15:26–15:28：

| 套件 / 分组 | 用例 | PASS | FAIL | ERROR | 平均分 | 通过率 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 企业月度账单 · 标准业务问法 | 18 | 18 | 0 | 0 | 99.72 | 100.0% |
| 企业月度账单 · 常见口语变体 | 6 | 0 | 6 | 0 | 8.83 | 0.0% |
| 电信业务问法 | 76 | 74 | 2 | 0 | 98.34 | 97.4% |
| **真实使用总体** | **100** | **92** | **8** | **0** | **93.22** | **92.0%** |

- **标准业务问法（不含 6 条口语变体）**：92/94 = **97.9%**。
- 企业月度账单标准 18 条覆盖 9 个组织/期间单期账单 + 9 个两期对比组合，含缺户/未出账时返回 PARTIAL 而不是补零；全部完成且给出正确金额、凭据、差额与待归类说明。
- 6 条常见口语变体全部在组织、账期、意图都明确时被 `resolveScope` **错误地**返回 `CLARIFY`，工作流分支因此跳过了真正的账单查询（`getEnterpriseStatement` / `compareEnterpriseBill`）：`请查询…`、`帮我对比一下…`、`账单是多少？`、`贵了多少`、账期前置语序、`麻烦查一下…`。这是误拒绝，不是合理的澄清。trace 中随后出现的 `readEvidence SUCCESS` 只是把带 `status` 的 `CLARIFY` 结果原样返回，没有读取账单；`SUCCESS` 表示节点执行未抛错，不代表取到了数据。**这是当前真实使用的主要短板，不是功能通不通。**
- 电信 2 条失败：`CYPHER-BIZ-015`（模型答“查询为空”，缺 `BIL_001/CUS_001`）与 `CYPHER-REAL-006`（金额/资费计划正确但漏 `PRI_001`）；均为真实模型输出问题。上一轮失败的 `CYPHER-REAL-066` 本轮通过，存在随机波动。
- 完整逐题结果与证据见 [真实使用批跑报告](reports/eval-batch-usage.md)、[真实使用评测集说明](reports/real-usage-suite.md)，原始状态 `runtime/integration/eval-batch-usage-state.json`。

> **归档说明：** 下面 4.2 / 4.3 是 ONTO 合成用例、Studio 工具探针、Cypher 边界探针退役前的历史运行记录，仅作证据保留；对应的 ONTO 环境/任务、Studio 工具探针环境/任务已从平台移除，旧用例在回收站。**不要再用下面的 16/402 作为当前通过率**；当前活动集为 100 条真实问法（任务 #86/#87）。

### 4.2 归档：试点（16 条）

`runtime/integration/run-batch.mjs --label pilot ...` 跑 16 条，覆盖 Studio BN/AR、Cypher、本体 amounts/clean/hop-lab/sparse/broken：

- 结果：**14 PASS / 2 FAIL / 0 ERROR，平均 90.25**；任务 #4–#12。
- 两条失败：`STUDIO-BN-004`（账单 INV_001 的根因）与 `STUDIO-BN-005`（跨租户查询）——真实模型未调用工具，直接回复 `【REVIEW】未取得标准工具结果，需要人工复核。`。不是 HTTP/worker/裁判故障。
- 详见 [reports/pilot-batch.md](reports/pilot-batch.md)。

### 4.3 归档：全量基线（ONTO 移除前 402 条）

原始全量批跑（当时任务 #13–#20、#52，全部 `COMPLETED`；其中 #16–#20、#52 与复跑 #85 已随后删除）：**399 PASS / 2 FAIL / 1 ERROR，平均 99.41，裁判 tokens 522,616**。逐环境结果：

| 任务 | 环境 | 用例 | PASS | FAIL | ERROR | 平均分 | 裁判 tokens | 耗时(s) |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| #13 | STUDIO-TELECOM-BN | 5 | 4 | 1 | 0 | 77.20 | 18,242 | 24 |
| #14 | STUDIO-TELECOM-AR | 2 | 2 | 0 | 0 | 99.00 | 7,505 | 14 |
| #15 | TELECOM-CYPHER-AGENT | 98 | 97 | 1 | 0 | 99.30 | 137,659 | 132 |
| #16 | ONTO-AMOUNTS-VERIFY | 16 | 16 | 0 | 0 | 99.81 | 19,035 | 13 |
| #17 | ONTO-BROKEN-QUERY | 1 | 1 | 0 | 0 | 100.00 | 1,043 | 2 |
| #18 | ONTO-CLEAN-QUERY | 120 | 120 | 0 | 0 | 99.77 | 147,921 | 122 |
| #19 | ONTO-FANOUT-QUERY | 2 | 2 | 0 | 0 | 100.00 | 2,700 | 2 |
| #20 | ONTO-HOP-LAB-QUERY | 154 | 153 | 0 | 1 | 99.90 | 183,947 | 143 |
| #52 | ONTO-SPARSE-QUERY | 4 | 4 | 0 | 0 | 98.75 | 4,564 | 3 |

**归档未通过明细与处置**：

| 用例 | 环境 | 基线状态 | 得分 | 根因 | 处置 |
| --- | --- | --- | ---: | --- | --- |
| `STUDIO-BN-005` | Studio BillingNavigator | FAIL | 14 | 真实模型未调用工具，直接回 `【REVIEW】`，未输出 `DENY`；与仓库历史已知模型差异一致 | 保留为真实模型行为失败 |
| `CYPHER-REAL-066` | 8006 NL→Cypher | FAIL | 58 | 模型生成的 Cypher 只查了 `InvoiceLine`，未查 `ChargeItem`，回答缺 `CHA_002`；8004 返回的原始行正确 | 保留为真实模型质量失败；建议强化“收费明细需查 ChargeItem”提示 |
| `reverse-onehop-ALLOCATED_BY` | 8005 本体适配器 | ERROR | - | PostgreSQL 18.6 在 14:46:09 因客户端 backend 异常触发自动恢复（`database system is in recovery mode`），该条恰在恢复窗口内；不是 8005 业务返回错误 | 服务恢复后于 14:49 用新任务 **#85** 单条定向复跑：**PASS，100 分，执行 ID 509**，见 [reports/eval-retry-error.md](reports/eval-retry-error.md) |

**最终有效口径（基线 + 定向复跑，不覆盖原始记录）**：

- **400 / 402 已通过**：Studio 6/7、Cypher 97/98（业务场景 25/25、真实使用场景 72/73）、本体 297/297（含复跑 1 条）；剩余 **2 条为真实模型行为失败**，本轮没有未恢复的基础设施错误。
- 平均分仍为 **99.41**（402 条已判分，复跑增加 1,213 裁判 tokens）。这是归档结果；当前活动集已重建为 100 条真实使用问法（任务 #86/#87），worker/API 当前健康、无运行中任务。
- 说明：全量运行期间发生过一次 PostgreSQL 瞬时恢复事件；评测平台 worker 记录 `ERROR` 后继续完成其余用例，PG 自动恢复、数据无损。随后 14:47:44–14:47:56 评测平台为验证重启脚本有过一次短暂重启窗口（当时批跑已全部完成）；此后已增加“存在 RUNNING 任务时拒绝停止”的保护。详见 [reports/eval-infra.md](reports/eval-infra.md) 与 [reports/eval-batch-full.md](reports/eval-batch-full.md)。

## 五、Cypher / SQL 仿真服务

- **Cypher 仿真**：`telecom-cypher-service`（8004）默认数据路径原为 `D:/Atlas/...`，本次改为读取仓库内 `atlas-platform/agent-assets/ontology`；实测 `/health` = 360 节点 / 94 边，`/execute` 支持参数、多跳、写操作拒绝与日志。`cypher-agent-service`（8006）已去除旧机器硬编码路径，改为读取本机密钥文件并真实调用 DeepSeek，再由 8004 执行只读 Cypher。98 条 NL→Cypher 用例通过 agent-eval 批跑验证。
- **SQL 仿真（新增）**：仓库 `atlas-platform/services` 原来没有独立 SQL 仿真服务。本次在 `atlas-platform/services/sql-simulator/` 新增 8007：
  - 用 Node 24 内置 `node:sqlite` 的 `DatabaseSync` 在内存中**真实执行 SQL**；
  - 由 120 实体 + 47 关系样例生成 167 张表（120 实体表 + 47 关系表），360 节点 / 94 边；
  - 提供 `/health`、`/meta`、`/execute`、`/logs`，支持参数化 `?`/`:name`、JOIN、聚合、行数限制；写操作/多语句/非法语法拒绝；
  - smoke 断言通过（详见 [reports/query-services.md](reports/query-services.md) 及 `runtime/query/results/`）。
- 收尾冒烟：`smoke-sql.mjs` **20/20 PASS**、`smoke-cypher.mjs` **23/23 PASS**（8004 14 项 + 8005 9 项）、`smoke-agent.mjs` **10/10 PASS**（8006 真实 DeepSeek 的 7 类询问 + 8004 日志关联 + 健康/密钥边界）。8004 的 1/2/4 跳、参数、中文条件、聚合、写拒绝、缺参/语法错误和 8007 的 1/3/4 跳 JOIN、CTE、写拒绝、数据保真均实测通过。详见 [reports/query-services.md](reports/query-services.md)。
- 设计包里的 Hybrid-Billing 是更重的图+列存双引擎（LadybugDB + DuckDB、250 关系、33k facts），与本次 main 的 8004/8007 仿真不是同一数据宇宙；设计包 Windows 原生库还缺 OpenSSL 3 运行库（见对比报告）。

## 六、复现步骤

以下命令在 `D:\GitSpace\Atlas` 下执行；本机系统 PATH 无 `node`，先设：

```powershell
$node = 'C:\Users\WIN\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe'
```

1. 启动基础设施：
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File runtime\agent-eval\start-all.ps1
   ```
   所有后台服务（PostgreSQL、API、worker、cron、mock 等）现在默认以隐藏控制台启动，不会自行弹出窗口。在 DSH 会话中如 QA worker 被作业回收，另用 `run_in_background` 常驻运行 `runtime\agent-eval\serve-worker-qa.ps1`；详见 [后台服务窗口治理记录](reports/pg-window-fix.md)。
2. 启动查询仿真服务（在新终端前台运行监督循环；本会话中用后台 job 托管）：
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File runtime\query\serve-all.ps1
   ```
3. 启动 Studio（约 3–5 秒）：
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File runtime\studio\start.ps1 -Restart
   ```
4. 生成用例清单并导入（幂等；需要 Project #7 / Judge #10 已存在）：
   ```powershell
   & $node runtime\integration\build-manifest.mjs
   & $node runtime\integration\setup-eval.mjs
   ```
   默认生成当前 **100 条真实使用问法**（企业月度账单 24 + 电信业务 76）并刷新 `eval-setup-state.json`。不要直接重跑旧的 402/105 条命令覆盖归档状态；ONTO 恢复步骤见 [ONTO 用例清理记录](reports/onto-case-removal.md)。
5. 抽样或批跑当前活动用例：
   ```powershell
   # 例：重跑某环境 / 指定用例
   & $node runtime\integration\run-batch.mjs --env TELECOM-CYPHER-AGENT --label retry-cypher --state runtime\integration\eval-cypher-state.json --report reports\cypher-rerun.md
   # 当前活动 100 条真实使用问法（企业月度账单 24 + 电信业务 76）
   & $node runtime\integration\run-batch.mjs --label real-usage --state runtime\integration\eval-batch-usage-state.json --report reports\eval-batch-usage.md
   & $node runtime\integration\render-usage-report.mjs
   ```
   - 批跑脚本会创建真实 agent-eval 任务、轮询任务、按环境回收执行明细与指标，并生成 Markdown 报告；失败用例不会静默改判，会列出规则失败、裁判理由与执行 ID。
   - 自动生成/导入脚本、原始清单与状态文件在 `runtime/integration/`。
6. 状态检查：
   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File runtime\agent-eval\status.ps1
   powershell -NoProfile -ExecutionPolicy Bypass -File runtime\query\status.ps1
   ```

## 七、已知限制与安全边界

1. **设计包 ≠ main**：main 上没有设计包的 `/api/targets`、`/api/eval`、受信运行令牌、Hybrid 只读协议与 880 条设计用例；本实验室真实运行的是 main 栈。若以设计包为准，需按对比报告 §8 合并 `feature/studio-v2-runtime`、补 Windows 本地 OpenCode 到 2.3、补 Hybrid-Billing/OpenSSL 3 运行库与只读宿主服务，再做 880 的真实模型批跑。
2. **设计资产/用例**：`EnterpriseAtlas.zip` 进不了 main；`all.jsonl` 不能直接导入 agent-eval（应走 Optimizer 2.1 + Studio 2.3 `/api/eval` 或转换器）。详见 [reports/design-vs-code.md](reports/design-vs-code.md)。
3. **模型随机行为**：真实 DeepSeek 对 `STUDIO-BN-004` 在 pilot 与全量中表现不同（pilot REVIEW、全量 PASS）；`STUDIO-BN-005` 在两种运行中均为 REVIEW（与仓库历史记录一致）。这是真实模型行为差异，不是平台故障，报告保留真实结果。
4. **并发边界**：`AtlasEnterprise/EnterpriseCare` 的沙箱 `max=2`，批跑并发 2；Cypher 并发 4；8005 仅在恢复 ONTO 归档集时才会用到（并发 8）。
5. **Windows 沙箱**：旧 workspace-write 会拒绝 Node `child_process.spawn(pipe)`，导致 OpenCode 子进程 `spawn EPERM`；本轮在完全权限会话重启后消失，未改任何 Studio IPC 代码。其他机器复现时请确保启动终端有足够权限。
6. **数据库/缓存版本**：由于本机无 Docker，使用便携 PostgreSQL 18.6 + 原生 Windows Redis 5.0.14.1（Redis 8 MSYS2 构建在 Windows 沙箱下创建信号管道失败）。评测功能已真实通过；生产建议换 Valkey 9/PG 18 托管实例。不要用这套固定口令/HTTP 回环配置暴露公网。
7. **嵌入向量**：DeepSeek 不提供 Embedding；Studio 4 个工程都不启用 knowledge，故不影响本轮；如启用知识节点需另配 Embedding 模型。
8. **密钥与个人数据**：`runtime/secrets/deepseek.key`、Studio `.data/store.json`、agent-eval 的 `.env`/数据库及登录令牌都是本机敏感数据，勿提交、外传或放入报告；`.data/store.json` 按上游设计明文存模型 Key。测试数据均为仓库内仿真资产/本体，不含真实客户数据。
9. **pnpm 项目联接**：pnpm v11 会在 `.pnpm-store/v11/projects/<hash>` 建立指向 `atlas-agent-studio` 的目录联接（junction），并非额外副本；安全扫描/清理时不要沿该路径操作，否则会作用到真实 `.data`。本仓库的 `runtime/integration/scan-secrets.py` 已排除该联结；实测除两个预期本地密钥存储外无 API Key 明文副本。
10. **前端验收范围**：agent-eval 前端 5173 已通过 HTTP、Vite 模块与 `/api`、`/health` 代理检查（页面 200、登录 API 正常），但本会话未做桌面浏览器可视化登录/点击验收；Studio 与评测 API 均有真实 HTTP 调用证据。需要目视检查时直接打开两个地址并用 `admin` / `admin123` 登录 agent-eval。
11. **后台服务窗口**：旧启动方式使用 `DETACHED_PROCESS`，PostgreSQL 每个连接子进程以及 Python venv 重定向器派生的真实服务子进程都会各自新建控制台窗口。已隐藏全部现有服务窗口（22 个 PG + 6 个 Python），并把 `run_detached.py` 的默认值统一为 `CREATE_NO_WINDOW`（无 `DETACHED_PROCESS`），所有未来启动都在后台隐藏运行；当前 Atlas 服务可见窗口数为 0。查询服务与 Studio 启动器原本就使用隐藏窗口。若再次看到服务窗口，按 [后台服务窗口治理记录](reports/pg-window-fix.md) 处理；不要操作 `.pnpm-store` 联结或强杀连接。所有后续运行/重启只允许后台或隐藏窗口，不启动浏览器或桌面程序。
12. **活动集已换成真实使用问法（100 条）**：ONTO 合成用例（297）、Studio 工具探针（7）、Cypher 澄清/安全/空结果探针（22）已退役归档；当前为企业月度账单 24 + 电信业务 76。不要再用旧 402/105 条或旧 400/402 归档基线描述当前通过率。当前真实使用通过率为 **92/100 = 92.0%**（标准问法 97.9%）。详见 [真实使用评测集](reports/real-usage-suite.md)。
13. **当前 main 的能力边界（影响真实使用口径）**：企业演示账本只支持集团/东区/西区 × 2026-09~11，**不支持按员工个人或“上月/本月”相对账期**；6 条常见口语变体在信息齐全时被入口错误反问，0/6 通过（“请查询”“麻烦查一下”“帮我对比一下”“账单是多少”“贵了多少”、账期前置语序），这是当前真实使用的主要短板。平台 `/api/run` 支持 `params`，但当前 `AtlasEnterprise` 资产 `bindings=[]`，传入 `custId`/`department` 会返回 HTTP 400；账本也没有用户、部门层级或当前部门，因此“按当前部门或子部门默认查询”尚未接入。详见 [真实使用评测集说明](reports/real-usage-suite.md#L94-L120)。完整个人月度账单问法在设计的 Hybrid-Billing 880 条中，需先补齐设计栈真实模型环境，未纳入本次 100 条。

## 八、报告与证据索引

| 交付物 | 内容 |
| --- | --- |
| [reports/atlas-parallel-lab-agent-eval.md](reports/atlas-parallel-lab-agent-eval.md) | **最新**：Qwen→DeepSeek Flash 规划、BGE-small ONNX 补齐、agent-eval 环境 #33 注册、任务 #90 的 12 条真实批跑（11 PASS/1 FAIL=91.67%）、严格核对、失败根因、模型/token 与限制 |
| [reports/git-delivery-2027-01-02.md](reports/git-delivery-2027-01-02.md) | **Git 交付清单**：905 个纳入文件的范围/大小、Agent 资产、自优化工具、测试数据、脱敏与排除项、旧服务分支 `fb259ac` 补丁、推送阻塞与命令 |
| `runtime/integration/atlas321/parallel-lab/` | 新版验证证据与运行说明：`atlas.binding.json`、`cases.json`、`platform-results-batch.json`、`platform-analysis-batch.json`、`logs/`、`README.md` |
| `runtime/integration/atlas321/parallel-deepseek-planner.mjs`、`parallel-lab-read-service.mjs`、`parallel-lab-studio.mjs`、`parallel-embed/` | DeepSeek 规划适配器、受信检索/核账宿主、Studio 2.3 启动器、BGE-small-en-v1.5 ONNX 向量服务 |
| `runtime/integration/atlas321/parallel-lab-register.mjs`、`parallel-lab-platform-cases.mjs`、`parallel-lab-platform-run.mjs` | 官方 register.mjs 包装、12 条用例创建、真实 agent-eval 任务创建与轮询 |
| [reports/atlas-parallel-lab-integration.md](reports/atlas-parallel-lab-integration.md) | **并入步骤**：`Atlas-Parallel-Lab` 并入 3.2.1 的映射、共用当前 Studio、离线回归 11/11、回放 11/12·9/12·10/12；文首已注明后续平台验证 |
| `design-package-3.2.1/Atlas-Parallel-Lab/` | 并入后的并行实验工程（`runtime/offline/tests/optimizer/studio/results`）；含 `Atlas-Review.md`、`Case-Review.md` 与 `README.md` |
| `design-package-3.2.1/Atlas-Model-Trial/`、`.../Hybrid-Billing/en/` | 回放金标/模型试验资料；10 个英文身份、范围、指标、执行与呈现模块 |
| `runtime/integration/atlas321/check-parallel-asset.mjs`、`parallel-lab-verify.log`、`parallel-lab-studio-check.log` | 当前 Studio 导入 `AtlasParallel/EnterpriseRecall` 验证脚本与离线/资产验证日志 |
| `runtime/integration/atlas321/reader-before-parallel-lab.js` | 合入 `ATLAS_RESOLVE_MS` 前的 Studio reader 备份 |
| [reports/atlas-3.2.1-live-deepseek.md](reports/atlas-3.2.1-live-deepseek.md) | **更早结果 live**：真实 DeepSeek 接入、原样 live 失败与加固、469 条全量 live 成绩、模型/token 证据与限制 |
| `runtime/integration/atlas321/live-strict-results/`、`live-summary.json` | 469 条 live 逐题结果、分组/失败/模型调用汇总 |
| `runtime/integration/atlas321/deepseek-proxy.mjs`、`run-live-all.mjs`、`deepseek-proxy-log.jsonl` | 回环 Key 代理、两组并行 live 回放脚本、905 次真实模型调用日志（不含 Key） |
| `runtime/integration/atlas321/live-patch-vendor-backup/` | 本地 OpenCode / tool_choice / prompt 补丁前的原始文件备份 |
| [reports/atlas-3.2.1-simulation.md](reports/atlas-3.2.1-simulation.md) | **离线 QuickJS 基线**：Atlas 3.2.1 设计包验证、Windows OpenSSL 修复、545 条合并清单、离线成功率与自优化工具实测 |
| `runtime/integration/atlas321/merged-catalog.jsonl`、`merged-results.jsonl`、`merged-summary.json` | 最新合并清单（469 AtlasNext + 76 电信）、逐题结果、分组/失败/重叠摘要 |
| `runtime/integration/atlas321/verify-3.2.1.log`、`run-atlas321-verify.ps1` | 3.2.1 全量本地复跑日志与 Windows 运行脚本 |
| [reports/real-usage-suite.md](reports/real-usage-suite.md) | **上一版（agent-eval）真实使用评测集**：100 条问法口径、金标、退役用例、失败根因与局限 |
| [reports/eval-batch-usage.md](reports/eval-batch-usage.md) | **上一版真实使用批跑报告**（任务 #86/#87）：92/100，通过率 92.0%，逐题结果与失败分析 |
| [reports/eval-batch-full.md](reports/eval-batch-full.md) | **归档**：ONTO 移除前的 402 条全量基线报告（逐环境汇总、失败明细、真实模型裁判证据） |
| [reports/eval-retry-error.md](reports/eval-retry-error.md) | **归档**：对唯一基础设施 ERROR 用例的定向复跑（任务 #85，PASS/100） |
| [reports/pilot-batch.md](reports/pilot-batch.md) | **归档**：16 条试点批跑报告 |
| [reports/onto-case-removal.md](reports/onto-case-removal.md) | 按用户要求移除 ONTO-* 用例族：范围、备份、已执行删除、剩余对象与恢复步骤 |
| [reports/design-vs-code.md](reports/design-vs-code.md) | 设计包 vs 最新代码的版本/架构/资产/用例对比（含兼容性实测与缺口清单） |
| [reports/studio-runtime.md](reports/studio-runtime.md) | Studio 真实 DeepSeek/OpenCode/QuickJS 运行证据与 trace |
| [reports/eval-infra.md](reports/eval-infra.md) | agent-eval 无 Docker 本地栈、PG/Redis/worker/前端搭建与验收 |
| [reports/query-services.md](reports/query-services.md) | Cypher/本体/真实 NL→Cypher/SQL 仿真实测 |
| [reports/pg-window-fix.md](reports/pg-window-fix.md) | PostgreSQL 与 Python 后台服务窗口的根因、隐藏、启动器统一修复与验证记录 |
| `runtime/integration/suite-manifest.jsonl`、`eval-setup-state.json`、`enterprise-usage-cases.mjs` | 当前 100 条真实使用问法、金标与实际环境/用例映射 |
| `runtime/integration/eval-batch-usage-state.json` | 当前 100 条真实使用批跑原始状态（含执行 ID、回答、规则、裁判理由） |
| `runtime/integration/eval-batch-state.json`、`eval-retry-state.json`、`archive/` | **归档**：402 条旧基线、ONTO 与旧功能探针退役前备份、历史清单 |
| `runtime/integration/final-verification.json`、`final-verification.log` | 收尾只读验收（真实使用集重建后刷新）：**36/36 检查通过**（2 个真实使用环境、100 条真实用例绑定 DeepSeek、剩余 5 个任务全部 COMPLETED、无旧工具/ONTO 活动用例、归档基线完整、服务健康） |
| `runtime/studio/`、`runtime/query/`、`runtime/agent-eval/` | 启动/停止/复跑脚本、日志与运行状态 |
| `runtime/compare/` | 设计对比的证据脚本与结果 |

> 设计对比的边界：2027-01-02 起，“最新设计”指用户提供的 `Atlas-3.2.1-Windows-x64.zip`；`Atlas-Hybrid-Billing-Windows-x64.zip`（3.1 产品线）是此前对比对象。公开 main `57db1ad` 与独立 agent-eval master `9deca16` 是上一版 agent-eval 栈；3.2.1 使用包内的 Studio 2.3 本地网关，不能把两套数字直接混为同口径。3.2.1 的 **98.29% 是离线 QuickJS 结果**；**96.38% 是本地 Windows OpenCode + 真实 DeepSeek 且启用 live-only 加固后的结果**；原样 live 路径未加固时在 S01 两次仅 18/24、12/24，原样全量尝试中止。所有数字均可通过报告里的命令/日志复核。

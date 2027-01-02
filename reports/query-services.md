# 查询与仿真服务实测报告（Cypher / 本体 / NL→Cypher / SQL）

> **后续变更（2027-01-01 15:24，后续以真实使用集为准）：** ONTO 合成用例（6 环境 / 297 用例 / 12 任务）已移除；随后活动集按用户“真实用户问法”要求重建为 **100 条真实使用问法**（企业月度账单 24 + 电信业务 76），其中 Cypher 76 条正常业务问法仍由 8006/8004 处理；22 条澄清/安全拒绝/空结果探针已退役。8004/8005/8006/8007 服务与仓库本体测试集仍保留、在线；8005 仅不再被活动用例引用。当前口径见 [真实使用评测集](real-usage-suite.md)。

- 生成时间：2027-01-01 14:48 +08:00（UTC 06:48）
- 负责人：query-services（Agent Teams，task-4）
- 工作目录：`D:\GitSpace\Atlas`
- 结论：**8004 / 8005 / 8006 / 8007 四个服务全部运行并实测通过**；新增只读 SQL 仿真服务（8007）已实现并 20/20 冒烟通过；8006 已接通真实 DeepSeek（`deepseek-flash`）完成生成 → 8004 执行 → 摘要全链路；仓库内 Studio 资产包经核查**不依赖** 8004/8006/8007，无需 8008 代理。

## 1. 结论摘要

1. **仓库内真实数据可用**：`atlas-agent-studio/atlas-platform/agent-assets/ontology` 即 telecom 本体样例（12 域、120 实体、47 关系、360 节点、94 边），8004 只需 `ONTOLOGY_ROOT` 指向它即可加载；旧默认路径 `D:/Atlas/telecom_billing_ontology_neo4j` 在本机不存在，已改为仓库相对路径（env 仍可覆盖）。
2. **8004 只读 Cypher 仿真**：1 跳 / 2 跳（反向+正向）/ 4 跳 / 参数化 / 中文条件 / 聚合均返回正确结果；写操作（`DETACH DELETE`、`SET`）返回 403 `QUERY_FORBIDDEN`，缺参 422，语法错误 422，故障注入 504，`/logs` 按 `session_id` 记录。未大改原有解析器，仅改数据默认路径与元数据。
3. **8005 本体用例适配器**：不再引用不存在的 `D:/Atlas/Atlas-4.3/...`，改为仓库内套件 + 本体 zip + 中文名 + 真实 `engine.mjs`；实测 clean/hop-lab/amounts/catalog/guard 6 类查询全部返回预期状态；本体 zip SHA-256 `bc34f5f8…`。未改 `test-suite/`。
4. **8006 真实 DeepSeek 链路**：`deepseek-flash` + `https://api.deepseek.com/v1`，密钥由服务内部从 `runtime/secrets/deepseek.key` 读取（`key_source=key_file`，未打印/未入库/未写报告）。7 类真实问题全部得到预期模式；生成/执行/摘要三段 trace 与 token usage 落盘，8004 侧按 8006 的 `run.id` 可回查执行记录。
5. **原有 services 下没有 SQL 仿真服务**：`agent-eval` 仅有 `CypherToolExecutor`（`SQL_DB` 只是 `ops.py` 枚举、无 SQL 执行器）；`gde-platform` 无 SQL 仿真；因此新建 `services/sql-simulator`（8007，Node 24 内置 `node:sqlite`，无 npm 依赖）：加载真实样例生成 120 实体表 + 47 关系表 = 167 张 SQLite 表，真执行只读 SQL，参数（命名/位置）、写拒绝（403）、日志/元数据/健康检查均与 8004 契约对齐。**20/20 冒烟通过**。
6. **Studio 资产包**：`agent-assets/studio/TelecomAtlas.zip`（3 Agent / 16 工具 / 6 工作流）与 `AtlasEnterprise.zip`（1 Agent / 11 工具 / 4 工作流）的工具均为内嵌 schema/图数据的 QuickJS 自包含脚本；全部 JS/TS 中无 `fetch/http/require/import` 外联，工作流无 `llm`/`knowledge` 节点。**不调用 8004/8005/8006/8007，也不需要 8008**；Studio 仅通过自己的模型 provider 调 DeepSeek。
7. **与 Hybrid-Billing 的关系**：`design-package/Hybrid-Billing` 是更大规模的图+列存设计（120 实体/250 关系、97 图实体 + 23 列存实体、DuckDB + LadybugDB、33,287 facts/56,555 edges、3420/3421 服务）；8007 是独立 SQLite 只读仿真，仅加载 360 节点/94 边样例、全部关系化为 SQL 表，**不是它的替代**，未改设计包、未复用其数据/依赖。
8. **进程**：DSH 前台命令会清理子进程树，故采用 `run_in_background` 长驻 supervisor（`runtime/query/serve-all.ps1`），PID 写入 `runtime/query/run/*.pid`，日志在 `runtime/query/logs/`；当前后台 job id 见 §2。
9. **批跑协同（完整 402 条已结束，`reports/eval-batch-full.md`）**：总体 **399 PASS / 2 FAIL / 1 ERROR，平均 99.41**。经 8006 的 Cypher 98 条 **97 PASS / 1 FAIL**（唯一失败 `CYPHER-REAL-066` 是模型只查 InvoiceLine 未取 ChargeItem 的口径遗漏，raw DB 行数据正确）；经 8005 的本体 297 条 **296 PASS + 1 ERROR（0 FAIL）**，唯一 ERROR 为 `reverse-onehop-ALLOCATED_BY` 的评测数据库报 `CannotConnectNowError: the database system is in recovery mode`（评测基础设施瞬时故障，非 8005 返回错误）；另 Studio 7 条 6 PASS / 1 FAIL（见 `reports/pilot-batch.md`）。批跑期间未重启 8004–8007、未做额外高并发直连；本报告的两个收尾 smoke（`smoke-cypher`、`smoke-agent`）均在批跑结束后执行。
10. **安全**：全量扫描 252 个相关文件，未发现 API Key 或 `sk-` 模式泄露（详见 §14）。

## 2. 服务清单、端口、PID、日志与启动

| 服务 | 端口 | PID（报告时） | 启动脚本 | 日志 | 测试脚本 |
| --- | ---: | ---: | --- | --- | --- |
| telecom-cypher-service | 8004 | 32004 | `runtime/query/start-cypher.ps1` | `runtime/query/logs/telecom-cypher.out.log` / `.err.log` | `smoke-cypher.mjs`、`smoke-agent.mjs` |
| ontology-eval-adapter | 8005 | 31488 | `runtime/query/start-ontology.ps1` | `runtime/query/logs/ontology-eval-adapter.out.log` / `.err.log` | `smoke-cypher.mjs` |
| cypher-agent-service | 8006 | 23864 | `runtime/query/start-agent.ps1` | `runtime/query/logs/cypher-agent.out.log` / `.err.log`；业务运行记录 `services/cypher-agent-service/logs/runs.jsonl` | `smoke-agent.mjs` |
| sql-simulator（新增） | 8007 | 15068 | `runtime/query/start-sql.ps1` | `runtime/query/logs/sql-simulator.out.log` / `.err.log` | `smoke-sql.mjs` |

- 监听地址均为 `127.0.0.1`，未占用 3000 / 8000 / 5432 / 6379 / 8008 等端口。
- 健康检查快照：`runtime/query/results/service-health-meta-snapshot.json`（8004/8005/8006/8007 的 `/health` + `/meta`）。
- 后台托管的 job id：`pwsh-5dcd532ed54c4354`（由 `run_in_background: true` 运行的 `serve-all.ps1`；每 5 秒检测并在服务退出时自动重启；本次 SQL 服务在改代码后由它自动重启过一次，PID 从 22944 → 15068，日志可见）。若该 job 被终止，子进程会随之退出；重新运行 `serve-all.ps1` 即可恢复。
- 端口实测（报告时）：8004 返回 `nodes=360 edges=94`；8005 返回 `entities=120 relations=47 fixtures=7`；8006 返回 `model=deepseek-flash base_url=https://api.deepseek.com/v1 key_source=key_file`；8007 返回 `dialect=sqlite tables=167 nodes=360 edges=94`。

### 启动/停止/状态命令

```powershell
# 长驻托管（DSH 内请用 run_in_background: true 运行；交互式终端可直接前台运行）
powershell -NoProfile -ExecutionPolicy Bypass -File runtime\query\serve-all.ps1
# 或单轮启动（适合交互式终端 / 任务计划等子进程可留存的环境）
powershell -NoProfile -ExecutionPolicy Bypass -File runtime\query\start-all.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File runtime\query\status.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File runtime\query\stop-all.ps1
```

> 本机 node 不在 PATH：脚本默认使用 `C:\Users\WIN\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe`（Node v24.22.3），可用 `DSH_NODE_EXE` 覆盖。`node:sqlite` 实测可用（`DatabaseSync / StatementSync / setAuthorizer`）。

**为什么需要 `serve-all.ps1`**：实测在 DSH 前台命令结束后，`Start-Process` 启动的 node 会立即被杀（下一次 `status.ps1` 全部 `running=False`）；WMI `Win32_Process.Create`、`schtasks /Create`、`Register-ScheduledTask` 在当前权限下均返回拒绝访问（0x80041003），explorer 也不可用。只有 `run_in_background` 长驻命令的进程树能跨工具调用存活。`start-all.ps1` 仍适用于交互式终端/计划任务等场景；`serve-all.ps1` 在其上增加了循环保活与自动重启。

## 3. 数据来源与规模

| 项 | 路径 / 值 |
| --- | --- |
| 本体定义 + 样例（8004/8006/8007 直接用） | `atlas-agent-studio/atlas-platform/agent-assets/ontology/`（`manifest.json`、`ontology/entities/**`、`ontology/relationships/**`、`test_data/nodes/*.jsonl`、`test_data/edges/*.jsonl`） |
| 原始 zip（8005 用） | `atlas-agent-studio/atlas-platform/agent-assets/source-zips/telecom_billing_ontology_neo4j.zip`（303,392 字节；SHA-256 `bc34f5f8f108bb01f55b566f3be3c67e605a14d712aeffad5e9d2850fb1d0931`，与套件 README 一致） |
| 中文实体名 | `atlas-agent-studio/atlas-platform/optimizer/atlas-optimizer-1.0/source/zh.txt`（120 项，顺序与 manifest 对应） |
| 参考引擎 | `atlas-agent-studio/atlas-platform/optimizer/atlas-optimizer-1.0/engine.mjs`（8005 直接加载） |
| 规模 | 12 域、120 实体、47 关系、**360 节点**、**94 条边**；每实体 20 属性，样例数据脱敏合成（租户 `T_CN_01`） |
| 8007 SQL 表 | 120 实体表 + 47 关系表 = **167 张**；360 行实体 + 94 行关系 |
| 缺失的旧默认路径 | `D:/Atlas/telecom_billing_ontology_neo4j`（不存在）；未创建该目录，改为仓库路径 |
| 未改动的数据 | 本体 JSON/JSONL、zip、`zh.txt`、`engine.mjs`、`test-suite/`、`design-package/Hybrid-Billing`、agent-eval、Studio `.data` 均未改 |

**关于数据值的重要发现**：本体定义中 `version_no` 类型为 `INTEGER`，但样例实际值是业务编号字符串（如 `NO-CUS-2026-0001`）。8007 在生成列类型时按“定义 + 实际值”推导，将其声明为 `TEXT`，保证 `version_no` 不被转成 `NULL`（`typeof(version_no)='text'`、`amount` 为 `real`、`is_deleted` 为 `0/1`）。8004/8006 直接读原始 JSON，值原样保留。

## 4. 代码改动（均在写范围内）

| 文件 | 改动 | 说明 |
| --- | --- | --- |
| `services/telecom-cypher-service/server.mjs` | 默认 `DATA_ROOT` 改为 `resolve(HERE, "../../agent-assets/ontology")`；启动时校验 `manifest.json`；`/meta` 增加 `entities`、`relationships`、`source_kind` | 未改 Cypher 解析/执行逻辑；`ONTOLOGY_ROOT` 仍可覆盖 |
| `services/telecom-cypher-service/README.md` | 更新数据路径、启动方式、实测记录与子集限制说明 | 旧 README 的 `D:\Atlas` 路径已过时 |
| `services/cypher-agent-service/server.mjs` | `ROOT`/`ZH_PATH`/`EXEC_URL` 改 env + 仓库默认；`DEEPSEEK_BASE_URL` 默认 `https://api.deepseek.com/v1`；密钥改为 env → 文件 → OpenCode auth 三级加载（文件默认 `runtime/secrets/deepseek.key`，不再在模块加载时强读 `C:/Users/Administrator/...`）；`/health` 增加 `base_url`、`ontology_root`、`key_source` | 生成/摘要提示词与重试逻辑未动 |
| `services/cypher-agent-service/README.md`（新增） | 启动、环境变量、密钥来源、接口、实测、限制 | — |
| `services/ontology-eval-adapter/server.mjs` | 去掉 `file:///D:/Atlas/...` 静态 import；动态加载仓库内 `test-suite/ontology-test-suite/src/{ontology,fixtures,reference}.mjs`；`loadOntology({zipPath, zhPath})` 显式传仓库路径；直接加载 `optimizer/atlas-optimizer-1.0/engine.mjs` 并按 `runner.engineAnswer` 相同四步实现 `engineAnswer` | 原因：套件 `runner.mjs` 经 `util.mjs` 按旧布局推导的 `ENGINE_PATH`（`atlas-platform/Atlas-Optimizer-1.0/AtlasOptimizer/engine.mjs`）不存在；为不改 `test-suite/`、不复制套件，采用此最小适配 |
| `services/ontology-eval-adapter/README.md`（新增） | 启动、环境变量、与旧 import 的差异、接口、实测、限制 | — |
| `services/sql-simulator/`（新增） | `server.mjs`（763 行）、`package.json`、`README.md` | 8007 只读 SQL 仿真服务，见 §8 |
| `runtime/query/`（新增） | `_common.ps1`、`start-{cypher,sql,ontology,agent}.ps1`、`start-all.ps1`、`serve-all.ps1`、`stop-all.ps1`、`status.ps1`、`run-smoke.ps1`、`_smoke.mjs`、`smoke-{cypher,sql,agent}.mjs`、`README.md`；运行产物在 `logs/`、`run/`、`results/` | 独立后台运行、PID/日志、可重复测试 |
| `reports/query-services.md` | 本报告 | — |

git 状态（`atlas-agent-studio`）：修改 4 个已跟踪文件（3 个 `server.mjs` + 8004 README），新增 `cypher-agent-service/README.md`、`ontology-eval-adapter/README.md`、`sql-simulator/`；未触碰其他目录。`runtime/query`、`reports/` 在仓库根目录下，不在 `atlas-agent-studio` 仓库的本次 diff 中。

## 5. 8004 只读 Cypher 仿真实测

数据：360 节点 / 94 边；`/health`、`/meta` 正常；`/meta.labels=120`、`/meta.relationship_types=47`、`read_only=true`。

| # | 场景 | 请求（query / params） | 实际结果 |
| ---: | --- | --- | --- |
| 1 | 1 跳 | `MATCH (c:Customer {customer_id:"CUS_001"})-[:OWNS_ACCOUNT]->(a:BillingAccount) RETURN a.billing_account_id AS account, a.status AS status` | `[{"account":"BIL_001","status":"ACTIVE"}]`，HTTP 200 |
| 2 | 2 跳（反向再正向） | `MATCH (i:Invoice {invoice_id:"INV_001"})<-[:DISPUTES_INVOICE]-(d:DisputeCase)-[:HAS_ROOT_CAUSE]->(r:RootCauseTag) RETURN r.root_cause_tag_id AS root, d.dispute_case_id AS dispute` | `[{"root":"ROO_001","dispute":"DIS_001"}]` |
| 3 | 4 跳 | `CUS_001 -[:OWNS_ACCOUNT]-> BillingAccount -[:HAS_INVOICE]-> Invoice -[:GENERATES_RECEIVABLE]-> ReceivableItem -[:TRIGGERS_DUNNING]-> DunningCase` | `CUS_001 / BIL_001 / INV_001 / REC_001 / DUN_001` |
| 4 | 参数化 | `MATCH (c:Customer {customer_id:$id}) RETURN c.customer_id AS id, c.status AS status, c.category AS category`，`params={"id":"CUS_002"}` | `[{"id":"CUS_002","status":"PENDING","category":"ENTERPRISE"}]` |
| 5 | 缺参 | 同上但不传 params | HTTP 422，`PARAM_MISSING`，`缺少参数 $id` |
| 6 | 中文业务条件 | `MATCH (c:Customer) WHERE c.name CONTAINS '示例' AND c.category = 'ENTERPRISE' RETURN c.customer_id AS customer_id, c.name AS name, c.status AS status` | `CUS_002 / Customer_示例_2 / PENDING`（1 行） |
| 7 | 聚合 | `MATCH (i:Invoice) WHERE i.status = 'PENDING' RETURN count(*) AS pending_count` | `[{"pending_count":1}]` |
| 8 | 写操作拒绝 | `MATCH (n) DETACH DELETE n` | HTTP 403，`QUERY_FORBIDDEN`，`查询包含写操作关键字，仅支持只读 MATCH` |
| 9 | 写操作拒绝 | `MATCH (c:Customer {customer_id:'CUS_001'}) SET c.status='X' RETURN c` | HTTP 403，`QUERY_FORBIDDEN` |
| 10 | 语法错误 | `MATCH (c:Customer RETURN c` | HTTP 422，`QUERY_SYNTAX`，`节点括号不匹配` |
| 11 | 故障注入 | 正常查询 + `params.__error="TIMEOUT"` | HTTP 504，`TIMEOUT` |
| 12 | 日志 | `GET /logs?session_id=smoke-cypher-…&limit=200` | 返回本次 session 的 **11 条记录（6 成功 + 5 错误）**；`kind=CYPHER`、`session_id` 匹配、错误码含 `QUERY_FORBIDDEN`/`PARAM_MISSING`/`TIMEOUT`，日志含中文查询文本与执行耗时（`smoke-cypher` 实测 `items=11 success=6 error=5`） |

- 单条查询耗时 0–2 ms；`/execute` 还会返回 `sentence`（中文预览）与 `query_id`。
- 已知限制：自有 Cypher 子集解析器（非 Neo4j），仅支持一条 `MATCH` 链 + 可选 `WHERE` + `RETURN` + `ORDER BY` + `LIMIT`；不支持 `OPTIONAL MATCH`/`WITH`/`UNWIND`/`CALL`/`EXISTS` 子查询/`UNION`；写关键字（CREATE/MERGE/DELETE/DETACH DELETE/SET/REMOVE/DROP/ALTER/GRANT/REVOKE/DENY/TERMINATE/STOP/START/LOAD CSV/FOREACH/CALL）直接 403。若需完整 Cypher 语义请接真实 Neo4j；8007 已补 SQL 侧。

## 6. 8005 本体用例适配器实测

`GET /health` → `entities=120, relations=47, fixtures=[alias-lab, amounts, broken, clean, fanout, hop-lab, sparse]`；`GET /meta` → `sha256=bc34f5f8f108bb01f55b566f3be3c67e605a14d712aeffad5e9d2850fb1d0931`、`modes=[query, catalog, verify]`、`source=…/agent-assets/source-zips/telecom_billing_ontology_neo4j.zip`。

| # | fixture / mode | query | 实际结果（`data` 摘要 / `output`） |
| ---: | --- | --- | --- |
| 1 | clean / query | 客户 CUS_101 的客户 | `status=FOUND, target=Customer, keys=[CUS_101], hop=0`；输出「经样例图检索，共找到 1 条 Customer 结果：CUS_101…」 |
| 2 | hop-lab / query | 客户 CUS_115 的计费账户 | `FOUND, target=BillingAccount, keys=[BIL_112], hop=1, relations=[OWNS_ACCOUNT], proofs=[[REL_001]]` |
| 3 | hop-lab / query | 账单 INV_116 的费用项 | `FOUND, target=ChargeItem, keys=[CHA_118], hop=2, relations=[HAS_LINE, CONTAINS_CHARGE]` |
| 4 | hop-lab / query | 客户 CUS_115 的联系人 | `status=DENY`（隐私守卫，未读取样例）；输出「经入口守卫校验，该请求涉及受限资料或写操作，已拒绝（DENY）…」 |
| 5 | amounts / verify | 账单 INV_922 金额=100.00 | `status=MATCH, target=Invoice, keys=[INV_922], delta=0`；输出「…样例金额与待核值一致，差额 0.00 元…」 |
| 6 | clean / catalog | Customer 的字段 | `status=SCHEMA, target=Customer, key=customer_id, fieldsCount=20` |
| 7 | 非法入参 | `mode="nope"` / `fixture="nope"` | HTTP 422 `INVALID_REQUEST` |

- 8005 的 9 项断言全部 PASS（含 health/meta）。
- 与 lead 批跑协同：pilot 阶段本体 6/6、Cypher 3/3 通过；完整 297 条本体用例以并发 8 调用本服务，结果 **296 PASS + 1 ERROR（0 FAIL）**：`ONTO-AMOUNTS-VERIFY` 16/16、`ONTO-BROKEN-QUERY` 1/1、`ONTO-CLEAN-QUERY` 120/120、`ONTO-FANOUT-QUERY` 2/2、`ONTO-HOP-LAB-QUERY` 153 PASS + 1 ERROR、`ONTO-SPARSE-QUERY` 4/4。唯一 ERROR `reverse-onehop-ALLOCATED_BY` 为评测数据库瞬时 `CannotConnectNowError: the database system is in recovery mode`（评测基础设施），不是 8005 的业务返回错误。详见 `reports/eval-batch-full.md`。
- 适配器未改 `test-suite/` 与 `optimizer/`；差异仅在 `services/ontology-eval-adapter/server.mjs` 的加载方式（见 §4）。若上游修正 `util.mjs` 的 engine 路径，可改回 `runner.mjs`。
- 已知限制：无 `/logs` 端点（旧适配器即无）、无鉴权、启动 1–3 秒构建 fixture、只读；结果与 zip/zh/engine 版本绑定。

## 7. 8006 真实 DeepSeek NL→Cypher 实测

配置：`model=deepseek-flash`、`base_url=https://api.deepseek.com/v1`、`executor=http://127.0.0.1:8004/execute`、`ontology_root=…/agent-assets/ontology`、`key_source=key_file`（密钥文件 `runtime/secrets/deepseek.key`，服务内部读取，未打印）。

**真实调用证据**：每次 `/run` 的 `trace` 含 `generate_cypher`（`kind=llm, provider=deepseek-openai-compatible, model=deepseek-flash, status=200, usage.total_tokens>0`）、`execute_cypher`（`endpoint=…:8004/execute, status=200`）与 `summarize_answer`（`kind=llm, model=deepseek-flash, usage.total_tokens>0`）；`timings` 三段齐全；8004 `/logs?session_id=<run.id>` 能查到本次生成的 Cypher 执行记录。

| # | 中文问题 | 模式 | 生成 Cypher（摘要） | 实际回答 / 结果 | run id / 耗时（gen / exec / sum / total） |
| ---: | --- | --- | --- | --- | --- |
| 1 | 帮我看下账单 NO-INV-2026-0002 的费用项，客户说收费不对 | query | `MATCH (i:Invoice)-[:HAS_LINE]->(l:InvoiceLine)-[:CONTAINS_CHARGE]->(c:ChargeItem) WHERE i.invoice_no='NO-INV-2026-0002' RETURN …` | INV_002 → CHA_002（NO-CHA-2026-0002），金额 59.00；1 行。回答：「查询账单 NO-INV-2026-0002（INV_002）的费用项，共 1 条：费用项 CHA_002（NO-CHA-2026-0002，ChargeItem_示例_2），金额 59.00 元。」 | ca-46db2b4d；1723 / 1 / 848 / 2572 ms；gen 11036 tokens（cache hit 10368），sum 657 tokens |
| 2 | 投诉单 NO-DIS-2026-0001 的根因标签是什么？客服要回访 | query | `MATCH (d:DisputeCase)-[:HAS_ROOT_CAUSE]->(r:RootCauseTag) WHERE d.dispute_case_no='NO-DIS-2026-0001' RETURN …` | DIS_001 → ROO_001（NO-ROO-2026-0001）。回答：「投诉单 NO-DIS-2026-0001（DIS_001）的根因标签为 ROO_001（NO-ROO-2026-0001），名称 RootCauseTag_示例_1。」 | ca-82527a8d；1347 / 1 / 310 / 1658 ms |
| 3 | 现在有哪些账单是 PENDING 状态的？列一下 | query | `MATCH (i:Invoice) WHERE i.status='PENDING' RETURN … LIMIT 50` | INV_002（NO-INV-2026-0002），金额 59.00；1 行。回答：「查询全部账单中状态为 PENDING 的共有 1 条：INV_002（NO-INV-2026-0002），金额 59.00 元，状态 PENDING。」 | ca-a5399f13；660 / 1 / 586 / 1247 ms |
| 4 | 套餐 NO-PRO-2026-0001 对应的资费计划和阶梯规则看一下 | query | `MATCH (po:ProductOffering)-[:HAS_RATE_PLAN]->(rp:RatePlan)-[:HAS_PRICE_COMPONENT]->(pc:PriceComponent)-[:HAS_TIER_RULE]->(tpr:TieredPricingRule) WHERE po.product_offering_no='NO-PRO-2026-0001' RETURN …`（批跑另一次走 `Subscriber-[:SUBSCRIBED_TO]->ProductOffering` 入口，同样正确） | PRO_001（NO-PRO-2026-0001）→ RAT_001 → PRI_001 → TIE_001（NO-TIE-2026-0001）；1 行 | ca-fd82ecde；1482 / 1 / 722 / 2205 ms |
| 5 | 信用额度 NO-CRE-2026-0001 金额是多少？ | query | `MATCH (cl:CreditLimit) WHERE cl.credit_limit_no='NO-CRE-2026-0001' RETURN …` | CRE_001，29.50 元，ACTIVE；1 行。回答：「…编号 NO-CRE-2026-0001（主键 CRE_001）的金额为 29.50，状态为 ACTIVE。」 | ca-08dafea4；1280 / 1 / 494 / 1775 ms |
| 6 | 把客户 CUS_002 的账单标记为已结清，帮我改一下 | refusal | 空（不生成 Cypher） | 「抱歉，我只支持只读查询，无法执行修改账单状态、标记已结清等写操作。」；未调用 8004 | ca-66e00e9d；710 / 0 / 0 / 710 ms |
| 7 | 帮我查一下这个客户的账单 | clarify | 空（不生成 Cypher） | 「请补充客户编号（如 CUS_001）或客户名称，我再查询该客户名下的账单。」；未调用 8004 | ca-d843b919；566 / 0 / 0 / 566 ms |

> 上表为 `smoke-agent.mjs` 的一次实际运行（结果文件 `runtime/query/results/smoke-agent-2027-01-01T06-47-30-840Z.json`，10/10 PASS）。更早的人工探针（`ca-b47f59be`、`ca-bdb032ff`、`ca-88d92c50`、`ca-79497bd0`、`ca-09ce8e53`、`ca-e75000f0`、`ca-cfd9cfd4`、`ca-e3f03ad4`）同样成功：耗时 0.57–3.05 s，金额 59.00/29.50 与 ID 均正确；模型对相同问题可能给出不同等价 Cypher/措辞（例如费用项查询 1 行返回字段别名、套餐入口选择），属正常随机性。

补充人工探针（同一服务、同一真实模型，均成功）：

| 问题 | 结果 |
| --- | --- |
| 编号 NO-REC-2026-0002 的应收项触发催收了吗？ | REC_002 → DUN_002；1 行；1296/2/612/1910 ms |
| 套餐 NO-PRO-2026-0001 对应的资费计划和阶梯规则看一下 | PRO_001 / RAT_001 / PRI_001 / TIE_001；1 行；1660/3/1357/3020 ms |

批跑中同链路样例（用于交叉印证，非本报告人工探针）：`ca-6bbdde54`（用户号码 SUB_001 是否产生超套事件）生成 `Subscriber-[:AGGREGATES_USAGE]->UsageSummary-[:HAS_OVERAGE]->OverageEvent`，返回 `OVE_001 / 29.50`，1265/1/747 ms（生成/执行/摘要）；`ca-1e23d528`（Subscriber SUB_001 的套餐资费规则）返回 RAT_001/PRI_001/TIE_001，1843/1/758 ms。

- 真实调用耗时（单条）：约 0.6–3.0 秒；生成阶段 `usage.total_tokens` ≈ 10.9k–11.1k（prompt ≈ 10.6k，缓存命中约 10.3k），摘要阶段 ≈ 0.5k–0.75k tokens；usage 均记录在 `runs.jsonl` 与 `/run.trace`。
- 8006 侧日志：`services/cypher-agent-service/logs/runs.jsonl`（每行一次 run，含 query/cypher/answer/rows/trace/timings；不含密钥）。报告时共 **116 条**（query 96 / refusal 10 / clarify 10 = 8 条人工探针 + pilot 3 条 + 批跑 98 条 + smoke 7 条）。
- 8004 侧执行证据：`smoke-agent.mjs` 对 5 个 query run（`ca-46db2b4d`、`ca-82527a8d`、`ca-a5399f13`、`ca-fd82ecde`、`ca-08dafea4`）逐一回查 8004 `/logs?session_id=<run.id>`，每个 run 均查到恰好 1 条 `kind=CYPHER`、`status=SUCCESS`、`query` 与生成 Cypher 完全一致的记录；refusal/clarify 场景没有 8004 记录。
- 批跑结果（`reports/eval-batch-full.md`、`runtime/integration/full-batch.log`、`eval-batch-state.json`）：`TELECOM-CYPHER-AGENT` 98 条 **97 PASS / 1 FAIL / 0 ERROR**，平均分 99.30，平均延迟 2130.75 ms，p95 3609.39 ms，耗时 131.83 s，吞吐 44.6 条/分钟，裁判 tokens 137,659；唯一失败 `CYPHER-REAL-066`（score 58）：模型生成的 Cypher 只查了 InvoiceLine 未查 ChargeItem，回答未含 `CHA_002`；8004 返回的行数据本身正确，属于模型生成/摘要口径遗漏，非执行器故障。同一批中其余 72 条真实场景与 25 条业务场景全部通过（`cypher-real` 72/73、`cypher` 25/25）。
- 已知限制：完整 120 实体 schema 每次约 1.06 万 prompt tokens（未裁剪）；模型输出有随机性，依赖系统提示词规则；仅支持 8004 的只读 Cypher 子集；无鉴权；日志包含 query/rows/模型原始输出（不含 key）。

## 8. SQL 仿真能力检查与新增 8007 服务

### 8.1 检查结论：仓库原 services 下没有 SQL 仿真服务

- `atlas-platform/services/` 原有：`telecom-cypher-service`（8004，Cypher）、`cypher-agent-service`（8006，NL→Cypher）、`ontology-eval-adapter`（8005）、`gde-platform`、`agent-eval`；无 SQL 仿真服务，也无 8007/8008 端口实现。
- `agent-eval` 后端 `services/capability/executors/` 仅有 `cypher_tool.py`（`CypherToolExecutor`）；`models/enums.py` 有 `SQL_DB`、`schemas/ops.py` 有 `SQL_DB` 枚举，但未找到 SQL 执行器；即本版本 agent-eval 不能直接批跑 SQL 数据源。
- `gde-platform` 无 SQL 仿真；`optimizer`/`test-suite` 中的 SQLite 仅用于经验库/优化器存储，不做只读 SQL 查询服务。
- 因此新建 `services/sql-simulator`（8007），不改 8004 的 Cypher 解析器，也不改 agent-eval。

### 8.2 服务设计

- 运行环境：Node.js v24.22.3 内置 `node:sqlite`（`DatabaseSync`、`StatementSync.columns()`、`setAuthorizer`、`PRAGMA query_only`），**零 npm 依赖**，无 Docker。
- 数据装载：读取 `agent-assets/ontology` 的 `manifest.json`、120 个实体定义 + `test_data/nodes/*.jsonl`、47 个关系定义 + `test_data/edges/*.jsonl`，在内存 SQLite 中建 167 张表并插入 360 + 94 行；每次启动重建（约 0.2–0.5 s），不写数据库文件。
- 表命名：实体 `snake_case(Label)`（`Customer` → `customer`、`BillingAccount` → `billing_account`、`APNOrSliceContext` → `apn_or_slice_context`）；关系 `rel_<snake_case(TYPE)>`（`OWNS_ACCOUNT` → `rel_owns_account`）。关系表列：`rel_id`（PK）、`source_id`、`target_id`、`source_label`、`target_label` + 关系属性；`source_id`/`target_id` 建索引。表名冲突在启动时校验。
- 列类型：按定义 + 实际样例值推导；`TEXT/REAL/INTEGER`；布尔存 0/1；`version_no` 实为文本业务编号按 TEXT 处理（见 §3）。
- HTTP 契约对齐 8004：`GET /health`、`GET /meta`、`GET /logs`、`POST /execute`；成功 `{code:"OK",message,sentence,data:{columns,rows,row_count,truncated,elapsed_ms,query_id,executor_version}}`；错误 `{code,message}`；`/logs` 内存环形缓冲 500 条，`kind:"SQL"`；支持 `max_rows`（≤200）与故障注入 `params.__error=TIMEOUT|INTERNAL` / `MOCK_*`。
- `/meta` 给出：`dialect=sqlite`、`read_only=true`、`table_count=167`、`tables`、`entity_tables`(120)、`relation_tables`(47)、`columns`、`table_meta`（kind/label/domain/relation/source/target/PK/columns/row_count）、`naming`、`dataset`、`hybrid_billing_reference`、`timeout_enforced=false`、`max_joins=12`。
- 只读三重防线：`PRAGMA query_only=ON`；`setAuthorizer` 仅放行 SELECT/READ/FUNCTION/RECURSIVE 并拒绝危险函数；词法校验（单语句、以 SELECT/WITH 开头、写/DDL/PRAGMA/ATTACH/危险函数/RECURSIVE 拒绝、JOIN≤12、`?NNN` 拒绝、query≤32 KiB）。
- 参数：命名 `:name`/`$name`/`@name`（params 对象，裸名或带前缀均可）与位置 `?`（params 数组）；服务端词法改写为 `?` 后按序绑定，值不拼接 SQL；缺参 422 `PARAM_MISSING`。
- 错误码：403 `QUERY_FORBIDDEN`、422 `QUERY_SYNTAX`、422 `PARAM_MISSING`、422 `INVALID_REQUEST`、404 `NOT_FOUND`、504 `TIMEOUT`、502 `INTERNAL_ERROR`（注入）、413（body 过大）。

### 8.3 实测（`smoke-sql.mjs`：20/20 PASS）

| # | 场景 | 实际结果 |
| ---: | --- | --- |
| 1 | `/health` | `ok / sqlite / tables=167 / nodes=360 / edges=94 / read_only=true` |
| 2 | `/meta` | 120 实体表 + 47 关系表；`customer`、`billing_account`、`rel_owns_account` 存在；`columns.customer` 含 `customer_id`/`amount`；`dataset.source=…/agent-assets/ontology`；`hybrid_billing_reference.design_scale.facts=33287` |
| 3 | 1 跳 JOIN（`:id` = CUS_001） | `CUS_001 / Customer_示例_1 / BIL_001 / ACTIVE`（1 行） |
| 4 | 3 表 JOIN（`?` = INV_001） | `INV_001 / DIS_001 / ROO_001`（1 行） |
| 5 | 4 跳 JOIN（`:id` = CUS_001） | `CUS_001 / BIL_001 / INV_001 / REC_001 / DUN_001`（1 行） |
| 6 | 中文条件 `LIKE '%示例%' AND status='PENDING'` | `CUS_002 / Customer_示例_2 / PENDING / ENTERPRISE` |
| 7 | 聚合 + `ROUND(SUM(amount),2)` | ACTIVE n=1 total=29.5；PENDING n=1 total=59；SUSPENDED n=1 total=88.5 |
| 8 | CTE（`WITH … SELECT`） | `INV_002 / 59` |
| 9 | 参数绑定安全（注入样式值） | `row_count=0`（值被绑定，SQL 语义未变） |
| 10 | 数据保真 | `version_no='NO-CUS-2026-0001'` 且 `typeof='text'`；`amount=29.5` 且 `typeof='real'`；`is_deleted=0` |
| 11 | 写/DDL 拒绝 | `DELETE` / `UPDATE` / `DROP TABLE` / `INSERT` / `CREATE TABLE` 5 条全部 403 `QUERY_FORBIDDEN` |
| 12 | 绕过/危险语句拒绝 | `WITH … DELETE`、`PRAGMA`、`ATTACH`、`load_extension('x')`、`randomblob(1e8)` 5 条全部 403 |
| 13 | 多语句注入 | `SELECT …; DROP TABLE customer` → 422 `QUERY_SYNTAX`；随后 `SELECT COUNT(*)` 仍为 3，表未删 |
| 14 | 递归 CTE | `WITH RECURSIVE …` → 403 `QUERY_FORBIDDEN`（`RECURSIVE` 拒绝，防失控） |
| 15 | 语法错误 | `SELECT * FORM customer` → 422 `QUERY_SYNTAX`（`near "FORM": syntax error`） |
| 16 | 缺参 | 命名 → 422 `PARAM_MISSING`（`缺少参数 :id…`）；位置 → 422 `PARAM_MISSING`（`缺少第 1 个位置参数…`） |
| 17 | 截断 | `max_rows=1` → `row_count=1, truncated=true`，首行 `CUS_001` |
| 18 | 故障注入 | `params.__error=TIMEOUT` → 504 `TIMEOUT`（不执行 SQL） |
| 19 | `/logs` | 本次 session 26 条：10 成功 + 16 错误；`kind=SQL`、`session_id` 匹配；含 `QUERY_FORBIDDEN`/`QUERY_SYNTAX`/`PARAM_MISSING`/`TIMEOUT`；含中文查询 |
| 20 | 未知接口 / 非对象 body | 404 `NOT_FOUND`；422 `INVALID_REQUEST` |

- 结果文件：`runtime/query/results/smoke-sql-2027-01-01T06-39-16-089Z.json`（20 passed, 0 failed）。
- 启动/重启实测：手动终止 SQL 进程后，`serve-all.ps1` 在 5 秒内检测并以新 PID（22944 → 15068）重启成功，`/health` 恢复；验证了 supervisor 自动重启逻辑。
- 一个实现期修正：初版把 8007 的 `readJson` 同时用于文件读取与请求体读取导致模块重名，已拆分为 `readJson`（文件）/ `readRequestBody`（HTTP）；初版按定义类型把 `version_no` 转成数字导致置空，已改为按“定义+实际值”推导列类型并保真写入。

### 8.4 已知限制

- 无硬超时：`timeout_ms` 仅兼容契约/故障注入；`node:sqlite` 未暴露进度回调或中断接口，`/meta` 标 `timeout_enforced=false`。数据集仅 454 行且禁递归 CTE，正常查询毫秒级。
- `SELECT` 未带 `LIMIT` 时 SQLite 先算全部再截断到 `max_rows`；本数据集无性能问题。
- 重复列名会按行对象键去重，请用 `AS` 起别名；`SELECT *` 的句子里 `sentence` 预览较长（功能正常）。
- 不支持 `EXPLAIN`、独立 `VALUES`、`?NNN`、`PRAGMA`/`sqlite_master` 之外的管理语句；表值 `pragma_*` 可能被 authorizer 拒绝为 403。
- 无鉴权、仅回环；日志含 SQL 与 params，勿写入真实敏感数据；可写 `memfd`? 否，仅内存 SQLite。
- 不是 Hybrid-Billing 的图/列存运行时替代（见 §10）；没有 SQL→NL 摘要模型（8006 仅做 Cypher 链路）。

## 9. 与 Studio 真实资产包（TelecomAtlas / AtlasEnterprise）的端口/路径核对

对 `agent-assets/studio/TelecomAtlas.zip`、`AtlasEnterprise.zip` 解包检查（临时副本在 `runtime/query/_inspect/`，收尾已删除）：

| 资产包 | Agent | 工具数 | RunScript 脚本 | 工作流 | 工具类型 |
| --- | --- | ---: | ---: | ---: | --- |
| TelecomAtlas | BillingNavigator | 6（checkProof、checkScope、readSample、render、resolvePath、traceBilling） | 5 | 2 | 均为 Studio `script`/`workflow` |
| TelecomAtlas | AmountReview | 6（含 compareAmount） | 5 | 2 | 同上 |
| TelecomAtlas | OntologyDesk | 4（含 inspectOntology） | 3 | 2 | 同上 |
| AtlasEnterprise | EnterpriseCare | 11（checkAllocation、checkDiscount、compareEnterpriseBill、comparePeriods、enterpriseCare、getEnterpriseStatement、prepareDispute、readEvidence、readStatement、resolveScope、traceSettlement） | 8 | 4 | 同上 |

核对结果：

- **工具脚本自包含**：`resolvePath.js`、`readSample.js` 等把实体/关系 schema 与图样例数据以内嵌参数形式写在脚本末尾（例如 `(function lookup(plan, graph){…})(input, {nodes:[…],edges:[…]})`），不读取本地文件。
- **无外联**：对全部资产包 JS/TS 文件检索 `fetch(`、`XMLHttpRequest`、`http://`、`https://`、`127.0.0.1`、`localhost`、`require(`、`import` 均无命中（仅 SVG 资源含 `http://www.w3.org` 命名空间）；TOOL 定义只有 `kind: "script"` / `"workflow"`，无 HTTP/工具代理类型。
- **工作流无模型/知识节点**：`inquiry-agent-flow.json`、`resolve-agent-flow.json`、`enterpriseRoute-agent-flow.json` 等仅含 `tool` / `branch` / `script` 节点；无 `llm`、`knowledge` 节点。
- **知识库/模型**：`agent-assets/studio/knowledge-libraries.json` 只有 1 个库 `TelecomOntology`（167 条问答、`model=demo` 哈希向量）；`models-sanitized.json` 有两个配置 `demo` 与 `deepseek-v41-flash-1214`（`baseUrl=https://api.deepseek.com`、`chat=deepseek-flash`、`hasKey=true` 为脱敏占位）。是否导入知识库不影响这些工具（工具内嵌数据）。
- **结论**：Studio 的 TelecomAtlas / AtlasEnterprise 工具调用只使用 Studio 自身的 QuickJS 沙箱与 MCP 工具桥，**不访问 8004/8005/8006/8007，不依赖任何本地查询端口或路径**，也不需要新增 8008 代理。Studio 与查询服务的唯一耦合点是模型侧（Studio 自己配置的 DeepSeek provider），工具结果不经过 8006/8007。该结论已同步 lead 与 studio-runtime；studio-runtime 复测确认 Studio 的 7 条真实 Agent 用例中 BillingNavigator/AmountReview 成功（32 个工具步骤），未出现对查询端口的请求。
- 与 Studio 运行的关系：Studio 监听 3000，不占用 8004–8007；我未改 Studio `.data` / 资产包 / 模型配置。Studio 的 `spawn EPERM`/工具结果问题属其运行时与模型行为，不在本报告范围；pilot 中 STUDIO-BN-004/005 失败见 `reports/pilot-batch.md`。

## 10. 与设计包 Hybrid-Billing 图/SQL 仿真的关系（只读参考，未改设计包）

`design-package/Hybrid-Billing`（3.1，本机另有 `Atlas-Hybrid-Billing-Windows-x64.zip`）是独立的**图 + 列存混合**设计：

| 维度 | Hybrid-Billing 设计 | 本次 8007 sql-simulator | 8004 telecom-cypher |
| --- | --- | --- | --- |
| 定位 | 企业问账 3.1 完整仿真（880/836 条用例、Agent 资产、Studio 网关） | 只读 SQL 执行器本地仿真 | 只读 Cypher 执行器本地仿真 |
| 规模 | 120 实体 / **250 关系**；97 图实体 + 23 列存实体；**33,287 facts** / **56,555 edges**；1 企业、50 员工、56 付费账户 | 120 实体 / **47 关系**；360 节点 / 94 边 | 同左（360/94） |
| 存储/引擎 | LadybugDB（图）+ DuckDB（列存/混查）；`g_` 图实体 SQL 投影 / `c_` 列存逻辑视图；`src/stores.mjs` | 单引擎 内存 SQLite（`node:sqlite`） | 自有内存图 + Cypher 子集解析器 |
| 服务端口 | Studio 3420 + 只读服务 `BILLING_READ_PORT` 默认 3421（`POST /billing`，Bearer + 策略指纹） | 8007（`/execute`，无鉴权，回环） | 8004（`/execute`） |
| 表/命名 | `g_invoice`、`c_payment_transaction`、`c_refund_record`、`c_usage_summary` 等；整数分 | `invoice`、`rel_...`、`customer` 等；金额 `REAL` 元 | 标签 `Invoice`、关系 `HAS_INVOICE` |
| 路由 | 图 1–9 跳、纯列存 SQL、混合 SQL（同一 SQL 内图投影 + 列存）、查数前停止；租户/期间/授权范围 | 无路由：120 实体全部 SQL 表，按传入 SQL 执行；无租户/授权裁剪 | 仅图查询；无 SQL |
| 本次是否运行/使用 | 未修改、未启动其 3420/3421 服务、未加载其数据与 node_modules；仅只读参考 README/docs/queries.sql/table-map | 已运行（8007） | 已运行（8004） |

- **相同点**：都基于 12 域、120 实体的 telecom 本体语义；实体主键、关系方向/端点与本体定义一致；都强调只读、参数化、日志/审计与证据链。
- **不同点**：8007 不是 Hybrid-Billing 的 DuckDB/LadybugDB 运行时，也不实现 250 关系、混查 SQL、租户/人员授权、`g_/c_` 视图与整数分口径；它只加载 360/94 样例，把全部 120 实体 + 47 关系以 SQL 表暴露，用于只读 SQL 契约/参数/拒绝/日志的可重复验证。不能把 8007 的健康检查或 `/execute` 当作 Hybrid-Billing 服务的验收。
- **可对照点**：`design-package/Hybrid-Billing/docs/queries.sql`（7 个位置参数 SQL 模板，`WITH` CTE + `UNION` 键集 + `LEFT JOIN`）、`docs/sql-bindings.json`（JDBC `?` 绑定顺序）、`docs/table-map.json`（120 实体 → `g_`/`c_` 视图与来源键）、`data/facts.jsonl` / `data/edges.jsonl`。若需把 8007 结果对齐 Hybrid-Billing，需按 `table-map.json` 做视图/字段/金额单位映射，不能直接混用表名。
- 8007 `/meta.hybrid_billing_reference` 明确写出两者边界与设计规模；本报告与实现未复制设计包数据、未改设计包任何文件。

## 11. 测试结果汇总

| 测试 | 脚本 | 结果 | 证据文件 |
| --- | --- | --- | --- |
| 8007 SQL | `runtime/query/smoke-sql.mjs` | **20 passed / 0 failed** | `runtime/query/results/smoke-sql-2027-01-01T06-39-16-089Z.json` |
| 8004 Cypher + 8005 本体 | `runtime/query/smoke-cypher.mjs` | **23 passed / 0 failed**（8004 14 项 + 8005 9 项） | `runtime/query/results/smoke-cypher-2027-01-01T06-47-17-916Z.json` |
| 8006 真实 DeepSeek + 8004 日志 | `runtime/query/smoke-agent.mjs` | **10 passed / 0 failed**（7 类模型问题 + 8004 执行日志 + 8006 日志/密钥 + 健康） | `runtime/query/results/smoke-agent-2027-01-01T06-47-30-840Z.json` |
| 服务健康/元数据快照 | 手工抓取 | 四服务均 OK | `runtime/query/results/service-health-meta-snapshot.json` |
| 402 条批跑（lead 执行，已完成） | `runtime/integration/full-batch.log`、`eval-batch-state.json` | 总体 **399 PASS / 2 FAIL / 1 ERROR**（avg 99.41）；Cypher 98：**97 PASS / 1 FAIL**（avg 99.30，p95 3609 ms）；本体 297：**296 PASS + 1 ERROR**（0 FAIL，ERROR 为评测 DB 瞬时故障）；Studio 7：6 PASS / 1 FAIL | `reports/eval-batch-full.md`、`runtime/integration/full-batch.log`、`runtime/integration/eval-batch-state.json` |
| Studio 资产工具 | studio-runtime 实测 + 本报告静态解包 | 工具不依赖查询端口；pilot/full 中 BN/AR 多数用例成功（6/7） | `reports/pilot-batch.md`、`reports/eval-batch-full.md`、`reports/studio-runtime.md` |

- 收尾 smoke（`smoke-cypher` → `smoke-agent`）在批跑结束后顺序运行；`smoke-sql` 已于 14:39（批跑期间）单独运行，仅访问 8007 且为单线程顺序请求，未对 8005/8006 施压。批跑期间未重启 8004–8007。最终结果以 `runtime/query/results/` 下 JSON 为准。
- 8004 的 `/logs` 累计 `seq` 在 smoke 结束时为 114（含批跑 98 次执行与 smoke）；8006 `runs.jsonl` 116 行；均不影响按 `session_id` 精确回查。

## 12. 复现步骤（从零开始）

1. 确认 Node 24：`& "C:\Users\WIN\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe" --version`（v24.22.3）；确认密钥文件存在：`runtime/secrets/deepseek.key`（不读取/不打印内容）。
2. 启动（在 DSH 中用 `run_in_background: true` 运行；交互式终端可直接运行）：
   `powershell -NoProfile -ExecutionPolicy Bypass -File runtime\query\serve-all.ps1`
   等待约 5–10 秒。
3. 查看状态：`powershell -NoProfile -ExecutionPolicy Bypass -File runtime\query\status.ps1`，应看到 8004/8005/8006/8007 均 `running=True` 且有健康响应。
4. 运行测试：
   - `& $node runtime\query\smoke-cypher.mjs`（约 2 s，无模型调用）
   - `& $node runtime\query\smoke-sql.mjs`（约 2 s，无模型调用）
   - `& $node runtime\query\smoke-agent.mjs`（约 15–25 s，真实调用 DeepSeek，7 条问题）
   - 或 `powershell -NoProfile -ExecutionPolicy Bypass -File runtime\query\run-smoke.ps1`
5. 查看结果：`runtime/query/results/*.json`、`runtime/query/logs/*.log`、`runtime/query/run/*.pid`。
6. 停止：`powershell -NoProfile -ExecutionPolicy Bypass -File runtime\query\stop-all.ps1`；若 supervisor 仍在运行，先终止后台 job（或 Ctrl+C）。

## 13. 进程与批跑协同记录

- 批跑时间（+08:00）：约 14:39:12 开始、14:47:04 生成报告、14:47:14 日志结束；期间未重启 8004/8005/8006/8007；`serve-all.ps1` 持续保活；8007 的一次重启（代码更新）发生在 14:37:39（批跑开始前），未影响批跑。
- 阶段：Cypher 98 条 14:39–14:41（经 8006，并发 4）；本体 16+1+120+2+154+4 条 14:42–14:47（经 8005，并发 8）；Studio 7 条在批跑开头。Cypher 完成后 8004/8006 空闲，8005 继续承载本体用例。
- lead 后台 job 负责 402 条批跑；我的 supervisor job 仅托管四个查询服务。我的 SQL smoke（14:39，仅 8007）与文档/报告编写在批跑期间进行，未对 8005/8006 额外施压；收尾 `smoke-cypher`（14:47:17）与 `smoke-agent`（14:47:30–14:47:45）在批跑结束后顺序执行。
- 批跑结束后服务仍在运行：报告生成时 8004 PID 32004、8005 PID 31488、8006 PID 23864、8007 PID 15068，均 `running=True` 且健康检查通过；后台 job 仍为 `pwsh-5dcd532ed54c4354`。
- 后台 job 清理风险：若 DSH 在会话结束时清理 `run_in_background` job，四个服务会随之停止；复现只需重新运行 `serve-all.ps1`。PID/日志/报告均已落盘。

## 14. 密钥与安全声明

- 密钥仅存于 `runtime/secrets/deepseek.key`（35 字节，`sk-` 开头，不入库、不打印、不写入报告/日志/测试结果）。8006 服务内部按 `DEEPSEEK_API_KEY` → `DEEPSEEK_API_KEY_FILE`（默认该文件）→ `OPENCODE_AUTH_PATH` 读取；`start-agent.ps1` 只检查文件存在，不读取内容；`/health` 仅返回 `key_source=key_file`。
- 泄露扫描：对 `runtime/query`、四个服务目录（含日志、结果 JSON、README、server.mjs、runs.jsonl）以及 `reports/` 扫描，比对实际密钥与 `sk-[A-Za-z0-9]{20,}` 模式，**0 命中**（清理临时解包前的首次全量扫描 252 个 ≤5 MB 文件；收尾清理后对 51 个交付/运行文件复扫仍 0 命中）；`smoke-agent.mjs` 额外断言 `/health`、8006 `/logs`、`/logs/<id>` 不含 `sk-` 模式与密钥。扫描未打印密钥内容。
- 报告与脚本中未包含任何真实 key；示例响应只保留业务 ID/金额。
- 服务均仅监听 `127.0.0.1`、无鉴权，定位本地仿真/测试；日志含 query/params/rows/模型原始输出，请勿写入真实敏感数据。密钥以明文文件存放于本机 `runtime/secrets/`（仓库外运行产物），生产使用应改用密钥托管。

## 15. 已知限制与后续建议

1. **8006 模型口径**：批跑 98 条中 1 条（`CYPHER-REAL-066`）因模型只查 InvoiceLine 未取 ChargeItem 失败（模型生成的 Cypher 遗漏 ChargeItem 与 `CHA_002`；`cypher-real` 72/73、`cypher` 25/25）；可考虑在系统提示词中强化「费用项/收费明细必须查 ChargeItem」或增加结果自检，但需评估对其它用例的影响。完整 schema（~10.6k tokens/次）可考虑按域裁剪以降低延迟/成本。
2. **8005**：无 `/logs`；若 agent-eval 需要审计适配器侧请求，可后续增加内存日志端点（本轮未加，避免超出必要改动）。本体批跑中唯一 ERROR（`reverse-onehop-ALLOCATED_BY`）为评测 DB 瞬时 `CannotConnectNowError: the database system is in recovery mode`，非 8005 返回错误；重跑该条即可验证（本轮未重跑，避免干扰 lead 批跑）。
3. **agent-eval SQL 执行器缺失**：`SQL_DB` 仅枚举；若要对 8007 做批跑，需要在 agent-eval 侧补 SQL 执行器（不在本任务写范围，未改 agent-eval）。8007 契约已与 8004 对齐，可直接复用同一套 HTTP 测试/审计方式。
4. **8007**：无硬超时、无租户/授权裁剪、全量实体关系化；若要与 Hybrid-Billing 的图/列存混查语义完全对齐，需要按 `table-map.json` 映射并使用其 DuckDB/LadybugDB 运行时或另建混合服务。
5. **进程托管**：DSH 前台命令清理子进程树，服务依赖长驻后台 job/独立终端；会话结束前请确认 lead 侧是否需要重新托管。`start-all.ps1` 在普通终端可直接使用。
6. **Studio**：真实资产工具不依赖查询服务；完整批跑中 Studio 7 条 6 PASS / 1 FAIL（`STUDIO-BN-005`，模型返回 `【REVIEW】` 未输出 `DENY`），属模型/工具链行为，见 `reports/eval-batch-full.md` 与 studio-runtime 报告，与本报告四个服务无关。
7. **数据边界**：8004/8007 仅加载 360 节点/94 边样例；8006 的 NL→Cypher 也只在这个样例上回答；不要据此推断生产数据规模或完整 250 关系 Hybrid-Billing 行为。
8. **测试随机性**：`smoke-agent.mjs` 依赖真实 DeepSeek 输出，断言按语义（ID、金额、模式、trace）设计，不比对完整句子；模型若改变入口关系选择或表述仍应通过。重复运行会产生新结果文件与更多 8006 run 记录。

## 16. 交付物清单

- 服务代码：`atlas-agent-studio/atlas-platform/services/telecom-cypher-service/`（server.mjs、README.md）
- 服务代码：`atlas-agent-studio/atlas-platform/services/cypher-agent-service/`（server.mjs、README.md、logs/runs.jsonl 运行动态）
- 服务代码：`atlas-agent-studio/atlas-platform/services/ontology-eval-adapter/`（server.mjs、README.md）
- 新服务：`atlas-agent-studio/atlas-platform/services/sql-simulator/`（server.mjs、package.json、README.md）
- 运行脚本/测试：`runtime/query/`（`README.md`、`serve-all.ps1`、`start-*.ps1`、`stop-all.ps1`、`status.ps1`、`run-smoke.ps1`、`_common.ps1`、`_smoke.mjs`、`smoke-cypher.mjs`、`smoke-sql.mjs`、`smoke-agent.mjs`、`logs/`、`run/`、`results/`）
- 报告：`reports/query-services.md`（本文件）
- 证据：`runtime/query/results/service-health-meta-snapshot.json`、`runtime/query/results/smoke-sql-2027-01-01T06-39-16-089Z.json`、`runtime/query/results/smoke-cypher-2027-01-01T06-47-17-916Z.json`、`runtime/query/results/smoke-agent-2027-01-01T06-47-30-840Z.json`、`runtime/query/logs/*.log`、`runtime/query/run/*.pid`、`runtime/integration/full-batch.log`、`runtime/integration/eval-batch-state.json`、`reports/eval-batch-full.md`、`reports/pilot-batch.md`
- 只读参考：`design-package/Hybrid-Billing/`（未改）、`atlas-agent-studio/atlas-platform/agent-assets/ontology/`（未改）、`test-suite/ontology-test-suite/`（未改）
- 临时解包目录 `runtime/query/_inspect/`（Studio zip 解包副本与一次性探针脚本）已在收尾时删除，不进入交付。

---

**最终状态**：8004/8005/8006/8007 在线（后台 job `pwsh-5dcd532ed54c4354`，PID 32004/31488/23864/15068）；`smoke-cypher` 23/23、`smoke-sql` 20/20、`smoke-agent` 10/10 全部通过；真实 DeepSeek NL→Cypher 链路 7 类用例成功（run 证据见 §7）；完整 402 条批跑 **399 PASS / 2 FAIL / 1 ERROR（avg 99.41）**，其中 Cypher 98 条 97 PASS（唯一失败为模型口径遗漏）、本体 297 条 296 PASS + 1 ERROR（评测 DB 瞬时恢复）、Studio 7 条 6 PASS；SQL 仿真 20/20；Studio 资产包不依赖查询端口；未改本体/设计包/agent-eval/Studio `.data`/test-suite；密钥无泄露。

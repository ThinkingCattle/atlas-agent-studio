# Atlas 平台资料总仓（atlas-platform）

本目录位于 `atlas-agent-studio` 仓库根目录下，归档电信计费本体（telecom_billing_ontology_neo4j，120 类实体 / 47 类关系 / 360 样例节点 / 94 样例边）相关的**自优化工具、Agent 资产包、测试用例、批跑平台对接与设计文档**。Atlas Agent Studio 本地改造版源码即本仓库根目录（`../src`、`../sandbox`、`../web`）。

## 目录结构

| 路径 | 内容 |
| --- | --- |
| `docs/` | 设计文档：Atlas-4.x 设计稿（Atlas-4.3.md/html、Atlas-4.2-Alignment、design-lab）、`Optimizer-Design.html`、`Testing-Strategy.html`、总览 README |
| `optimizer/auto-opt/` | 自优化工具 auto-opt（审计 / 路径建议 / 经验沉淀 / 配对验证，`autoopt.mjs` + `lib/`） |
| `optimizer/atlas-optimizer-1.0/` | Atlas Optimizer 1.0 源码（`engine.mjs`、本体优化/自检/服务端、docs/ui；不含便携 node 运行时） |
| 仓库根目录 `../` | Atlas Agent Studio 本地改造版源码（`ATLAS_SANDBOX_LOCAL` 本地免 Docker 沙箱、调用链导出、运行历史页、提示词合并顺序等） |
| `agent-assets/studio/` | Agent 资产包：4 个 Studio 工程导出（Atlas43Lab / TelecomAtlas / AtlasEnterprise / AtlasEnterprise-Candidate）、知识库 `knowledge-libraries.json`（含 TelecomOntology）、脱敏模型配置 |
| `agent-assets/ontology/` | 本体定义与样例数据（`manifest.json`、`ontology/`、`test_data/`） |
| `agent-assets/legacy/` | 历史 Agent 实验资产（Atlas-4.2-Review、EnterpriseCare-Memory-Lab 等） |
| `agent-assets/source-zips/` | 导入用原始压缩包（Atlas43Lab、telecom ontology、设计稿等） |
| `test-suite/ontology-test-suite/` | 本体 581 条用例套件（生成器 `src/`、`run-suite.mjs`、`workspace/cases/cases.jsonl` 与报告） |
| `test-suite/integration/` | agent-eval 批跑对接脚本与报告：`ae-setup.mjs`、`ae-full-batch.mjs`、`ae-cypher-biz-setup/run.mjs`、`ae-cypher-real-setup.mjs`、`cypher-biz-cases.mjs`（25 条业务场景）、`cypher-real-cases.mjs`（73 条真实使用场景）及全部批跑报告 |
| `services/agent-eval/` | 批跑平台 agent-eval 源码（FastAPI 后端 + Vue 前端；不含 `.venv` / `node_modules` / `.env`） |
| `services/gde-platform/` | GDE 本地资产管理/批跑控制台源码 |
| `services/cypher-agent-service/` | 真实 NL→Cypher 查询代理（8006）：DeepSeek 生成只读 Cypher → 8004 执行 → 摘要；支持业务编号 `*_no`、清单/筛选/统计/排序、金额核对、澄清、安全拒绝 |
| `services/telecom-cypher-service/` | 只读 Cypher 模拟执行服务（8004） |
| `services/ontology-eval-adapter/` | 本体用例引擎 HTTP 适配器（8005，输出一句话） |

## 测试用例体系（DEV 项目，共 406 条）

| 环境 | 用例数 | 说明 |
| --- | ---: | --- |
| `ONTO-*`（6 个环境） | 297 | 本体引擎确定性用例：同类回读、一跳/多跳、路径负向、金额核对、入口守卫（已去实体名称化改写） |
| `TELECOM-CYPHER-AGENT` | 98 | 真实 NL→Cypher 代理场景：25 条业务场景 + **73 条真实使用场景**（业务编号 NO-*、口语表达、清单筛选、统计排序、金额核对、澄清、空结果、安全拒绝、复杂多跳） |
| `STUDIO-TELECOM-*` | 11 | Studio 真实 Agent：BillingNavigator 9 条 + AmountReview 2 条，调用链 `tool_calls` 已接入批跑平台 |

最近一次全量批跑（任务 #56–#64）：**405/406 通过，平均 99.67 分**；73 条真实使用场景 **73/73 通过**；唯一未通过 `STUDIO-BN-005`（真实模型返回 `【REVIEW】` 而未输出 `DENY`，属于模型行为差异）。详见 `test-suite/integration/full-suite-batch-report.md`。

## 本地运行（Windows / 无 Docker）

| 服务 | 端口 | 启动 |
| --- | ---: | --- |
| agent-eval 前端 | 5173 | `npm run dev`（`services/agent-eval/frontend`） |
| agent-eval API | 8000 | backend `.venv` + uvicorn（admin / admin123） |
| Atlas Agent Studio | 3000 | 在仓库根目录运行 `node src/server.js`（Windows 默认本地沙箱；会话目录 `.sessions/`） |
| 只读 Cypher 执行器 | 8004 | `node server.mjs`（`atlas-platform/services/telecom-cypher-service`） |
| 本体用例适配器 | 8005 | `node server.mjs`（`atlas-platform/services/ontology-eval-adapter`） |
| NL→Cypher 代理 | 8006 | `node server.mjs`（`atlas-platform/services/cypher-agent-service`） |
| PostgreSQL / Memurai | 5432 / 6379 | 见 `test-suite/integration/README.md` |

模型说明：运行期从本机 `~/.local/share/opencode/auth.json` 读取 `deepseek` / `alibaba-cn` 密钥（仓库中不包含任何 API Key）。当前 8006 与 `STUDIO-DEEPSEEK-JUDGE` 均指向 DeepSeek 直连（`https://api.deepseek.com`，`deepseek-flash`）。

## 安全与脱敏

- 仓库不含任何 API Key、`.env`、运行时数据库、沙箱会话、日志与模型密钥；
- 本体样例数据全部为脱敏合成数据（`T_CN_01` 租户样例）；
- Studio `.data/store.json` 未入库，仅导出不含密钥的工程资产包与知识库。

## 提交记录

- 本仓库根目录为 Atlas Agent Studio 改造版源码；`atlas-platform/` 子目录归档自优化工具、Agent 资产包、测试用例、设计文档与配套服务源码，统一随本仓库推送（`https://github.com/ThinkingCattle/atlas-agent-studio`）。

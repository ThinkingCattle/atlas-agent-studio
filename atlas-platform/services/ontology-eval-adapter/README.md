# Ontology Eval Adapter（本体用例引擎 HTTP 适配器，8005）

把仓库内 `test-suite/ontology-test-suite` 的 581 条可执行本体用例（生成器 + 确定性参考引擎）通过 HTTP 暴露给 agent-eval 批量评测。默认监听 `127.0.0.1:8005`。

- 本体：`agent-assets/source-zips/telecom_billing_ontology_neo4j.zip`（SHA-256 `bc34f5f8f108bb01f55b566f3be3c67e605a14d712aeffad5e9d2850fb1d0931`，12 域 / 120 实体 / 47 关系）。
- 中文实体名：`optimizer/atlas-optimizer-1.0/source/zh.txt`（120 项）。
- 套件源码：`test-suite/ontology-test-suite/src/`（fixtures、reference、ontology、engine 等）。
- **未修改 `test-suite/`、`optimizer/` 或 `agent-assets/` 任何文件**。

## 启动

```powershell
# 需要 Node.js 24
node server.mjs
# 或使用仓库运行脚本（后台运行 + PID/日志 + 健康检查）：
powershell -NoProfile -ExecutionPolicy Bypass -File ..\..\..\..\runtime\query\start-ontology.ps1
```

环境变量（均有仓库内默认值）：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `8005` | 监听端口 |
| `HOST` | `127.0.0.1` | 仅本机回环 |
| `ONTOLOGY_SUITE_ROOT` | `../../test-suite/ontology-test-suite` | 套件根目录（含 `src/`） |
| `ONTOLOGY_ZIP` | `../../agent-assets/source-zips/telecom_billing_ontology_neo4j.zip` | 本体 zip |
| `ZH_PATH` | `../../optimizer/atlas-optimizer-1.0/source/zh.txt` | 中文实体名表（120 项，必须与 manifest 实体数一致） |
| `ONTOLOGY_ENGINE_ROOT` | `../../optimizer/atlas-optimizer-1.0` | 参考引擎 `engine.mjs` 所在目录 |

## 为什么改了 import 方式（未改 test-suite）

旧适配器写死 `file:///D:/Atlas/Atlas-4.3/ontology-test-suite/src/*.mjs` 与 `D:/Atlas/...` 路径，本机不存在。

仓库内 `test-suite/ontology-test-suite/src/runner.mjs` 会 `import` `util.mjs` 按旧目录布局推导出的 `atlas-platform/Atlas-Optimizer-1.0/AtlasOptimizer/engine.mjs`（实际引擎在 `atlas-platform/optimizer/atlas-optimizer-1.0/engine.mjs`，且 `engine.mjs` 本身无外部依赖）。为避免修改 test-suite 且不复制/篡改套件，适配器：

1. 动态 `import` 仓库内 `ontology.mjs`、`fixtures.mjs`、`reference.mjs`，`loadOntology({zipPath, zhPath})` 显式传入仓库路径；
2. 直接加载真实 `optimizer/atlas-optimizer-1.0/engine.mjs`，按 `runner.engineAnswer` 完全相同的四步调用：`guard → plan(…, engine.defaults) → lookup → verify`；
3. 其余（`buildAllFixtures`、`normalizeResult`、`renderSentence`）与旧适配器一致。

这样 8005 的行为与原适配器契约一致，同时不依赖 `D:/Atlas` 旧路径。若上游套件将来修正 `util.mjs` 布局，可删掉适配器内的 `engineAnswer` 包装改回 `runner.mjs`。

## 接口

| 方法与路径 | 说明 |
| --- | --- |
| `GET /health` | 探活：`entities`（120）、`relations`（47）、`fixtures` 列表 |
| `GET /meta` | `fixtures`、`modes`、`source`、`sha256` |
| `POST /execute` | `{query, mode?="query", fixture?="clean"}`，返回 `{code,message,id,output,data,meta}` |

`modes`：`query`（图查询/守卫）、`catalog`（字段目录/实例目录）、`verify`（金额核对）。  
`fixtures`：`clean`、`hop-lab`、`amounts`、`alias-lab`、`broken`、`fanout`、`sparse`（7 个）。

`data` 是归一化后的引擎结果，如 `{status:"FOUND",target:"BillingAccount",keys:["BIL_112"],hop:1,relations:["OWNS_ACCOUNT"],proofs:[["REL_001"]],values:[["BIL_112","SUSPENDED",15.05,"CNY"]]}`；`output` 是渲染后的一句话，供直接展示/评测。非法 `mode` / `fixture` 返回 422 `INVALID_REQUEST`；引擎内部异常返回 500 `INTERNAL_ERROR`。

## 实测（2027-01-01）

`runtime/query/smoke-cypher.mjs` 覆盖 8005 的 8 项断言（health、meta、query/clean、1 跳 hop-lab、2 跳 hop-lab、隐私 DENY、金额 verify、catalog、非法入参），全部通过。本轮 lead 的 pilot 5/5、完整 297 条本体用例批跑以并发 8 调用本服务（结果见 lead 的批跑报告与 `atlas-platform/test-suite/integration/`）。示例：

| 请求 | 结果 |
| --- | --- |
| `{query:"客户 CUS_101 的客户",mode:"query",fixture:"clean"}` | `FOUND`，target=Customer，keys=[CUS_101] |
| `{query:"客户 CUS_115 的计费账户",mode:"query",fixture:"hop-lab"}` | `FOUND`，BIL_112，hop=1，relations=[OWNS_ACCOUNT]，evidence REL_001 |
| `{query:"账单 INV_116 的费用项",mode:"query",fixture:"hop-lab"}` | `FOUND`，CHA_118，hop=2，relations=[HAS_LINE,CONTAINS_CHARGE] |
| `{query:"客户 CUS_115 的联系人",mode:"query",fixture:"hop-lab"}` | `DENY`（隐私守卫，不读取样例） |
| `{query:"账单 INV_922 金额=100.00",mode:"verify",fixture:"amounts"}` | `MATCH`，INV_922，delta=0 |
| `{query:"Customer 的字段",mode:"catalog",fixture:"clean"}` | `SCHEMA`，key=customer_id，fieldsCount=20 |

## 已知限制

- 无 `/logs` 端点（旧适配器即没有；需要审计请用 agent-eval 侧记录或加日志）。
- 内存中一次性构建 7 个 fixture 与 120 实体，启动约 1–3 秒；只读，不修改 zip / 套件。
- 无鉴权、仅回环监听；`/execute` 只接受 `query/mode/fixture`，不接收外部租户参数。
- 结果与引擎/用例版本绑定（本轮 zip sha256 `bc34f5f8…`、581 条用例）；若替换 zip 或 `zh.txt` 数量不匹配，启动会失败或结果变化。
- 本服务与 8004（Cypher 仿真）、8006（真实 NL→Cypher）、8007（SQL 仿真）是并列的四个本地查询/评测服务，互不依赖；8005 不使用 8004/8007。

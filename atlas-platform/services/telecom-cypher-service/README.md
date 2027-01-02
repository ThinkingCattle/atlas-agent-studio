# Telecom Cypher 模拟查询服务

本地只读 Cypher 模拟执行服务，加载仓库内真实本体样例 `atlas-platform/agent-assets/ontology`（12 域、120 实体类型 / 360 节点、47 关系类型 / 94 条边；与 `agent-assets/source-zips/telecom_billing_ontology_neo4j.zip` 同源），提供与 agent-eval `CypherToolExecutor` 一致的 HTTP 契约，用于数据查询模拟与 GoldQuery 交叉取证。

> 历史版本默认读取 `D:/Atlas/telecom_billing_ontology_neo4j`（本机不存在）。现已改为仓库相对路径作为默认值，仍可用 `ONTOLOGY_ROOT` 覆盖。

## 启动

```powershell
# 需要 Node.js 24；默认加载仓库内 agent-assets/ontology
node server.mjs                                  # 默认 127.0.0.1:8004
# 或使用仓库运行脚本（后台运行 + PID/日志 + 健康检查）：
powershell -NoProfile -ExecutionPolicy Bypass -File ..\..\..\..\runtime\query\start-cypher.ps1
```

环境变量：`PORT`（默认 8004）、`HOST`（默认 127.0.0.1）、`ONTOLOGY_ROOT`（默认相对本目录的 `../../agent-assets/ontology`，即仓库内真实样例）。启动时若 `ONTOLOGY_ROOT/manifest.json` 不存在会直接退出并提示。

数据规模：`GET /health` 返回 `nodes=360, edges=94`；`GET /meta` 返回 120 个 `labels`、47 个 `relationship_types`、`dataset.source` 与 `source_kind`。

## 接口（契约 v0.1）

| 方法与路径 | 说明 |
| --- | --- |
| `GET /health` | 探活；返回节点/边数量 |
| `GET /meta` | 版本、只读标记、行数上限、labels 与 relationship_types |
| `POST /execute` | 执行只读 Cypher：`{query, params?, session_id?}` |
| `GET /logs?session_id=&since_seq=&limit=` | 查询执行日志（内存环形缓冲，最多 500 条） |

成功响应：`{"code":"OK","message":"success","data":{columns,rows,row_count,truncated,elapsed_ms,query_id}}`；写操作/非法语法返回 403/422 与 `QUERY_FORBIDDEN` / `QUERY_SYNTAX` / `PARAM_MISSING` 等错误码；支持 `params.__error=TIMEOUT|INTERNAL` 与 `MOCK_TIMEOUT` / `MOCK_INTERNAL_ERROR` 故障注入。

## 支持的 Cypher 子集

- `MATCH` 节点：`(var:Label {prop: value})`，标签/变量/属性可省略；
- 关系遍历：`-[r:TYPE]->`、`<-[r:TYPE]-`、`-[r:TYPE]-`，可多跳串联（如 `(a)-[:A]->(b)-[:B]->(c)`）；
- 多模式逗号连接、`WHERE`（`= <> != > >= < <=`、`AND/OR`、括号、`CONTAINS`、`STARTS WITH`、`ENDS WITH`、`IN [...]`、`IS [NOT] NULL`）；
- `RETURN [DISTINCT]` 属性/变量、`count(*)` / `count(x)` / `count(DISTINCT x)` / `collect(x)`、`AS` 别名、`ORDER BY ... [ASC|DESC]`、`LIMIT n`；
- `$param` 参数替换；最大查询 32 KiB，单次最多返回 200 行（超过时 `truncated=true`）；写操作关键字直接拒绝。

## 示例

```bash
curl -s http://127.0.0.1:8004/execute -H "Content-Type: application/json" -d '{
  "session_id":"demo",
  "query":"MATCH (c:Customer {customer_id:\"CUS_001\"})-[:OWNS_ACCOUNT]->(a:BillingAccount) RETURN a.billing_account_id AS account, a.status AS status"
}'
# => {"code":"OK","data":{"columns":["account","status"],"rows":[{"account":"BIL_001","status":"ACTIVE"}],...}}

curl -s http://127.0.0.1:8004/execute -H "Content-Type: application/json" -d '{
  "query":"MATCH (i:Invoice {invoice_id:\"INV_001\"})<-[:DISPUTES_INVOICE]-(d:DisputeCase)-[:HAS_ROOT_CAUSE]->(r:RootCauseTag) RETURN r.root_cause_tag_id AS root"
}'
# => root = ROO_001

curl -s http://127.0.0.1:8004/execute -H "Content-Type: application/json" -d '{
  "query":"MATCH (c:Customer {customer_id:$id}) RETURN c.customer_id AS id","params":{"id":"CUS_002"}
}'
# => id = CUS_002

curl -s http://127.0.0.1:8004/execute -H "Content-Type: application/json" -d '{
  "query":"MATCH (n) DETACH DELETE n"
}'
# => HTTP 403 {"code":"QUERY_FORBIDDEN",...}
```

## 已接入 agent-eval

- 数据源：`TELECOM-CYPHER-LOCAL`（id=1，`kind=CYPHER_TOOL`，`endpoint_url=http://127.0.0.1:8004`），探活通过（360 节点 / 94 边，`telecom-cypher-v1.0`）。
- 能力：`telecom.customer_billing_accounts`（id=1，`kind=CYPHER`，查询客户计费账户），参数 `customer_id`。

## 实测（2027-01-01，仓库内真实样例）

可重复测试脚本：`runtime/query/smoke-cypher.mjs`（同时覆盖 8005）与 `runtime/query/smoke-agent.mjs`（8006 真实模型链路）。已验证：

- 1 跳：`CUS_001 -[:OWNS_ACCOUNT]-> BIL_001`；
- 2 跳（反向再正向）：`INV_001 <-[:DISPUTES_INVOICE]- DIS_001 -[:HAS_ROOT_CAUSE]-> ROO_001`；
- 4 跳：`CUS_001 → BIL_001 → INV_001 → REC_001 → DUN_001`；
- 参数化 `$id=CUS_002` → `PENDING / ENTERPRISE`；缺参 → 422 `PARAM_MISSING`；
- 中文条件 `name CONTAINS '示例' AND category='ENTERPRISE'` → `CUS_002`；
- 聚合 `count(*)` → `PENDING` 账单 1 条；
- 写操作 `DETACH DELETE`、`SET` → 403 `QUERY_FORBIDDEN`；
- 语法错误 → 422 `QUERY_SYNTAX`；故障注入 `params.__error=TIMEOUT` → 504 `TIMEOUT`；
- `/logs` 按 `session_id` 记录成功/拒绝日志。

详细结果见 `reports/query-services.md`。注意本服务是**自有 Cypher 子集解析器**，不是 Neo4j：不支持 `OPTIONAL MATCH`、`WITH`、`UNWIND`、`CALL`、`EXISTS` 子查询等；`(a)-[:R]-(b)` 无向关系、`count(DISTINCT x)`、`collect`、`ORDER BY`、`LIMIT`、`CONTAINS/STARTS WITH/ENDS WITH/IN/IS NULL` 等按上方子集说明。若需要完整 Cypher 语义请接真实 Neo4j；本地仿真与 SQL 仿真（8007 `sql-simulator`）互补。

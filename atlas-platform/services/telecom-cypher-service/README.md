# Telecom Cypher 模拟查询服务

本地只读 Cypher 模拟执行服务，加载 `D:\Atlas\telecom_billing_ontology_neo4j` 的样例图数据（12 域、120 实体类型 / 360 节点、47 关系类型 / 94 条边），提供与 agent-eval `CypherToolExecutor` 一致的 HTTP 契约，用于数据查询模拟与 GoldQuery 交叉取证。

## 启动

```powershell
node server.mjs                                  # 默认 127.0.0.1:8004
# 或使用随包 Node：
& "D:\Atlas\Atlas-Optimizer-1.0\AtlasOptimizer\runtime\node.exe" server.mjs
```

环境变量：`PORT`（默认 8004）、`HOST`（默认 127.0.0.1）、`ONTOLOGY_ROOT`（默认 `D:/Atlas/telecom_billing_ontology_neo4j`）。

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

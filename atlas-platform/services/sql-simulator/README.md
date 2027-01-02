# Telecom SQL 仿真服务（sql-simulator）

本地**只读 SQL 仿真**服务，默认监听 `127.0.0.1:8007`。使用 Node.js 24 内置 `node:sqlite`（`DatabaseSync`）在内存中真实执行 SQLite SQL；数据来自仓库内 telecom 本体样例 `atlas-platform/agent-assets/ontology`（12 域、120 实体 / 47 关系、360 节点 / 94 边），**不修改本体与设计包**。

HTTP 契约与 8004 `telecom-cypher-service` 对齐（`/health`、`/meta`、`/execute`、`/logs`），便于把只读图查询与只读 SQL 查询放在同一套测试/工具协议下。

> 定位：这是独立 SQLite 仿真，不是 `design-package/Hybrid-Billing` 的 DuckDB + LadybugDB 混合运行时的替代。关系见文末「与 Hybrid-Billing 的关系」。

## 启动

```powershell
# 需要 Node.js 24（node:sqlite 为内置模块，无 npm 依赖）
node server.mjs
# 或使用随包/本机 Node：
& "C:\Users\WIN\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe" server.mjs
# 或使用仓库运行脚本（含健康检查、PID/日志）：
powershell -NoProfile -ExecutionPolicy Bypass -File ..\..\..\..\runtime\query\start-sql.ps1
```

环境变量：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `8007` | 监听端口 |
| `HOST` | `127.0.0.1` | 仅本机回环 |
| `ONTOLOGY_ROOT` | `../../agent-assets/ontology`（相对本目录） | 含 `manifest.json`、`ontology/`、`test_data/` 的目录 |

启动时若找不到 `manifest.json` 或数据装载失败会直接退出并打印原因。

## 接口

| 方法与路径 | 说明 |
| --- | --- |
| `GET /health` | 探活；返回 `dialect`、`tables`、`nodes`、`edges`、`read_only` |
| `GET /meta` | 版本、只读标记、行数上限、167 张表及列清单、命名约定、数据集规模、Hybrid-Billing 参考信息 |
| `POST /execute` | 执行只读 SQL：`{query, params?, session_id?, max_rows?, timeout_ms?}` |
| `GET /logs?session_id=&since_seq=&limit=` | 查询执行日志（内存环形缓冲，最多 500 条） |

成功响应（与 8004 同构）：

```json
{
  "code": "OK",
  "message": "success",
  "sentence": "查询成功，共返回 1 行：...。",
  "data": {
    "columns": ["customer_id", "billing_account_id"],
    "rows": [{ "customer_id": "CUS_001", "billing_account_id": "BIL_001" }],
    "row_count": 1,
    "truncated": false,
    "elapsed_ms": 1,
    "query_id": "q-xxxxxxxxxx",
    "executor_version": "telecom-sql-v1.0"
  }
}
```

错误响应 `{"code": "...", "message": "..."}`：

| HTTP | code | 触发场景 |
| --- | --- | --- |
| 403 | `QUERY_FORBIDDEN` | 写操作 / DDL / `PRAGMA` / `ATTACH`、`WITH ... DELETE`、危险函数、`RECURSIVE` 递归 CTE |
| 422 | `QUERY_SYNTAX` | SQLite 语法/解析错误、多语句、缺表缺列、JOIN 过多、`?NNN` 占位符 |
| 422 | `PARAM_MISSING` | 缺少命名参数（`:name` / `$name` / `@name`）或位置参数 `?` |
| 422 | `INVALID_REQUEST` | 空/超长 query（>32 KiB）、非对象 body、非法 JSON |
| 504 | `TIMEOUT` | 故障注入：`params.__error="TIMEOUT"` 或 query 含 `MOCK_TIMEOUT` |
| 502 | `INTERNAL_ERROR` | 故障注入：`params.__error="INTERNAL"` 或 query 含 `MOCK_INTERNAL_ERROR` |
| 413 | `INVALID_REQUEST` | body 超过 200 KB |

### 参数

- **命名参数**：SQL 写 `:id`、`$id` 或 `@id`，`params` 传对象（`{ "id": "CUS_001" }`，也接受带前缀的 `{ "$id": ... }`）。
- **位置参数**：SQL 写 `?`，`params` 传数组（`["INV_001"]`）。
- 占位符在字符串/注释/引号标识符内不会被识别；服务端统一改写为 `?` 并按出现顺序绑定，参数值始终作为数据绑定，不拼接进 SQL。
- 缺少参数返回 422 `PARAM_MISSING`；多余参数忽略。

## 数据表（本体样例 -> SQL）

| 对象 | 表名规则 | 示例 |
| --- | --- | --- |
| 120 个实体（每个 `Label` 一张表） | `snake_case(Label)` | `Customer` → `customer`；`BillingAccount` → `billing_account`；`APNOrSliceContext` → `apn_or_slice_context` |
| 47 个关系（每个 `TYPE` 一张表） | `rel_<snake_case(TYPE)>` | `OWNS_ACCOUNT` → `rel_owns_account`；`HAS_ROOT_CAUSE` → `rel_has_root_cause` |

- 实体表列 = 本体定义的全部属性（20 列），首列 `*_id` 为主键。
- 关系表列 = `rel_id`（主键）、`source_id`、`target_id`、`source_label`、`target_label`，再加该关系的属性（`eff_date`、`exp_date`、`status`、`weight` 等）；`source_id` / `target_id` 上建索引。
- 实体表与关系表共 **167** 张；`/meta` 的 `tables`、`entity_tables`、`relation_tables`、`columns`、`table_meta` 给出完整清单。
- 类型按「本体定义 + 实际样例值」推导：`STRING/ENUM/DATETIME` → `TEXT`，`DECIMAL` → `REAL`，`BOOL` → `INTEGER`（0/1）。特例：本体里 `version_no` 定义为 `INTEGER`，但样例值实际是业务编号字符串（如 `NO-CUS-2026-0001`），本服务以真实数据为准声明 `TEXT`，避免丢值。
- 数据规模：360 节点行 + 94 关系行；样例是脱敏合成数据（租户 `T_CN_01`）。
- 这是把本体样例**全量关系化**（120 实体全部可 SQL 查询），不做图/列存分流；也不含 Hybrid-Billing 的 250 种关系和 33,287 条 facts。

### 已验证 SQL 示例（均来自 `runtime/query/smoke-sql.mjs`）

```sql
-- 1 跳：客户 -> 计费账户（命名参数）
SELECT c.customer_id, c.name, a.billing_account_id, a.status
FROM customer c
JOIN rel_owns_account r ON r.source_id = c.customer_id
JOIN billing_account a ON a.billing_account_id = r.target_id
WHERE c.customer_id = :id;
-- params {"id":"CUS_001"} => CUS_001 / BIL_001 / ACTIVE

-- 3 表 JOIN：账单 <- 争议 -> 根因（位置参数）
SELECT i.invoice_id, d.dispute_case_id, r.root_cause_tag_id
FROM invoice i
JOIN rel_disputes_invoice di ON di.target_id = i.invoice_id
JOIN dispute_case d ON d.dispute_case_id = di.source_id
JOIN rel_has_root_cause hrc ON hrc.source_id = d.dispute_case_id
JOIN root_cause_tag r ON r.root_cause_tag_id = hrc.target_id
WHERE i.invoice_id = ?;
-- params ["INV_001"] => INV_001 / DIS_001 / ROO_001

-- 4 跳：客户 -> 账户 -> 账单 -> 应收 -> 催收
SELECT c.customer_id, a.billing_account_id, i.invoice_id,
       r.receivable_item_id, d.dunning_case_id
FROM customer c
JOIN rel_owns_account oa ON oa.source_id = c.customer_id
JOIN billing_account a ON a.billing_account_id = oa.target_id
JOIN rel_has_invoice hi ON hi.source_id = a.billing_account_id
JOIN invoice i ON i.invoice_id = hi.target_id
JOIN rel_generates_receivable gr ON gr.source_id = i.invoice_id
JOIN receivable_item r ON r.receivable_item_id = gr.target_id
JOIN rel_triggers_dunning td ON td.source_id = r.receivable_item_id
JOIN dunning_case d ON d.dunning_case_id = td.target_id
WHERE c.customer_id = :id;
-- params {"id":"CUS_001"} => CUS_001 / BIL_001 / INV_001 / REC_001 / DUN_001

-- 中文业务条件
SELECT customer_id, name, status, category FROM customer
WHERE name LIKE '%示例%' AND status = 'PENDING' ORDER BY customer_id;
-- => CUS_002 / Customer_示例_2 / PENDING / ENTERPRISE

-- 聚合 / CTE
SELECT status, COUNT(*) AS n, ROUND(SUM(amount), 2) AS total
FROM invoice GROUP BY status ORDER BY status;
-- ACTIVE 1 29.5; PENDING 1 59; SUSPENDED 1 88.5
WITH pending AS (SELECT * FROM invoice WHERE status = 'PENDING')
SELECT invoice_id, amount FROM pending;   -- => INV_002 / 59
```

## 只读与安全

三重防线，任何一层都足以拒绝写入：

1. **SQLite 内核**：装载完成后执行 `PRAGMA query_only = ON`，写语句报 `attempt to write a readonly database`。
2. **Authorizer**：`db.setAuthorizer` 仅放行 `SQLITE_SELECT / SQLITE_READ / SQLITE_FUNCTION / SQLITE_RECURSIVE`；写、DDL、`PRAGMA`、`ATTACH/DETACH`、事务等一律 `SQLITE_DENY`；并拒绝 `load_extension`、`readfile`、`writefile`、`edit`、`randomblob`、`zeroblob` 等函数。
3. **词法校验**：剥离字符串/注释/引号标识符后，要求以 `SELECT` 或 `WITH` 开头、只允许一条语句（仅允许结尾分号）、拒绝 `INSERT/UPDATE/DELETE/REPLACE/CREATE/DROP/ALTER/ATTACH/PRAGMA/VACUUM/BEGIN/COMMIT/ROLLBACK/...`、`RECURSIVE` 与危险函数、`INTO`。

其它限制：

- 单次最多返回 200 行（`max_rows` 可再调小）；超过时 `truncated=true`。SQL 未加 `LIMIT` 时仍只返回前 `max_rows` 行，但 SQLite 会先算出全部结果（本数据集非常小）。
- 单条 query ≤ 32 KiB；JOIN 数 ≤ 12；拒绝递归 CTE 与 `?NNN` 占位符。
- **硬超时不强制**：`timeout_ms` 仅作契约兼容与故障注入；`node:sqlite` 未暴露进度回调/中断接口。因数据集仅 454 行且禁用了递归 CTE，正常查询为毫秒级；`/meta` 中 `timeout_enforced: false` 如实标注。
- 只读数据来自仓库样例文件，内存数据库每次启动重新构建（约 0.2–0.5 秒），不写任何数据库文件。
- 服务无鉴权、仅监听回环地址，定位本地仿真/测试，不是生产数据库网关；日志包含 query 与 params，注意不要写入真实敏感数据。
- 不支持 `EXPLAIN`、`VALUES` 独立语句；`SELECT` 结果的重复列名请用 `AS` 起别名（SQLite 行对象按列名去重）。

## 与 Hybrid-Billing 的关系（只读参考，未改设计包）

`design-package/Hybrid-Billing`（3.1）是更大规模的**图 + 列存**设计：120 实体、250 关系，97 个图实体（LadybugDB）与 23 个列存实体（DuckDB），33,287 条 facts、56,555 条关系实例，按租户/账期/授权范围裁剪，7 个参数化 SQL 模板使用 `g_`（图实体 SQL 投影）与 `c_`（列存）逻辑视图和位置参数 `?`，并配有 3420/3421 的本机只读服务。

本 8007 服务与它的关系：

- **同源语义**：都基于 telecom 12 域、120 实体的本体语义；实体主键与关系方向/端点与 `agent-assets/ontology` 一致。
- **范围不同**：8007 只加载 360 节点/94 边样例，把 120 实体 + 47 关系全部以 SQL 表暴露，用于只读 SQL 执行器契约、参数化、只读拒绝、日志/元数据的可重复验证；不加载 Hybrid-Billing 的 `facts.jsonl` / `edges.jsonl`，不实现 250 种关系、图/列存路由、混查 SQL、租户与人员授权。
- **契约不同**：8007 的 `/execute` 使用 `{query, params}` 与 `data.columns/rows` 结果封装，命名参数/数组位置参数均可；Hybrid-Billing 的 `/billing` 是带 Bearer 令牌、策略指纹、`role/subject/tenant/policy/snapshot` 校验的受信网关。8007 不是它的替代，也不应被当作 Hybrid-Billing 运行时的健康检查目标。
- **数据命名**：Hybrid-Billing 使用 `g_`/`c_` 视图名与整数分金额；8007 使用 `snake_case` 实体表与 `rel_` 关系表、金额为 `REAL` 元。若后续要把 8007 的结果与 Hybrid-Billing 对照，需要按 `design-package/Hybrid-Billing/docs/table-map.json` 做视图/字段映射，不能直接混用表名。
- 未修改 `design-package/Hybrid-Billing` 任何文件；未复用其 `node_modules` 或数据。

`/meta` 的 `hybrid_billing_reference` 字段记录了上述规模对照，便于调用方识别两者边界。

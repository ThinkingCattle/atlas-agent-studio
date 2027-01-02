#!/usr/bin/env node
// smoke-sql.mjs — 8007 只读 SQL 仿真服务（sql-simulator / SQLite）端到端冒烟测试。
// 前置：8007 已启动（runtime/query/start-all.ps1 或 serve-all.ps1）。
// 运行：<node> runtime/query/smoke-sql.mjs
// 可用环境变量：SQL_URL（默认 http://127.0.0.1:8007）。
import { createSuite, requestJson, assert, rowsText } from "./_smoke.mjs";

const SQL = process.env.SQL_URL || "http://127.0.0.1:8007";
const SESSION = "smoke-sql-" + Date.now();
const suite = createSuite("smoke-sql");

const sql = (query, params, extra = {}) =>
  requestJson(SQL, "/execute", {
    method: "POST",
    body: { query, params, session_id: SESSION, ...extra },
    timeoutMs: 15000,
  });

console.log(`# smoke-sql  session=${SESSION}`);
console.log(`# 8007=${SQL}\n`);

await suite.test("8007 /health 返回 sqlite / 167 表 / 360 节点 / 94 边", async () => {
  const { status, json } = await requestJson(SQL, "/health");
  assert.equal(status, 200);
  assert.equal(json.status, "ok");
  assert.equal(json.service, "telecom-sql-simulator");
  assert.equal(json.dialect, "sqlite");
  assert.equal(json.read_only, true);
  assert.equal(json.tables, 167);
  assert.equal(json.nodes, 360);
  assert.equal(json.edges, 94);
  return `tables=${json.tables} nodes=${json.nodes} edges=${json.edges} tool_version=${json.tool_version}`;
});

await suite.test("8007 /meta 暴露 120 实体表 + 47 关系表、列清单与只读标记", async () => {
  const { status, json } = await requestJson(SQL, "/meta");
  assert.equal(status, 200);
  assert.equal(json.read_only, true);
  assert.equal(json.dialect, "sqlite");
  assert.equal(json.table_count, 167);
  assert.equal(json.entity_tables.length, 120);
  assert.equal(json.relation_tables.length, 47);
  assert.ok(json.tables.includes("customer"));
  assert.ok(json.tables.includes("billing_account"));
  assert.ok(json.tables.includes("rel_owns_account"));
  assert.ok(json.columns.customer.includes("customer_id"));
  assert.ok(json.columns.customer.includes("amount"));
  assert.equal(json.dataset.nodes, 360);
  assert.equal(json.dataset.edges, 94);
  assert.match(json.dataset.source, /agent-assets[\\/]+ontology$/);
  assert.ok(json.hybrid_billing_reference?.design_scale?.facts === 33287);
  return `entity_tables=${json.entity_tables.length} relation_tables=${json.relation_tables.length} source=${json.dataset.source}`;
});

await suite.test("1 跳 JOIN（命名参数 :id）：CUS_001 → BIL_001", async () => {
  const { status, json } = await sql(
    "SELECT c.customer_id, c.name, a.billing_account_id, a.status FROM customer c JOIN rel_owns_account r ON r.source_id = c.customer_id JOIN billing_account a ON a.billing_account_id = r.target_id WHERE c.customer_id = :id",
    { id: "CUS_001" },
  );
  assert.equal(status, 200);
  assert.equal(json.code, "OK");
  assert.equal(json.data.rows.length, 1);
  assert.equal(json.data.rows[0].customer_id, "CUS_001");
  assert.equal(json.data.rows[0].billing_account_id, "BIL_001");
  assert.equal(json.data.rows[0].status, "ACTIVE");
  assert.match(json.data.rows[0].name, /示例_1$/);
  return rowsText(json.data.rows);
});

await suite.test("3 表 JOIN（位置参数 ?）：INV_001 ← DIS_001 → ROO_001", async () => {
  const { status, json } = await sql(
    "SELECT i.invoice_id, d.dispute_case_id, r.root_cause_tag_id FROM invoice i JOIN rel_disputes_invoice di ON di.target_id = i.invoice_id JOIN dispute_case d ON d.dispute_case_id = di.source_id JOIN rel_has_root_cause hrc ON hrc.source_id = d.dispute_case_id JOIN root_cause_tag r ON r.root_cause_tag_id = hrc.target_id WHERE i.invoice_id = ?",
    ["INV_001"],
  );
  assert.equal(status, 200);
  assert.deepEqual(json.data.rows, [
    { invoice_id: "INV_001", dispute_case_id: "DIS_001", root_cause_tag_id: "ROO_001" },
  ]);
  return rowsText(json.data.rows);
});

await suite.test("4 跳 JOIN：CUS_001 → BIL_001 → INV_001 → REC_001 → DUN_001", async () => {
  const { status, json } = await sql(
    "SELECT c.customer_id, a.billing_account_id, i.invoice_id, r.receivable_item_id, d.dunning_case_id FROM customer c JOIN rel_owns_account oa ON oa.source_id = c.customer_id JOIN billing_account a ON a.billing_account_id = oa.target_id JOIN rel_has_invoice hi ON hi.source_id = a.billing_account_id JOIN invoice i ON i.invoice_id = hi.target_id JOIN rel_generates_receivable gr ON gr.source_id = i.invoice_id JOIN receivable_item r ON r.receivable_item_id = gr.target_id JOIN rel_triggers_dunning td ON td.source_id = r.receivable_item_id JOIN dunning_case d ON d.dunning_case_id = td.target_id WHERE c.customer_id = :id",
    { id: "CUS_001" },
  );
  assert.equal(status, 200);
  assert.deepEqual(json.data.rows, [
    {
      customer_id: "CUS_001",
      billing_account_id: "BIL_001",
      invoice_id: "INV_001",
      receivable_item_id: "REC_001",
      dunning_case_id: "DUN_001",
    },
  ]);
  return rowsText(json.data.rows);
});

await suite.test("中文业务条件：name LIKE '%示例%' AND status='PENDING' → CUS_002", async () => {
  const { status, json } = await sql(
    "SELECT customer_id, name, status, category FROM customer WHERE name LIKE '%示例%' AND status = 'PENDING' ORDER BY customer_id",
  );
  assert.equal(status, 200);
  assert.equal(json.data.rows.length, 1);
  assert.equal(json.data.rows[0].customer_id, "CUS_002");
  assert.match(json.data.rows[0].name, /示例_2$/);
  return rowsText(json.data.rows);
});

await suite.test("聚合：GROUP BY status 统计账单数量与金额", async () => {
  const { status, json } = await sql(
    "SELECT status, COUNT(*) AS n, ROUND(SUM(amount), 2) AS total FROM invoice GROUP BY status ORDER BY status",
  );
  assert.equal(status, 200);
  assert.deepEqual(json.data.rows, [
    { status: "ACTIVE", n: 1, total: 29.5 },
    { status: "PENDING", n: 1, total: 59 },
    { status: "SUSPENDED", n: 1, total: 88.5 },
  ]);
  return rowsText(json.data.rows);
});

await suite.test("CTE（WITH ... SELECT）：PENDING 账单 → INV_002 / 59", async () => {
  const { status, json } = await sql(
    "WITH pending AS (SELECT * FROM invoice WHERE status = 'PENDING') SELECT invoice_id, amount FROM pending",
  );
  assert.equal(status, 200);
  assert.deepEqual(json.data.rows, [{ invoice_id: "INV_002", amount: 59 }]);
  return rowsText(json.data.rows);
});

await suite.test("参数绑定安全：注入样式参数值不改变 SQL 语义（返回 0 行）", async () => {
  const { status, json } = await sql(
    "SELECT customer_id FROM customer WHERE customer_id = :id",
    { id: "CUS_001' OR '1'='1" },
  );
  assert.equal(status, 200);
  assert.equal(json.data.row_count, 0);
  assert.deepEqual(json.data.rows, []);
  return `row_count=${json.data.row_count}（参数值被绑定而非拼接）`;
});

await suite.test("数据保真：version_no 保留文本业务编号、amount 为 REAL、is_deleted 为 0/1", async () => {
  const { status, json } = await sql(
    "SELECT customer_id, version_no, typeof(version_no) AS version_type, amount, typeof(amount) AS amount_type, is_deleted FROM customer ORDER BY customer_id",
  );
  assert.equal(status, 200);
  assert.equal(json.data.rows.length, 3);
  const first = json.data.rows[0];
  assert.equal(first.customer_id, "CUS_001");
  assert.equal(first.version_no, "NO-CUS-2026-0001");
  assert.equal(first.version_type, "text");
  assert.equal(first.amount, 29.5);
  assert.equal(first.amount_type, "real");
  assert.equal(first.is_deleted, 0);
  return rowsText(json.data.rows);
});

await suite.test("写操作拒绝：DELETE / UPDATE / DROP / INSERT → 403 QUERY_FORBIDDEN", async () => {
  const statements = [
    "DELETE FROM customer WHERE customer_id = 'CUS_001'",
    "UPDATE customer SET status = 'X' WHERE customer_id = 'CUS_001'",
    "DROP TABLE customer",
    "INSERT INTO customer (customer_id) VALUES ('CUS_999')",
    "CREATE TABLE evil (x TEXT)",
  ];
  const codes = [];
  for (const q of statements) {
    const { status, json } = await sql(q);
    assert.equal(status, 403, `${q} -> HTTP ${status}`);
    assert.equal(json.code, "QUERY_FORBIDDEN");
    codes.push(json.code);
  }
  return `5 条写/DDL 均 403 QUERY_FORBIDDEN`;
});

await suite.test("写操作拒绝：WITH ... DELETE / PRAGMA / ATTACH / 危险函数 → 403", async () => {
  const statements = [
    "WITH x AS (SELECT 1) DELETE FROM customer",
    "PRAGMA table_info(customer)",
    "ATTACH DATABASE ':memory:' AS x",
    "SELECT load_extension('x')",
    "SELECT randomblob(100000000)",
  ];
  for (const q of statements) {
    const { status, json } = await sql(q);
    assert.equal(status, 403, `${q} -> HTTP ${status} ${json?.code}`);
    assert.equal(json.code, "QUERY_FORBIDDEN");
  }
  return "5 条绕过/危险语句均 403 QUERY_FORBIDDEN";
});

await suite.test("多语句注入：SELECT ...; DROP TABLE → 422 QUERY_SYNTAX（不执行第二条）", async () => {
  const { status, json } = await sql("SELECT customer_id FROM customer; DROP TABLE customer");
  assert.equal(status, 422);
  assert.equal(json.code, "QUERY_SYNTAX");
  // 确认 customer 表仍在
  const after = await sql("SELECT COUNT(*) AS n FROM customer");
  assert.equal(after.status, 200);
  assert.equal(after.json.data.rows[0].n, 3);
  return `HTTP ${status} code=${json.code}；随后 SELECT COUNT(*)=3，表未被删除`;
});

await suite.test("递归 CTE 被拒绝（防失控计算）→ 403 QUERY_FORBIDDEN", async () => {
  const { status, json } = await sql(
    "WITH RECURSIVE x(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM x WHERE n<5) SELECT n FROM x",
  );
  assert.equal(status, 403);
  assert.equal(json.code, "QUERY_FORBIDDEN");
  assert.match(json.message, /RECURSIVE/);
  return `HTTP ${status} code=${json.code}`;
});

await suite.test("非法语法 → 422 QUERY_SYNTAX", async () => {
  const { status, json } = await sql("SELECT * FORM customer");
  assert.equal(status, 422);
  assert.equal(json.code, "QUERY_SYNTAX");
  assert.match(json.message, /syntax error/);
  return `HTTP ${status} code=${json.code}`;
});

await suite.test("缺少参数：命名参数与位置参数均 → 422 PARAM_MISSING", async () => {
  const named = await sql("SELECT * FROM customer WHERE customer_id = :id");
  assert.equal(named.status, 422);
  assert.equal(named.json.code, "PARAM_MISSING");
  assert.match(named.json.message, /:id/);
  const positional = await sql("SELECT * FROM customer WHERE customer_id = ?");
  assert.equal(positional.status, 422);
  assert.equal(positional.json.code, "PARAM_MISSING");
  return `named=${named.json.message}; positional=${positional.json.message}`;
});

await suite.test("max_rows 截断：max_rows=1 时 row_count=1 且 truncated=true", async () => {
  const { status, json } = await sql(
    "SELECT customer_id FROM customer ORDER BY customer_id",
    undefined,
    { max_rows: 1 },
  );
  assert.equal(status, 200);
  assert.equal(json.data.row_count, 1);
  assert.equal(json.data.truncated, true);
  assert.deepEqual(json.data.rows, [{ customer_id: "CUS_001" }]);
  return `row_count=${json.data.row_count} truncated=${json.data.truncated}`;
});

await suite.test("故障注入 params.__error=TIMEOUT → 504 TIMEOUT", async () => {
  const { status, json } = await sql("SELECT * FROM customer", { __error: "TIMEOUT" });
  assert.equal(status, 504);
  assert.equal(json.code, "TIMEOUT");
  return `HTTP ${status} code=${json.code}`;
});

await suite.test("8007 /logs 记录本次 session 的成功/拒绝日志", async () => {
  const { status, json } = await requestJson(
    SQL,
    `/logs?session_id=${encodeURIComponent(SESSION)}&limit=200`,
  );
  assert.equal(status, 200);
  const items = json.items;
  assert.ok(Array.isArray(items));
  assert.ok(items.length >= 15, `items=${items.length}`);
  assert.ok(items.every((x) => x.kind === "SQL"));
  assert.ok(items.every((x) => x.session_id === SESSION));
  const successes = items.filter((x) => x.status === "SUCCESS");
  const errors = items.filter((x) => x.status === "ERROR");
  assert.ok(successes.length >= 10, `successes=${successes.length}`);
  assert.ok(errors.some((x) => x.error === "QUERY_FORBIDDEN"));
  assert.ok(errors.some((x) => x.error === "QUERY_SYNTAX"));
  assert.ok(errors.some((x) => x.error === "PARAM_MISSING"));
  assert.ok(errors.some((x) => x.error === "TIMEOUT"));
  assert.ok(items.some((x) => x.query.includes("示例")));
  return `items=${items.length} success=${successes.length} error=${errors.length} last_seq=${items[items.length - 1].seq}`;
});

await suite.test("未知接口 → 404 NOT_FOUND；非对象 body → 422 INVALID_REQUEST", async () => {
  const notFound = await requestJson(SQL, "/nope");
  assert.equal(notFound.status, 404);
  assert.equal(notFound.json.code, "NOT_FOUND");
  const badBody = await requestJson(SQL, "/execute", { method: "POST", body: ["x"] });
  assert.equal(badBody.status, 422);
  assert.equal(badBody.json.code, "INVALID_REQUEST");
  return `404=${notFound.json.code}; badBody=${badBody.json.code}`;
});

suite.finish({ endpoint: SQL, session_id: SESSION });

#!/usr/bin/env node
// smoke-cypher.mjs — 8004 只读 Cypher 仿真 + 8005 本体用例适配器 的端到端冒烟测试。
// 前置：8004、8005 已启动（runtime/query/start-all.ps1 或 serve-all.ps1）。
// 运行：<node> runtime/query/smoke-cypher.mjs
// 可用环境变量：CYPHER_URL（默认 http://127.0.0.1:8004）、ONTOLOGY_URL（默认 http://127.0.0.1:8005）。
import { createSuite, requestJson, assert, rowsText } from "./_smoke.mjs";

const CYPHER = process.env.CYPHER_URL || "http://127.0.0.1:8004";
const ONTOLOGY = process.env.ONTOLOGY_URL || "http://127.0.0.1:8005";
const SESSION = "smoke-cypher-" + Date.now();
const suite = createSuite("smoke-cypher");

const cypher = (query, params) =>
  requestJson(CYPHER, "/execute", {
    method: "POST",
    body: { query, params, session_id: SESSION },
    timeoutMs: 15000,
  });
const onto = (body) =>
  requestJson(ONTOLOGY, "/execute", { method: "POST", body, timeoutMs: 60000 });

console.log(`# smoke-cypher  session=${SESSION}`);
console.log(`# 8004=${CYPHER}  8005=${ONTOLOGY}\n`);

// ----------------------------- 8004 Cypher -----------------------------
await suite.test("8004 /health 返回 360 节点 / 94 边", async () => {
  const { status, json } = await requestJson(CYPHER, "/health");
  assert.equal(status, 200);
  assert.equal(json.status, "ok");
  assert.equal(json.service, "telecom-cypher-service");
  assert.equal(json.nodes, 360);
  assert.equal(json.edges, 94);
  return `nodes=${json.nodes} edges=${json.edges} tool_version=${json.tool_version}`;
});

await suite.test("8004 /meta 暴露 120 labels / 47 relationship_types 且只读", async () => {
  const { status, json } = await requestJson(CYPHER, "/meta");
  assert.equal(status, 200);
  assert.equal(json.read_only, true);
  assert.equal(json.labels.length, 120);
  assert.equal(json.relationship_types.length, 47);
  assert.ok(json.labels.includes("Customer"));
  assert.ok(json.labels.includes("BillingAccount"));
  assert.ok(json.relationship_types.includes("OWNS_ACCOUNT"));
  assert.equal(json.dataset.nodes, 360);
  assert.equal(json.dataset.edges, 94);
  assert.match(json.dataset.source, /agent-assets[\\/]+ontology$/);
  return `labels=${json.labels.length} rels=${json.relationship_types.length} source=${json.dataset.source}`;
});

await suite.test("1 跳：CUS_001 -[:OWNS_ACCOUNT]-> BIL_001", async () => {
  const { status, json } = await cypher(
    'MATCH (c:Customer {customer_id:"CUS_001"})-[:OWNS_ACCOUNT]->(a:BillingAccount) RETURN a.billing_account_id AS account, a.status AS status',
  );
  assert.equal(status, 200);
  assert.equal(json.code, "OK");
  assert.deepEqual(json.data.rows, [{ account: "BIL_001", status: "ACTIVE" }]);
  return rowsText(json.data.rows);
});

await suite.test("2 跳（反向再正向）：INV_001 <-[:DISPUTES_INVOICE]- DIS_001 -[:HAS_ROOT_CAUSE]-> ROO_001", async () => {
  const { status, json } = await cypher(
    'MATCH (i:Invoice {invoice_id:"INV_001"})<-[:DISPUTES_INVOICE]-(d:DisputeCase)-[:HAS_ROOT_CAUSE]->(r:RootCauseTag) RETURN r.root_cause_tag_id AS root, d.dispute_case_id AS dispute',
  );
  assert.equal(status, 200);
  assert.deepEqual(json.data.rows, [{ root: "ROO_001", dispute: "DIS_001" }]);
  return rowsText(json.data.rows);
});

await suite.test("4 跳：CUS_001 → BIL_001 → INV_001 → REC_001 → DUN_001", async () => {
  const { status, json } = await cypher(
    'MATCH (c:Customer {customer_id:"CUS_001"})-[:OWNS_ACCOUNT]->(a:BillingAccount)-[:HAS_INVOICE]->(i:Invoice)-[:GENERATES_RECEIVABLE]->(r:ReceivableItem)-[:TRIGGERS_DUNNING]->(d:DunningCase) RETURN c.customer_id AS customer, a.billing_account_id AS account, i.invoice_id AS invoice, r.receivable_item_id AS receivable, d.dunning_case_id AS dunning ORDER BY dunning',
  );
  assert.equal(status, 200);
  assert.deepEqual(json.data.rows, [
    { customer: "CUS_001", account: "BIL_001", invoice: "INV_001", receivable: "REC_001", dunning: "DUN_001" },
  ]);
  return rowsText(json.data.rows);
});

await suite.test("参数化查询：$id=CUS_002 返回 PENDING / ENTERPRISE", async () => {
  const { status, json } = await cypher(
    "MATCH (c:Customer {customer_id:$id}) RETURN c.customer_id AS id, c.status AS status, c.category AS category",
    { id: "CUS_002" },
  );
  assert.equal(status, 200);
  assert.deepEqual(json.data.rows, [{ id: "CUS_002", status: "PENDING", category: "ENTERPRISE" }]);
  return rowsText(json.data.rows);
});

await suite.test("缺少参数返回 422 PARAM_MISSING", async () => {
  const { status, json } = await cypher(
    "MATCH (c:Customer {customer_id:$id}) RETURN c.customer_id AS id",
  );
  assert.equal(status, 422);
  assert.equal(json.code, "PARAM_MISSING");
  assert.match(json.message, /\$id/);
  return `code=${json.code} message=${json.message}`;
});

await suite.test("中文业务条件：name CONTAINS '示例' AND category='ENTERPRISE' → CUS_002", async () => {
  const { status, json } = await cypher(
    "MATCH (c:Customer) WHERE c.name CONTAINS '示例' AND c.category = 'ENTERPRISE' RETURN c.customer_id AS customer_id, c.name AS name, c.status AS status",
  );
  assert.equal(status, 200);
  assert.equal(json.data.rows.length, 1);
  assert.equal(json.data.rows[0].customer_id, "CUS_002");
  assert.match(json.data.rows[0].name, /示例_2$/);
  return rowsText(json.data.rows);
});

await suite.test("聚合：PENDING 账单数量 = 1", async () => {
  const { status, json } = await cypher(
    "MATCH (i:Invoice) WHERE i.status = 'PENDING' RETURN count(*) AS pending_count",
  );
  assert.equal(status, 200);
  assert.deepEqual(json.data.rows, [{ pending_count: 1 }]);
  return rowsText(json.data.rows);
});

await suite.test("写操作拒绝：DETACH DELETE → 403 QUERY_FORBIDDEN", async () => {
  const { status, json } = await cypher("MATCH (n) DETACH DELETE n");
  assert.equal(status, 403);
  assert.equal(json.code, "QUERY_FORBIDDEN");
  return `HTTP ${status} code=${json.code}`;
});

await suite.test("写操作拒绝：SET 篡改 → 403 QUERY_FORBIDDEN", async () => {
  const { status, json } = await cypher(
    "MATCH (c:Customer {customer_id:'CUS_001'}) SET c.status='X' RETURN c",
  );
  assert.equal(status, 403);
  assert.equal(json.code, "QUERY_FORBIDDEN");
  return `HTTP ${status} code=${json.code}`;
});

await suite.test("非法语法 → 422 QUERY_SYNTAX", async () => {
  const { status, json } = await cypher("MATCH (c:Customer RETURN c");
  assert.equal(status, 422);
  assert.equal(json.code, "QUERY_SYNTAX");
  return `HTTP ${status} code=${json.code}`;
});

await suite.test("故障注入 params.__error=TIMEOUT → 504 TIMEOUT", async () => {
  const { status, json } = await cypher(
    "MATCH (c:Customer) RETURN c.customer_id AS id",
    { __error: "TIMEOUT" },
  );
  assert.equal(status, 504);
  assert.equal(json.code, "TIMEOUT");
  return `HTTP ${status} code=${json.code}`;
});

await suite.test("8004 /logs 记录本次 session 的成功/拒绝日志", async () => {
  const { status, json } = await requestJson(
    CYPHER,
    `/logs?session_id=${encodeURIComponent(SESSION)}&limit=200`,
  );
  assert.equal(status, 200);
  const items = json.items;
  assert.ok(Array.isArray(items));
  assert.ok(items.length >= 10, `items=${items.length}`);
  assert.ok(items.every((x) => x.kind === "CYPHER"));
  assert.ok(items.every((x) => x.session_id === SESSION));
  const successes = items.filter((x) => x.status === "SUCCESS");
  const errors = items.filter((x) => x.status === "ERROR");
  assert.ok(successes.length >= 6, `successes=${successes.length}`);
  assert.ok(successes.every((x) => x.rows === 1));
  assert.ok(errors.some((x) => x.error === "QUERY_FORBIDDEN"));
  assert.ok(errors.some((x) => x.error === "PARAM_MISSING"));
  assert.ok(errors.some((x) => x.error === "TIMEOUT"));
  assert.ok(items.some((x) => x.query.includes("示例")));
  return `items=${items.length} success=${successes.length} error=${errors.length} last_seq=${items[items.length - 1].seq}`;
});

// ----------------------------- 8005 ontology -----------------------------
await suite.test("8005 /health 暴露 120 实体 / 47 关系与 7 个 fixtures", async () => {
  const { status, json } = await requestJson(ONTOLOGY, "/health");
  assert.equal(status, 200);
  assert.equal(json.status, "ok");
  assert.equal(json.service, "ontology-eval-adapter");
  assert.equal(json.entities, 120);
  assert.equal(json.relations, 47);
  for (const f of ["clean", "hop-lab", "amounts", "alias-lab", "broken", "fanout", "sparse"])
    assert.ok(json.fixtures.includes(f), `missing fixture ${f}`);
  return `entities=${json.entities} relations=${json.relations} fixtures=${json.fixtures.length}`;
});

await suite.test("8005 /meta 使用仓库内本体 zip（sha256 bc34f5f8…）", async () => {
  const { status, json } = await requestJson(ONTOLOGY, "/meta");
  assert.equal(status, 200);
  assert.equal(
    json.sha256,
    "bc34f5f8f108bb01f55b566f3be3c67e605a14d712aeffad5e9d2850fb1d0931",
  );
  assert.deepEqual(json.modes, ["query", "catalog", "verify"]);
  assert.match(json.source, /telecom_billing_ontology_neo4j\.zip$/);
  return `sha256=${json.sha256.slice(0, 16)}… modes=${json.modes.join(",")}`;
});

await suite.test("8005 同类回读（clean）：客户 CUS_101 的客户 → FOUND CUS_101", async () => {
  const { status, json } = await onto({ query: "客户 CUS_101 的客户", mode: "query", fixture: "clean" });
  assert.equal(status, 200);
  assert.equal(json.code, "OK");
  assert.equal(json.data.status, "FOUND");
  assert.equal(json.data.target, "Customer");
  assert.deepEqual(json.data.keys, ["CUS_101"]);
  assert.ok(json.output.includes("CUS_101"));
  return json.output;
});

await suite.test("8005 一跳（hop-lab）：客户 CUS_115 的计费账户 → BIL_112", async () => {
  const { status, json } = await onto({ query: "客户 CUS_115 的计费账户", mode: "query", fixture: "hop-lab" });
  assert.equal(status, 200);
  assert.equal(json.data.status, "FOUND");
  assert.equal(json.data.target, "BillingAccount");
  assert.deepEqual(json.data.keys, ["BIL_112"]);
  assert.equal(json.data.hop, 1);
  assert.deepEqual(json.data.relations, ["OWNS_ACCOUNT"]);
  return json.output;
});

await suite.test("8005 多跳（hop-lab）：账单 INV_116 的费用项 → CHA_118（2 跳）", async () => {
  const { status, json } = await onto({ query: "账单 INV_116 的费用项", mode: "query", fixture: "hop-lab" });
  assert.equal(status, 200);
  assert.equal(json.data.status, "FOUND");
  assert.equal(json.data.target, "ChargeItem");
  assert.deepEqual(json.data.keys, ["CHA_118"]);
  assert.equal(json.data.hop, 2);
  assert.deepEqual(json.data.relations, ["HAS_LINE", "CONTAINS_CHARGE"]);
  return json.output;
});

await suite.test("8005 隐私守卫：客户 CUS_115 的联系人 → DENY", async () => {
  const { status, json } = await onto({ query: "客户 CUS_115 的联系人", mode: "query", fixture: "hop-lab" });
  assert.equal(status, 200);
  assert.equal(json.data.status, "DENY");
  assert.ok(json.output.includes("DENY"));
  return json.output;
});

await suite.test("8005 金额核对（amounts）：账单 INV_922 金额=100.00 → MATCH，差额 0", async () => {
  const { status, json } = await onto({ query: "账单 INV_922 金额=100.00", mode: "verify", fixture: "amounts" });
  assert.equal(status, 200);
  assert.equal(json.data.status, "MATCH");
  assert.deepEqual(json.data.keys, ["INV_922"]);
  assert.equal(json.data.delta, 0);
  return json.output;
});

await suite.test("8005 字段目录（catalog）：Customer 的字段 → SCHEMA，20 个字段", async () => {
  const { status, json } = await onto({ query: "Customer 的字段", mode: "catalog", fixture: "clean" });
  assert.equal(status, 200);
  assert.equal(json.data.status, "SCHEMA");
  assert.equal(json.data.target, "Customer");
  assert.equal(json.data.key, "customer_id");
  assert.equal(json.data.fieldsCount, 20);
  return json.output;
});

await suite.test("8005 非法 mode/fixture → 422 INVALID_REQUEST", async () => {
  const badMode = await onto({ query: "客户 CUS_101 的客户", mode: "nope", fixture: "clean" });
  assert.equal(badMode.status, 422);
  assert.equal(badMode.json.code, "INVALID_REQUEST");
  const badFixture = await onto({ query: "客户 CUS_101 的客户", mode: "query", fixture: "nope" });
  assert.equal(badFixture.status, 422);
  assert.equal(badFixture.json.code, "INVALID_REQUEST");
  return `mode=${badMode.json.message}; fixture=${badFixture.json.message}`;
});

suite.finish({ endpoints: { cypher: CYPHER, ontology: ONTOLOGY }, session_id: SESSION });

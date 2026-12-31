import { writeFileSync } from "node:fs";
import { cases } from "./cypher-biz-cases.mjs";

const BASE = "http://127.0.0.1:8000/api/v1";
const PROJECT = 1;
const login = await (await fetch(BASE + "/auth/login", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ username: "admin", password: "admin123" }),
})).json();
const token = login.access_token;
async function call(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      Authorization: "Bearer " + token,
      "X-Project-Id": String(PROJECT),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  if (!res.ok) throw Error(`${method} ${path} -> ${res.status} ${String(text).slice(0, 240)}`);
  return data;
}
const asList = (v) => (Array.isArray(v) ? v : v.items || []);

const models = asList(await call("GET", "/models"));
const judge = models.find((m) => m.code === "STUDIO-DEEPSEEK-JUDGE") || models.find((m) => m.code === "STUDIO-DEEPSEEK-JUDGE-DEV");
if (!judge) throw Error("缺少 DEV 裁判模型 STUDIO-DEEPSEEK-JUDGE");
console.log("JUDGE", judge.id, judge.code);

let envs = asList(await call("GET", "/environments"));
let env = envs.find((e) => e.code === "TELECOM-CYPHER-AGENT");
if (!env) {
  env = await call("POST", "/environments", {
    code: "TELECOM-CYPHER-AGENT",
    name: "真实 Cypher Agent · 8006 NL→Cypher",
    description: "真实 NL→Cypher 代理（8006）：DeepSeek 生成只读 Cypher → 8004 执行 → DeepSeek 总结；数据源 telecom_billing_ontology_neo4j 样例图（360 节点 / 94 边）",
    base_url: "http://127.0.0.1:8006",
    health_path: "/health",
    api_method: "POST",
    api_path: "/run",
    headers_template: { "Content-Type": "application/json" },
    body_template: { query: "{{query}}" },
    is_stream: false,
    extractors: { final_answer: "$.answer", session_id: "$.id", raw_db_data: "$.raw_db_data" },
    session_mode: "SERVER_RETURNED",
    timeout_seconds: 120,
    max_concurrency: 4,
    verify_ssl: false,
    is_active: true,
    variables: [],
    visibility: "SHARED",
  });
  console.log("ENV CREATED", env.id, env.code);
} else {
  console.log("ENV EXISTS", env.id, env.code);
  const wanted = { final_answer: "$.answer", session_id: "$.id", raw_db_data: "$.raw_db_data" };
  if (JSON.stringify(env.extractors || {}) !== JSON.stringify(wanted)) {
    env = await call("PUT", `/environments/${env.id}`, { extractors: wanted });
    console.log("ENV EXTRACTORS UPDATED", env.id, JSON.stringify(env.extractors));
  }
}
try {
  const health = await call("POST", `/environments/${env.id}/health-check`, {});
  console.log("HEALTH", JSON.stringify(health).slice(0, 260));
} catch (e) {
  console.log("HEALTH CHECK FAILED", e.message.slice(0, 200));
}

const all = [];
for (let page = 1; page < 10; page++) {
  const d = await call("GET", `/cases?page_size=200&page=${page}`);
  all.push(...asList(d));
  if (all.length >= d.total || asList(d).length === 0) break;
}
const existingByCode = new Map(all.map((c) => [c.code, c]));
let created = 0, updated = 0;
const caseIds = [];
for (const c of cases) {
  const payload = {
    code: c.code,
    name: `业务场景 · ${c.name}`,
    description: `真实 NL→Cypher 复杂业务场景用例 · 主题=${c.theme} · 数据源 telecom_billing_ontology_neo4j（360 节点 / 94 边）`,
    case_type: "SINGLE",
    priority: "P1",
    tags: ["CypherAgent", "业务场景", c.theme],
    environment_id: env.id,
    query: c.query,
    expected_answer: c.expected,
    expected_rules: { must_contain: c.mustContain, must_not_contain: [] },
    judge_strategy: "AVG",
    judge_model_ids: [judge.id],
    grading_mode: "LEGACY",
    status: "ACTIVE",
  };
  const existing = existingByCode.get(c.code);
  if (existing) {
    const r = await call("PUT", `/cases/${existing.id}`, {
      name: payload.name,
      description: payload.description,
      tags: payload.tags,
      environment_id: env.id,
      query: payload.query,
      expected_answer: payload.expected_answer,
      expected_rules: payload.expected_rules,
      judge_model_ids: payload.judge_model_ids,
      change_summary: "复杂业务场景用例集更新",
    });
    updated++;
    caseIds.push({ id: r.id, code: r.code });
  } else {
    const r = await call("POST", "/cases", payload);
    created++;
    caseIds.push({ id: r.id, code: r.code });
  }
}
console.log("CASES created=" + created, "updated=" + updated, "total=" + caseIds.length);
writeFileSync("D:/Atlas/agent-eval/integration/cypher-biz-state.json", JSON.stringify({
  generatedAt: new Date().toISOString(),
  projectId: PROJECT,
  envId: env.id,
  envCode: env.code,
  judgeId: judge.id,
  cases: caseIds,
}, null, 2), "utf8");

import { writeFileSync } from "node:fs";
import { cases } from "./cypher-real-cases.mjs";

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
const envs = asList(await call("GET", "/environments"));
const env = envs.find((e) => e.code === "TELECOM-CYPHER-AGENT");
if (!env) throw Error("缺少环境 TELECOM-CYPHER-AGENT（先运行 ae-cypher-biz-setup.mjs）");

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
    name: `真实场景 · ${c.name}`,
    description: `真实 NL→Cypher 场景用例 · 类别=${c.cat} · 数据源 telecom_billing_ontology_neo4j（360 节点 / 94 边）`,
    case_type: "SINGLE",
    priority: "P1",
    tags: ["CypherAgent", "真实场景", c.cat],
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
      change_summary: "真实业务场景用例集更新",
    });
    updated++;
    caseIds.push({ id: r.id, code: r.code });
  } else {
    const r = await call("POST", "/cases", payload);
    created++;
    caseIds.push({ id: r.id, code: r.code });
  }
}
console.log("REAL CASES", "env=" + env.id, "created=" + created, "updated=" + updated, "total=" + caseIds.length);
writeFileSync("D:/Atlas/agent-eval/integration/cypher-real-state.json", JSON.stringify({
  generatedAt: new Date().toISOString(),
  projectId: PROJECT,
  envId: env.id,
  envCode: env.code,
  judgeId: judge.id,
  cases: caseIds,
}, null, 2), "utf8");

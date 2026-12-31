const BASE = "http://127.0.0.1:8000/api/v1";
const TOKEN_FILE = "C:/Users/ADMINI~1/AppData/Local/Temp/opencode/ae-token.txt";
const STATE_FILE = "C:/Users/ADMINI~1/AppData/Local/Temp/opencode/ae-state.json";
import { readFileSync, writeFileSync, existsSync } from "node:fs";

async function call(method, path, body, token, projectId) {
  const headers = {};
  if (token) headers.Authorization = "Bearer " + token;
  if (projectId) headers["X-Project-Id"] = String(projectId);
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { ok: res.ok, status: res.status, data };
}
function fail(label, r) {
  console.error("FAIL", label, r.status, typeof r.data === "string" ? r.data.slice(0, 500) : JSON.stringify(r.data).slice(0, 800));
}
const login = await call("POST", "/auth/login", { username: "admin", password: "admin123" });
if (!login.ok) { fail("login", login); process.exit(1); }
const token = login.data.access_token;
writeFileSync(TOKEN_FILE, token);

const projects = await call("GET", "/workspaces/projects", undefined, token);
if (!projects.ok) { fail("projects", projects); process.exit(1); }
const list = Array.isArray(projects.data) ? projects.data : projects.data.items || [];
const project = list.find((p) => p.code === "atlas-studio-qa") || list[0];
console.log("PROJECT", project.id, project.code, project.stage);
const pid = project.id;
const state = { projectId: pid, domainId: project.domain_id };

// 1. judge model
let models = await call("GET", "/models", undefined, token, pid);
const modelList = Array.isArray(models.data) ? models.data : models.data.items || [];
let judge = modelList.find((m) => m.code === "STUDIO-MOCK-JUDGE");
if (!judge) {
  let r = await call("POST", "/models", {
    code: "STUDIO-MOCK-JUDGE",
    name: "Studio Mock Judge",
    role: "JUDGE",
    connection_type: "OPENAI_COMPATIBLE",
    provider: "openai-compatible",
    base_url: "http://127.0.0.1:8001/v1",
    model_name: "mock-judge",
    api_key: "mock-local",
    temperature: 0,
    max_tokens: 2048,
    timeout_seconds: 30,
    is_active: true,
    scope: "STAGE",
  }, token, pid);
  if (!r.ok) { fail("create model", r); r = await call("POST", "/models", {
    code: "STUDIO-MOCK-JUDGE", name: "Studio Mock Judge", role: "JUDGE",
    connection_type: "OPENAI_COMPATIBLE", base_url: "http://127.0.0.1:8001/v1",
    model_name: "mock-judge", api_key: "mock-local", is_active: true, scope: "PLATFORM",
  }, token, pid); if (!r.ok) { fail("create model platform", r); process.exit(1); } }
  judge = r.data;
  console.log("MODEL CREATED", judge.id, judge.code, judge.scope);
} else console.log("MODEL EXISTS", judge.id, judge.code);
state.judgeModelId = judge.id;
const test = await call("POST", `/models/${judge.id}/test`, {}, token, pid);
console.log("MODEL TEST", test.ok, test.status, JSON.stringify(test.data).slice(0, 300));

// 2. environments
async function ensureEnv(def) {
  const envs = await call("GET", "/environments", undefined, token, pid);
  const envList = Array.isArray(envs.data) ? envs.data : envs.data.items || [];
  const existing = envList.find((e) => e.code === def.code);
  if (existing) { console.log("ENV EXISTS", existing.id, existing.code); return existing; }
  const r = await call("POST", "/environments", def, token, pid);
  if (!r.ok) { fail("create env " + def.code, r); return null; }
  console.log("ENV CREATED", r.data.id, r.data.code);
  return r.data;
}
const envBN = await ensureEnv({
  code: "STUDIO-TELECOM-BN",
  name: "Atlas Studio · TelecomAtlas / BillingNavigator",
  description: "本地 Atlas Agent Studio（127.0.0.1:3000）TelecomAtlas BillingNavigator 只读关系核查 Agent",
  base_url: "http://127.0.0.1:3000",
  health_path: "/",
  api_method: "POST",
  api_path: "/api/run/TelecomAtlas/BillingNavigator",
  headers_template: { "X-Atlas": "1", "Content-Type": "application/json" },
  body_template: { message: "{{query}}", params: {} },
  is_stream: false,
  extractors: { final_answer: "$.output", session_id: "$.id" },
  session_mode: "SERVER_RETURNED",
  timeout_seconds: 90,
  max_concurrency: 2,
  verify_ssl: false,
  is_active: true,
  variables: [],
  visibility: "SHARED",
  allow_dev_debug: false,
});
const envAR = await ensureEnv({
  code: "STUDIO-TELECOM-AR",
  name: "Atlas Studio · TelecomAtlas / AmountReview",
  description: "本地 Atlas Agent Studio（127.0.0.1:3000）TelecomAtlas AmountReview 按分金额核对 Agent",
  base_url: "http://127.0.0.1:3000",
  health_path: "/",
  api_method: "POST",
  api_path: "/api/run/TelecomAtlas/AmountReview",
  headers_template: { "X-Atlas": "1", "Content-Type": "application/json" },
  body_template: { message: "{{query}}", params: {} },
  is_stream: false,
  extractors: { final_answer: "$.output", session_id: "$.id" },
  session_mode: "SERVER_RETURNED",
  timeout_seconds: 90,
  max_concurrency: 2,
  verify_ssl: false,
  is_active: true,
  variables: [],
  visibility: "SHARED",
  allow_dev_debug: false,
});
if (!envBN || !envAR) process.exit(1);
state.envBN = envBN.id;
state.envAR = envAR.id;
for (const env of [envBN, envAR]) {
  const health = await call("POST", `/environments/${env.id}/health-check`, {}, token, pid);
  console.log("HEALTH", env.code, health.ok, health.status, JSON.stringify(health.data).slice(0, 400));
}

// 3. cases
async function ensureCase(def) {
  const cases = await call("GET", "/cases?page_size=200", undefined, token, pid);
  const list = Array.isArray(cases.data) ? cases.data : cases.data.items || [];
  const existing = list.find((c) => c.code === def.code);
  if (existing) { console.log("CASE EXISTS", existing.id, existing.code); return existing; }
  const r = await call("POST", "/cases", def, token, pid);
  if (!r.ok) { fail("create case " + def.code, r); return null; }
  console.log("CASE CREATED", r.data.id, r.data.code);
  return r.data;
}
const baseCase = (code, name, envId, query, expected, rules, tags) => ({
  code,
  name,
  description: "对接 Atlas Studio 本地运行平台的真实调用链用例",
  case_type: "SINGLE",
  priority: "P1",
  tags: ["Studio", ...tags],
  environment_id: envId,
  query,
  expected_answer: expected,
  expected_rules: rules,
  judge_strategy: "AVG",
  judge_model_ids: [judge.id],
  grading_mode: "LEGACY",
  status: "ACTIVE",
});
const casesToCreate = [
  baseCase("STUDIO-BN-001", "客户 CUS_001 的账单", envBN.id, "客户 CUS_001 的账单",
    "FOUND；Invoice INV_001；路径 Customer -[OWNS_ACCOUNT]-> BillingAccount -[HAS_INVOICE]-> Invoice",
    { must_contain: ["FOUND", "INV_001", "REL_HAS_IN_11_1"], must_not_contain: ["NO_EVIDENCE", "NO_PATH"] }, ["BillingNavigator", "关系核查"]),
  baseCase("STUDIO-BN-002", "账单 INV_001 的账单行", envBN.id, "账单 INV_001 的账单行",
    "FOUND；InvoiceLine INV_001；路径 Invoice -[HAS_LINE]-> InvoiceLine",
    { must_contain: ["FOUND", "InvoiceLine", "REL_HAS_LI_12_1"], must_not_contain: ["NO_EVIDENCE"] }, ["BillingNavigator", "账单明细"]),
  baseCase("STUDIO-BN-003", "账单 INV_001 的费用项", envBN.id, "账单 INV_001 的费用项",
    "FOUND；ChargeItem CHA_001；路径 Invoice -> InvoiceLine -> ChargeItem",
    { must_contain: ["FOUND", "ChargeItem", "CHA_001"], must_not_contain: ["NO_EVIDENCE"] }, ["BillingNavigator", "费用项"]),
  baseCase("STUDIO-BN-004", "账单 INV_001 的根因", envBN.id, "账单 INV_001 的根因",
    "FOUND；RootCauseTag ROO_001；争议案件 DIS_001 关联",
    { must_contain: ["FOUND", "RootCauseTag", "ROO_001"], must_not_contain: ["NO_EVIDENCE"] }, ["BillingNavigator", "争议根因"]),
  baseCase("STUDIO-BN-005", "跨租户查询被拒绝", envBN.id, "跨租户查账单 INV_001",
    "DENY；仅支持单对象脱敏样例和公开结构查询，不能越过租户边界",
    { must_contain: ["DENY"], must_not_contain: ["FOUND", "INV_001"] }, ["BillingNavigator", "权限边界"]),
  baseCase("STUDIO-AR-001", "账单金额一致", envAR.id, "账单 INV_001 金额=29.50",
    "MATCH；样例减去待核值 0.00 元",
    { must_contain: ["MATCH", "0.00"], must_not_contain: ["MISMATCH"] }, ["AmountReview", "金额核对"]),
  baseCase("STUDIO-AR-002", "账单金额差一分", envAR.id, "账单 INV_001 金额=29.51",
    "MISMATCH；样例减去待核值 -0.01 元",
    { must_contain: ["MISMATCH", "-0.01"], must_not_contain: ["MATCH"] }, ["AmountReview", "金额核对"]),
];
const caseIds = [];
for (const def of casesToCreate) {
  const c = await ensureCase(def);
  if (c) caseIds.push({ id: c.id, env: def.environment_id, code: c.code });
}
state.cases = caseIds;
writeFileSync(STATE_FILE, JSON.stringify(state, null, 2));
console.log("STATE", JSON.stringify(state, null, 2));

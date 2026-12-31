import { readFileSync } from "node:fs";
const BASE = "http://127.0.0.1:8000/api/v1";
const state = JSON.parse(readFileSync("C:/Users/ADMINI~1/AppData/Local/Temp/opencode/ae-state.json", "utf8"));
const login = await (await fetch(BASE + "/auth/login", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ username: "admin", password: "admin123" }),
})).json();
const token = login.access_token;
async function call(method, path, body, pid = state.projectId) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      Authorization: "Bearer " + token,
      "X-Project-Id": String(pid),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  return { ok: res.ok, status: res.status, data };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const bnCases = state.cases.filter((c) => c.env === state.envBN).map((c) => c.id);
const arCases = state.cases.filter((c) => c.env === state.envAR).map((c) => c.id);

async function runTask(name, envId, caseIds) {
  const r = await call("POST", "/tasks", {
    name,
    description: "通过 agent-eval 调用本地 Atlas Studio（3000）真实 Agent 工作流",
    environment_id: envId,
    case_scope: "SELECTED",
    case_ids: caseIds,
    concurrency: 2,
    qps_limit: 2,
    retry_on_env_error: false,
    auto_start: true,
    schedule_type: "IMMEDIATE",
  });
  if (!r.ok) { console.log("CREATE TASK FAIL", r.status, JSON.stringify(r.data).slice(0, 600)); return null; }
  console.log("TASK CREATED", r.data.id, r.data.name, "status=", r.data.status);
  return r.data;
}
const t1 = await runTask("Atlas Studio · BillingNavigator 批跑", state.envBN, bnCases);
const t2 = await runTask("Atlas Studio · AmountReview 批跑", state.envAR, arCases);
for (const t of [t1, t2].filter(Boolean)) {
  let task = t;
  for (let i = 0; i < 90; i++) {
    const poll = await call("GET", `/tasks/${task.id}`);
    if (poll.ok) task = poll.data;
    if (["COMPLETED", "ABORTED", "FAILED"].includes(task.status)) break;
    await sleep(2000);
  }
  console.log("TASK", task.id, "status=", task.status, "progress=", task.processed_cases ?? task.completed_cases ?? "?", "/", task.total_cases ?? "?");
  const metrics = await call("GET", `/tasks/${task.id}/metrics`);
  console.log("METRICS", JSON.stringify(metrics.data).slice(0, 1200));
  const execs = await call("GET", `/tasks/${task.id}/executions?page_size=50`);
  if (execs.ok) {
    const items = Array.isArray(execs.data) ? execs.data : execs.data.items || [];
    console.log("EXECUTIONS", items.length);
    for (const e of items) {
      console.log("  exec", e.id, "case=", e.case_id ?? e.case_code, "status=", e.status, "score=", e.total_score ?? e.score, "pass=", e.passed, "error=", (e.error_message || e.error || "").slice(0, 120));
      console.log("    answer=", String(e.final_answer || e.answer || "").replace(/\s+/g, " ").slice(0, 180));
    }
  } else {
    console.log("EXECS FAIL", execs.status, JSON.stringify(execs.data).slice(0, 300));
  }
}

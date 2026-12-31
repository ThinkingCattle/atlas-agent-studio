import { readFileSync } from "node:fs";
const BASE = "http://127.0.0.1:8000/api/v1";
const state = JSON.parse(readFileSync("C:/Users/ADMINI~1/AppData/Local/Temp/opencode/ae-state.json", "utf8"));
const login = await (await fetch(BASE + "/auth/login", {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ username: "admin", password: "admin123" }),
})).json();
const token = login.access_token;
async function call(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { Authorization: "Bearer " + token, "X-Project-Id": String(state.projectId), ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { ok: res.ok, status: res.status, data };
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const arCases = state.cases.filter((c) => c.env === state.envAR).map((c) => c.id);
const created = await call("POST", "/tasks", {
  name: "Atlas Studio · AmountReview 批跑（单并发）",
  environment_id: state.envAR, case_scope: "SELECTED", case_ids: arCases,
  concurrency: 1, qps_limit: 1, retry_on_env_error: false, auto_start: true, schedule_type: "IMMEDIATE",
});
if (!created.ok) { console.log("CREATE FAIL", created.status, created.data); process.exit(1); }
let task = created.data;
console.log("TASK", task.id, "created", task.status);
for (let i = 0; i < 60; i++) {
  const poll = await call("GET", `/tasks/${task.id}`);
  if (poll.ok) task = poll.data;
  if (["COMPLETED", "ABORTED", "FAILED"].includes(task.status)) break;
  await sleep(2000);
}
const metrics = await call("GET", `/tasks/${task.id}/metrics`);
console.log("METRICS", JSON.stringify(metrics.data));
const execs = await call("GET", `/tasks/${task.id}/executions?page_size=50`);
const items = Array.isArray(execs.data) ? execs.data : execs.data.items || [];
for (const e of items) {
  const detail = await call("GET", `/executions/${e.id}`);
  const d = detail.data;
  const ans = (d.turns || []).map((t) => String(t.final_answer || t.response_raw?.body?.output || "").replace(/\s+/g, " ").slice(0, 180));
  console.log("EXEC", e.id, "case", e.case_id, "status=", e.status, "score=", e.total_score, "error=", e.error_message || "", "answers=", JSON.stringify(ans));
}

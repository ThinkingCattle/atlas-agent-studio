import { readFileSync, writeFileSync } from "node:fs";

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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const state = JSON.parse(readFileSync("D:/Atlas/agent-eval/integration/cypher-biz-state.json", "utf8"));
const envId = state.envId;
const envs = asList(await call("GET", "/environments"));
const env = envs.find((e) => e.id === envId);
const all = [];
for (let page = 1; page < 10; page++) {
  const d = await call("GET", `/cases?page_size=200&page=${page}`);
  all.push(...asList(d));
  if (all.length >= d.total || asList(d).length === 0) break;
}
const list = all.filter((c) => c.environment_id === envId);
console.log("ENV", envId, env?.code, "cases=", list.length);

const concurrency = 4;
const task = await call("POST", "/tasks", {
  name: `复杂业务场景批跑 · ${env?.code} (${list.length})`,
  environment_id: envId,
  case_scope: "SELECTED",
  case_ids: list.map((c) => c.id),
  concurrency,
  qps_limit: concurrency * 2,
  retry_on_env_error: true,
  auto_start: true,
  schedule_type: "IMMEDIATE",
});
console.log("TASK", task.id, "status=", task.status);
let cur = task;
for (let i = 0; i < 600; i++) {
  cur = await call("GET", `/tasks/${task.id}`);
  if (["COMPLETED", "ABORTED", "FAILED"].includes(cur.status)) break;
  await sleep(2000);
}
const metrics = await call("GET", `/tasks/${task.id}/metrics`);
console.log("DONE", task.id, cur.status, JSON.stringify({ total: metrics.finished_cases, pass: metrics.status_distribution?.PASS, fail: metrics.status_distribution?.FAIL, err: metrics.status_distribution?.ERROR, avg: metrics.avg_score, judge_tokens: metrics.judge_tokens, elapsed: Math.round(metrics.elapsed_seconds || 0) }));

let executions = [];
try { executions = (await call("GET", `/tasks/${task.id}/executions?page_size=200`)); } catch (e) { console.log("EXEC FETCH FAILED", e.message.slice(0, 140)); }
const execList = asList(executions);
writeFileSync("C:/Users/ADMINI~1/AppData/Local/Temp/opencode/cypher-biz-executions.json", JSON.stringify(execList, null, 2), "utf8");
const latestById = new Map();
for (const ex of execList) {
  const cur = latestById.get(ex.case_id);
  if (!cur || (ex.attempt_no || 0) >= (cur.attempt_no || 0)) latestById.set(ex.case_id, ex);
}
const { cases: bizCases } = await import("./cypher-biz-cases.mjs");
const themeByCode = new Map(bizCases.map((c) => [c.code, c.theme]));
const rows = [];
for (const c of list) {
  const exL = latestById.get(c.id);
  if (!exL) { rows.push({ code: c.code, theme: themeByCode.get(c.code) || "", status: "MISSING", score: null, answer: "", ruleFails: [] }); continue; }
  let detail = null;
  try { detail = await call("GET", `/executions/${exL.id}`); } catch {}
  const answer = String(detail?.turns?.[0]?.final_answer || "").replace(/\s+/g, " ").trim();
  const ruleFails = (detail?.rule_result?.checks || []).filter((x) => !x.passed).map((x) => x.label);
  rows.push({ code: c.code, theme: themeByCode.get(c.code) || "", status: detail?.status || exL.status, score: detail?.total_score ?? exL.total_score ?? null, answer, ruleFails });
}
rows.sort((a, b) => a.code.localeCompare(b.code));
const lines = [
  "# 复杂业务场景批跑报告（真实 NL→Cypher 代理 8006）",
  "",
  "- 时间: " + new Date().toISOString(),
  "- 环境: " + env?.code + "（id=" + envId + "）· 用例 " + list.length + " 条",
  "- 结果: " + (metrics.status_distribution?.PASS || 0) + "/" + metrics.finished_cases + " 通过，平均分 " + (metrics.avg_score ?? "-") + "，裁判 tokens " + (metrics.judge_tokens ?? 0) + "，耗时 " + Math.round(metrics.elapsed_seconds || 0) + "s",
  "- 任务: #" + task.id,
  "",
  "| 用例 | 主题 | 状态 | 得分 | 回答摘要 |",
  "| --- | --- | --- | ---: | --- |",
];
for (const row of rows) {
  const answer = row.answer.replace(/\|/g, "\\|").slice(0, 110);
  lines.push(`| ${row.code} | ${row.theme} | ${row.status} | ${row.score ?? "-"} | ${answer} |`);
}
writeFileSync("D:/Atlas/agent-eval/integration/cypher-biz-report.md", lines.join("\n") + "\n", "utf8");
writeFileSync("D:/Atlas/agent-eval/integration/cypher-biz-batch-state.json", JSON.stringify({
  generatedAt: new Date().toISOString(),
  taskId: task.id,
  envId,
  envCode: env?.code,
  count: list.length,
  status: cur.status,
  metrics,
}, null, 2), "utf8");
console.log("REPORT WRITTEN");

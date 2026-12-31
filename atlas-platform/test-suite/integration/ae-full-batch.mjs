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

const envs = asList(await call("GET", "/environments"));
const envById = new Map(envs.map((e) => [e.id, e]));
const cases = [];
for (let page = 1; page < 10; page++) {
  const d = await call("GET", `/cases?page_size=200&page=${page}`);
  cases.push(...asList(d));
  if (cases.length >= d.total || asList(d).length === 0) break;
}
console.log("TOTAL DEV CASES", cases.length);
const groups = new Map();
for (const c of cases) {
  if (!groups.has(c.environment_id)) groups.set(c.environment_id, []);
  groups.get(c.environment_id).push(c);
}
const tasks = [];
for (const [envId, list] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
  const env = envById.get(envId) || { code: "ENV-" + envId, name: "环境 " + envId };
  const code = String(env.code || "");
  const conc = code.startsWith("ONTO-") ? 8 : code === "STUDIO-TELECOM-AR" ? 1 : code === "TELECOM-CYPHER-AGENT" ? 4 : 2;
  const task = await call("POST", "/tasks", {
    name: `全量批跑 · ${code} (${list.length})`,
    environment_id: envId,
    case_scope: "SELECTED",
    case_ids: list.map((c) => c.id),
    concurrency: conc,
    qps_limit: conc * 2,
    retry_on_env_error: true,
    auto_start: true,
    schedule_type: "IMMEDIATE",
  });
  console.log("TASK", task.id, code, "cases=", list.length, "conc=", conc);
  let cur = task;
  for (let i = 0; i < 900; i++) {
    cur = await call("GET", `/tasks/${task.id}`);
    if (["COMPLETED", "ABORTED", "FAILED"].includes(cur.status)) break;
    await sleep(2000);
  }
  const metrics = await call("GET", `/tasks/${task.id}/metrics`);
  console.log("DONE", task.id, code, cur.status, JSON.stringify({ total: metrics.finished_cases, pass: metrics.status_distribution?.PASS, fail: metrics.status_distribution?.FAIL, err: metrics.status_distribution?.ERROR, avg: metrics.avg_score, judge_tokens: metrics.judge_tokens, elapsed: Math.round(metrics.elapsed_seconds || 0) }));
  tasks.push({ id: task.id, envId, envCode: code, list, status: cur.status, metrics });
}

// collect per-case results
const { cases: realCases } = await import("./cypher-real-cases.mjs");
const realCat = new Map(realCases.map((c) => [c.code, c.cat]));
async function listTaskExecutions(taskId) {
  const items = [];
  for (let page = 1; page < 20; page++) {
    const d = await call("GET", `/tasks/${taskId}/executions?page_size=200&page=${page}`);
    const list = asList(d);
    items.push(...list);
    const total = typeof d?.total === "number" ? d.total : items.length;
    if (items.length >= total || list.length === 0) break;
  }
  return items;
}
const rows = [];
for (const t of tasks) {
  const exList = await listTaskExecutions(t.id);
  const latest = new Map();
  for (const x of exList) {
    const cur = latest.get(x.case_id);
    if (!cur || (x.attempt_no || 0) >= (cur.attempt_no || 0)) latest.set(x.case_id, x);
  }
  for (const c of t.list) {
    const exL = latest.get(c.id);
    if (!exL) { rows.push({ code: c.code, env: t.envCode, status: "MISSING", score: null, cat: realCat.get(c.code) || "", reason: "", ruleFails: [], answer: "" }); continue; }
    let detail = null;
    try { detail = await call("GET", `/executions/${exL.id}`); } catch {}
    const answer = String(detail?.turns?.[0]?.final_answer || "").replace(/\s+/g, " ").trim();
    const ruleFails = (detail?.rule_result?.checks || []).filter((x) => !x.passed).map((x) => x.label);
    const reason = String(detail?.judge_result?.reason || detail?.error_message || "").replace(/\s+/g, " ").slice(0, 300);
    rows.push({ code: c.code, env: t.envCode, status: detail?.status || exL.status, score: detail?.total_score ?? exL.total_score ?? null, cat: realCat.get(c.code) || "", reason, ruleFails, answer: answer.slice(0, 200) });
  }
}
rows.sort((a, b) => a.env.localeCompare(b.env) || a.code.localeCompare(b.code));
const passed = rows.filter((r) => r.status === "PASS").length;
const failed = rows.filter((r) => r.status !== "PASS");
const total = rows.length;
const avgScore = rows.reduce((n, r) => n + (Number(r.score) || 0), 0) / Math.max(1, total);
console.log("OVERALL", `${passed}/${total}`, "failed=" + failed.length, "avg=" + avgScore.toFixed(2));
for (const f of failed) console.log("FAILED", f.env, f.code, f.status, "score=" + f.score, "rule=" + JSON.stringify(f.ruleFails), "why=" + f.reason.slice(0, 120));

const realRows = rows.filter((r) => r.code.startsWith("CYPHER-REAL-"));
const realPass = realRows.filter((r) => r.status === "PASS").length;
const envSummary = tasks.map((t) => {
  const d = t.metrics.status_distribution || {};
  return { taskId: t.id, envCode: t.envCode, count: t.list.length, pass: d.PASS || 0, fail: d.FAIL || 0, error: d.ERROR || 0, avg: t.metrics.avg_score ?? null, judge_tokens: t.metrics.judge_tokens || 0, elapsed: Math.round(t.metrics.elapsed_seconds || 0) };
});
const lines = [
  "# 全量批跑报告",
  "",
  "- 时间: " + new Date().toISOString(),
  "- 总用例: " + total + " · 通过: " + passed + " · 未通过: " + failed.length + " · 平均分: " + avgScore.toFixed(2),
  "- 真实业务场景集（CYPHER-REAL-001..073）: " + realPass + "/" + realRows.length + " 通过",
  "",
  "## 环境汇总",
  "",
  "| 任务 | 环境 | 用例 | 通过 | 失败/错误 | 平均分 | 裁判 tokens | 耗时(s) |",
  "| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: |",
  ...envSummary.map((e) => `| #${e.taskId} | ${e.envCode} | ${e.count} | ${e.pass} | ${e.fail + e.error} | ${e.avg ?? "-"} | ${e.judge_tokens} | ${e.elapsed} |`),
  "",
  "## 真实业务场景集分类",
  "",
  "| 类别 | 用例 | 通过 | 失败 |",
  "| --- | ---: | ---: | ---: |",
];
const cats = new Map();
for (const r of realRows) {
  if (!r.cat) continue;
  if (!cats.has(r.cat)) cats.set(r.cat, { total: 0, pass: 0 });
  const x = cats.get(r.cat); x.total++; if (r.status === "PASS") x.pass++;
}
for (const [cat, v] of cats) lines.push(`| ${cat} | ${v.total} | ${v.pass} | ${v.total - v.pass} |`);
if (failed.length) {
  lines.push("", "## 未通过用例", "", "| 环境 | 用例 | 状态 | 得分 | 规则失败 | 原因/回答 |", "| --- | --- | --- | ---: | --- | --- |");
  for (const f of failed) {
    const why = (f.ruleFails.length ? "规则失败:" + f.ruleFails.join("、") + "；" : "") + (f.reason || f.answer || "");
    lines.push(`| ${f.env} | ${f.code} | ${f.status} | ${f.score ?? "-"} | ${f.ruleFails.join("、") || "-"} | ${String(why).replace(/\|/g, "\\|").slice(0, 160)} |`);
  }
}
writeFileSync("D:/Atlas/agent-eval/integration/full-suite-batch-report.md", lines.join("\n") + "\n", "utf8");
writeFileSync("D:/Atlas/agent-eval/integration/full-suite-batch-state.json", JSON.stringify({ generatedAt: new Date().toISOString(), total, passed, failed: failed.length, avgScore: Number(avgScore.toFixed(2)), realScenario: { total: realRows.length, passed: realPass }, environments: envSummary, tasks: tasks.map((t) => ({ id: t.id, envCode: t.envCode, status: t.status, metrics: t.metrics })), rows }, null, 2), "utf8");
console.log("REPORT WRITTEN");

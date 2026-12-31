import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const GDE = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const REPORT_DIR = join(GDE, "runtime", "reports");
mkdirSync(REPORT_DIR, { recursive: true });
const BASE = "http://127.0.0.1:8000/api/v1";
const BN_CODES = ["STUDIO-BN-001", "STUDIO-BN-002", "STUDIO-BN-003", "STUDIO-BN-004", "STUDIO-BN-005"];
const AR_CODES = ["STUDIO-AR-001", "STUDIO-AR-002"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function raw(method, path, body, token, projectId) {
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
  try { data = JSON.parse(text); } catch { data = text; }
  if (!res.ok) throw Error(`${method} ${path} -> HTTP ${res.status} ${String(text).slice(0, 240)}`);
  return data;
}

const login = await raw("POST", "/auth/login", { username: "admin", password: "admin123" });
const token = login.access_token;
const projects = await raw("GET", "/workspaces/projects", undefined, token);
const list = Array.isArray(projects) ? projects : projects.items || [];
const project = list.find((p) => p.code === "atlas-studio-qa") || list[0];
const pid = project.id;
const call = (method, path, body) => raw(method, path, body, token, pid);

const envs = await call("GET", "/environments");
const envList = Array.isArray(envs) ? envs : envs.items || [];
const envBN = envList.find((e) => e.code === "STUDIO-TELECOM-BN");
const envAR = envList.find((e) => e.code === "STUDIO-TELECOM-AR");
if (!envBN || !envAR) throw Error("缺少 Studio 对接环境 STUDIO-TELECOM-BN / STUDIO-TELECOM-AR");
const cases = await call("GET", "/cases?page_size=200");
const caseList = Array.isArray(cases) ? cases : cases.items || [];
const ids = (codes) => codes.map((code) => {
  const found = caseList.find((c) => c.code === code);
  if (!found) throw Error("缺少用例 " + code);
  return found.id;
});
const bnIds = ids(BN_CODES);
const arIds = ids(AR_CODES);

async function createAndWait(name, envId, caseIds, concurrency) {
  const task = await call("POST", "/tasks", {
    name,
    environment_id: envId,
    case_scope: "SELECTED",
    case_ids: caseIds,
    concurrency,
    qps_limit: Math.max(1, concurrency),
    retry_on_env_error: true,
    auto_start: true,
    schedule_type: "IMMEDIATE",
  });
  console.log("TASK", task.id, name, "status=", task.status);
  let current = task;
  for (let i = 0; i < 150; i++) {
    const poll = await call("GET", `/tasks/${task.id}`);
    current = poll;
    if (["COMPLETED", "ABORTED", "FAILED"].includes(current.status)) break;
    await sleep(2000);
  }
  const metrics = await call("GET", `/tasks/${task.id}/metrics`);
  console.log("TASK", task.id, "finished status=", current.status, "metrics=", JSON.stringify(metrics));
  const executions = await call("GET", `/tasks/${task.id}/executions?page_size=50`);
  const rows = Array.isArray(executions) ? executions : executions.items || [];
  const lines = [];
  for (const row of rows) {
    const detail = await call("GET", `/executions/${row.id}`);
    const turn = (detail.turns || [])[0] || {};
    const answer = String(turn.final_answer || turn.response_raw?.body?.output || "").replace(/\s+/g, " ").slice(0, 160);
    const judge = (detail.judges || [])[0] || {};
    lines.push(
      `| ${detail.case_code || row.case_id} | ${detail.status} | ${detail.total_score ?? "-"} | ${detail.latency_ms ?? "-"} | ${String(judge.reason || "").replace(/\|/g, "/").slice(0, 60)} |`,
    );
  }
  return { task: current, metrics, rows, lines };
}

const bn = await createAndWait("GDE 触发 · Atlas Studio BillingNavigator", envBN.id, bnIds, 2);
const ar = await createAndWait("GDE 触发 · Atlas Studio AmountReview", envAR.id, arIds, 1);
const tasks = [bn, ar];
const total = tasks.reduce((n, t) => n + (t.metrics.finished_cases || 0), 0);
const passed = tasks.reduce((n, t) => n + (t.metrics.status_distribution?.PASS || 0), 0);
const failed = tasks.reduce(
  (n, t) =>
    n +
    (t.metrics.status_distribution?.FAIL || 0) +
    (t.metrics.status_distribution?.ERROR || 0) +
    (t.metrics.status_distribution?.ABORTED || 0),
  0,
);
const avgScore = Math.round(
  tasks.reduce((n, t) => n + (t.metrics.avg_score || 0), 0) / tasks.length,
);
const p95 = Math.max(...tasks.map((t) => t.metrics.p95_latency_ms || 0));
const ok = tasks.every((t) => t.task.status === "COMPLETED") && failed === 0 && passed === total;

const summary = {
  status: ok ? "passed" : "failed",
  passed,
  total,
  metrics: [
    { label: "通过", value: `${passed}/${total}` },
    { label: "失败/错误", value: String(failed) },
    { label: "平均分", value: String(avgScore) },
    { label: "P95 时延", value: `${Math.round(p95)} ms` },
    { label: "裁判", value: "DeepSeek" },
  ],
  details: {
    tasks: tasks.map((t) => ({
      id: t.task.id,
      status: t.task.status,
      total: t.metrics.finished_cases,
      passed: t.metrics.status_distribution?.PASS || 0,
      avgScore: t.metrics.avg_score,
      p95: t.metrics.p95_latency_ms,
    })),
  },
};

writeFileSync(
  join(REPORT_DIR, "agent-eval.md"),
  [
    "# GDE → agent-eval → Atlas Studio 批跑报告",
    "",
    "- 生成时间: " + new Date().toISOString(),
    "- 链路: GDE runner → agent-eval REST API → Atlas Studio（3000，真实 DeepSeek 模型）→ agent-eval 真实 DeepSeek 裁判",
    "- 结果: " + passed + "/" + total + " 通过，失败/错误 " + failed + "，平均分 " + avgScore + "，P95 " + Math.round(p95) + " ms",
    "- 任务: " + tasks.map((t) => "#" + t.task.id + "(" + t.task.status + ")").join("、"),
    "",
    "| 用例 | 状态 | 得分 | 耗时(ms) | 裁判摘要 |",
    "| --- | --- | ---: | ---: | --- |",
    ...tasks.flatMap((t) => t.lines),
    "",
  ].join("\n"),
);
console.log("GDE_SUMMARY " + JSON.stringify(summary));
if (!ok) process.exitCode = 1;

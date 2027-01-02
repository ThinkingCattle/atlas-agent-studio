// Create and poll a real agent-eval task for the Parallel Lab cases.
// Usage: node parallel-lab-platform-run.mjs --codes PARALLEL-DS-02 --label pilot
//        node parallel-lab-platform-run.mjs --label batch
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { api, asList, login, resolveProject } from "../eval-client.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const LAB = join(HERE, "parallel-lab");
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf("--" + name);
  if (i < 0) return fallback;
  const v = args[i + 1];
  return v && !v.startsWith("--") ? v : true;
};
const label = String(opt("label", "batch"));
const codes = opt("codes") ? String(opt("codes")).split(",").map((x) => x.trim()).filter(Boolean) : null;
const fresh = Boolean(opt("new", false));
const maxWaitMin = Number(opt("max-wait-min", 15));
const statePath = join(LAB, `platform-task-${label}.json`);
const manifest = JSON.parse(readFileSync(join(LAB, "cases.json"), "utf8"));
let selected = manifest.cases;
if (codes) {
  const wanted = new Set(codes);
  selected = selected.filter((c) => wanted.has(c.code));
}
if (!selected.length) throw Error("no selected cases");
const token = await login();
const project = await resolveProject(token);
const projectId = project.id;

const TERMINAL = new Set(["COMPLETED", "ABORTED", "FAILED"]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let task = !fresh && existsSync(statePath) ? JSON.parse(readFileSync(statePath, "utf8")).task : null;
if (task && !TERMINAL.has(task.status) && task.id) {
  const cur = await api("GET", `/tasks/${task.id}`, undefined, token, projectId);
  task = { ...task, ...cur.data };
} else if (!task || fresh || (TERMINAL.has(task.status) && opt("reuse", false) === true)) {
  // Always create a new task for a new label. A rerun should pass --new.
  const created = await api("POST", "/tasks", {
    name: `Atlas Parallel Lab · DeepSeek planner · ${label} · ${selected.length} cases`,
    description:
      "真实运行 AtlasParallel/EnterpriseRecall：agent-eval worker → Studio 2.3 asset → QuickJS workflow → 本地受信宿主（DeepSeek 规划、BGE 向量、五路检索、DuckDB/LadybugDB 核账）→ DeepSeek 裁判。Qwen3-4B 由 deepseek-flash 替代。",
    environment_id: manifest.environment.id,
    case_scope: "SELECTED",
    case_ids: selected.map((c) => c.id),
    concurrency: 2,
    qps_limit: 4,
    retry_on_env_error: false,
    max_env_retries: 0,
    retry_backoff_seconds: 0,
    auto_start: true,
    schedule_type: "IMMEDIATE",
  }, token, projectId);
  task = { id: created.data.id, name: created.data.name, status: created.data.status, caseIds: selected.map((c) => c.id), codes: selected.map((c) => c.code), createdAt: new Date().toISOString() };
  writeFileSync(statePath, JSON.stringify({ task }, null, 2) + "\n", "utf8");
  console.log(`TASK CREATED #${task.id} cases=${selected.length} status=${task.status}`);
} else {
  console.log(`TASK REUSE #${task.id} status=${task.status}`);
}

if (!TERMINAL.has(task.status)) {
  const deadline = Date.now() + maxWaitMin * 60_000;
  let dots = 0;
  while (Date.now() < deadline) {
    const r = await api("GET", `/tasks/${task.id}`, undefined, token, projectId);
    task = { ...task, ...r.data };
    writeFileSync(statePath, JSON.stringify({ task }, null, 2) + "\n", "utf8");
    if (TERMINAL.has(task.status)) break;
    if (++dots % 10 === 0) console.log(`  ... #${task.id} ${task.status} completed=${task.completed_cases ?? task.finished_cases ?? "?"}/${task.total_cases ?? selected.length}`);
    await sleep(2000);
  }
  if (!TERMINAL.has(task.status)) {
    // Persist what we have; do not start a second task.
    writeFileSync(statePath, JSON.stringify({ task, timedOut: true }, null, 2) + "\n", "utf8");
    console.log(`TASK TIMEOUT #${task.id} status=${task.status}`);
    process.exitCode = 2;
  }
}

let metrics = {};
try { metrics = (await api("GET", `/tasks/${task.id}/metrics`, undefined, token, projectId)).data; } catch (e) { console.log("METRICS ERR", e.message.slice(0, 200)); }
const execs = asList((await api("GET", `/tasks/${task.id}/executions?latest_per_case=true&page=1&page_size=200`, undefined, token, projectId)).data);
const byCase = new Map(execs.map((e) => [e.case_id, e]));
const details = [];
for (const c of selected) {
  const x = byCase.get(c.id);
  if (!x) { details.push({ code: c.code, caseId: c.id, missing: true }); continue; }
  let detail = null, error = "";
  try { detail = (await api("GET", `/executions/${x.id}`, undefined, token, projectId)).data; } catch (e) { error = e.message.slice(0, 300); }
  details.push({ code: c.code, caseId: c.id, executionId: x.id, executionStatus: x.status, passFlag: x.pass_flag, detail, error });
}
const summary = {
  taskId: task.id,
  status: task.status,
  environment: manifest.environment,
  judge: manifest.judge,
  cases: selected.length,
  metrics: {
    status_distribution: metrics.status_distribution,
    pass_rate: metrics.pass_rate,
    avg_score: metrics.avg_score,
    judge_tokens: metrics.judge_tokens,
    p95_latency_ms: metrics.p95_latency_ms,
    elapsed_seconds: metrics.elapsed_seconds,
  },
  executions: execs.length,
  details,
};
const outPath = join(LAB, `platform-results-${label}.json`);
writeFileSync(outPath, JSON.stringify(summary, null, 2) + "\n", "utf8");
writeFileSync(statePath, JSON.stringify({ task, summary: { taskId: task.id, status: task.status, metrics: summary.metrics, executions: execs.length } }, null, 2) + "\n", "utf8");
console.log(JSON.stringify({ taskId: task.id, status: task.status, metrics: summary.metrics, executions: execs.length, outPath }, null, 2));
for (const d of details) {
  const t = d.detail?.turns?.[0];
  console.log(d.code, "exec", d.executionId, "status", d.executionStatus, "pass", d.passFlag, "answer", String(t?.final_answer ?? "").slice(0, 120), "err", d.detail?.error_message || d.error || "");
}

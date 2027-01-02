// Run real agent-eval tasks against local Studio / Cypher agent / ontology adapter.
// Options:
//   --env CODE             only one environment
//   --codes A,B,C          only selected case codes
//   --rerun                create fresh tasks even if this state file has tasks
//   --state PATH           task state file (default runtime/integration/eval-batch-state.json)
//   --report PATH          markdown report path (default reports/eval-batch-<label>.md)
//   --label LABEL          label used in task/report names
//   --max-wait-min N       per-task wait limit (default 60)
//   --no-poll              create tasks only, do not wait
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BASE,
  login,
  api,
  asList,
  listAll,
  resolveProject,
  resolveJudgeModel,
} from "./eval-client.mjs";
import { TASK_POLICY } from "./env-defs.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const args = process.argv.slice(2);
function opt(name, fallback = undefined) {
  const i = args.indexOf("--" + name);
  if (i < 0) return fallback;
  const next = args[i + 1];
  return next && !next.startsWith("--") ? next : true;
}
const onlyEnv = opt("env");
const codes = opt("codes") ? String(opt("codes")).split(",").map((s) => s.trim()).filter(Boolean) : null;
const rerun = Boolean(opt("rerun", false));
const noPoll = Boolean(opt("no-poll", false));
const maxWaitMin = Number(opt("max-wait-min", 60));
const label = String(opt("label", "full"));
const statePath = resolve(ROOT, String(opt("state", "runtime/integration/eval-batch-state.json")));
const reportPath = resolve(ROOT, String(opt("report", `reports/eval-batch-${label}.md`)));
const setupPath = join(HERE, "eval-setup-state.json");
if (!existsSync(setupPath)) throw new Error("run setup-eval.mjs first: " + setupPath);
const setup = JSON.parse(readFileSync(setupPath, "utf8"));
const manifest = readFileSync(join(HERE, "suite-manifest.jsonl"), "utf8")
  .trim()
  .split(/\r?\n/)
  .map((line) => JSON.parse(line));
const rowByCode = new Map(manifest.map((r) => [r.code, r]));
const caseByCode = new Map(setup.cases.map((c) => [c.code, c]));
let selected = setup.cases.filter((c) => rowByCode.has(c.code));
if (onlyEnv) selected = selected.filter((c) => c.env === onlyEnv);
if (codes) {
  const wanted = new Set(codes);
  selected = selected.filter((c) => wanted.has(c.code));
}
if (!selected.length) throw new Error("no selected cases");
const groups = new Map();
for (const c of selected) {
  if (!groups.has(c.env)) groups.set(c.env, []);
  groups.get(c.env).push(c);
}
let state = existsSync(statePath)
  ? JSON.parse(readFileSync(statePath, "utf8"))
  : { label, tasks: {}, results: [] };
state.label = label;
state.tasks ||= {};
state.results ||= [];

const token = await login();
const project = await resolveProject(token);
const projectId = project.id;
const judge = await resolveJudgeModel(token, projectId);
console.log(`BASE=${BASE} project=${project.code}(${projectId}) judge=${judge.code}(${judge.id})`);

const TERMINAL = new Set(["COMPLETED", "ABORTED", "FAILED"]);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function taskExecutions(taskId) {
  const items = [];
  for (let page = 1; page <= 30; page++) {
    const r = await api(
      "GET",
      `/tasks/${taskId}/executions?latest_per_case=true&page=${page}&page_size=200`,
      undefined,
      token,
      projectId,
    );
    const chunk = asList(r.data);
    items.push(...chunk);
    const total = typeof r.data?.total === "number" ? r.data.total : items.length;
    if (items.length >= total || chunk.length === 0) break;
  }
  return items;
}

function judgeReason(detail) {
  const candidates = [];
  if (detail?.judge_result) {
    const jr = detail.judge_result;
    candidates.push(jr.reason, jr.summary, jr.message);
    if (Array.isArray(jr.details)) candidates.push(...jr.details.map((j) => j.reason));
    if (Array.isArray(jr.judges)) candidates.push(...jr.judges.map((j) => j.reason));
  }
  for (const j of detail?.judges || []) candidates.push(j.reason, j.summary);
  return (
    candidates.find((x) => typeof x === "string" && x.trim()) ||
    (Array.isArray(detail?.judges) && detail.judges.length
      ? JSON.stringify(detail.judges[0]).slice(0, 600)
      : "")
  );
}

async function buildRows(taskId, cases, envCode) {
  const execs = await taskExecutions(taskId);
  const byCase = new Map(execs.map((e) => [e.case_id, e]));
  const rows = [];
  const detailTargets = [];
  for (const c of cases) {
    const x = byCase.get(c.id);
    if (!x) {
      rows.push({
        code: c.code,
        env: envCode,
        suite: c.suite,
        status: "MISSING",
        score: null,
        pass: false,
        answer: "",
        reason: "no execution record returned for this case",
        ruleFails: [],
        executionId: null,
        latency_ms: null,
        judge_tokens: 0,
      });
      continue;
    }
    detailTargets.push({ c, x });
  }
  let cursor = 0;
  async function worker() {
    while (cursor < detailTargets.length) {
      const item = detailTargets[cursor++];
      const { c, x } = item;
      let detail = null;
      let detailError = "";
      try {
        detail = (await api("GET", `/executions/${x.id}`, undefined, token, projectId)).data;
      } catch (error) {
        detailError = error.message.slice(0, 240);
      }
      const turns = detail?.turns || [];
      const finalTurn = turns[turns.length - 1] || null;
      const answer = String(finalTurn?.final_answer || "").replace(/\s+/g, " ").trim();
      const checks = detail?.rule_result?.checks || finalTurn?.rule_check?.checks || [];
      const ruleFails = checks.filter((ch) => !ch.passed).map((ch) => ch.label || ch.type);
      const row = rowByCode.get(c.code);
      rows.push({
        code: c.code,
        env: envCode,
        suite: c.suite,
        name: row?.name || c.code,
        status: detail?.status || x.status,
        score:
          detail?.total_score !== undefined && detail?.total_score !== null
            ? detail.total_score
            : x.total_score ?? null,
        pass:
          detail?.pass_flag !== undefined
            ? Boolean(detail.pass_flag)
            : x.pass_flag !== undefined
              ? Boolean(x.pass_flag)
              : x.status === "PASS",
        answer: answer.slice(0, 900),
        reason: String(judgeReason(detail) || detail?.error_message || detailError || x.error_message || "")
          .replace(/\s+/g, " ")
          .slice(0, 700),
        ruleFails,
        executionId: x.id,
        latency_ms: detail?.latency_ms ?? x.latency_ms ?? null,
        judge_tokens: detail?.judge_tokens ?? 0,
        turns_used: detail?.turns_used ?? x.turns_used ?? null,
        toolCalls: (finalTurn?.tool_calls || []).length,
        category:
          row?.reference?.cat ||
          row?.reference?.theme ||
          row?.reference?.group ||
          row?.group ||
          "",
      });
    }
  }
  await Promise.all(Array.from({ length: Math.min(8, detailTargets.length || 1) }, () => worker()));
  const order = new Map(cases.map((c, i) => [c.code, i]));
  rows.sort((a, b) => (order.get(a.code) ?? 0) - (order.get(b.code) ?? 0));
  return rows;
}

const summary = [];
for (const [envCode, cases] of groups) {
  const env = setup.environments[envCode];
  if (!env?.id) throw new Error("missing environment id for " + envCode);
  const wantedIds = cases.map((c) => c.id).sort((a, b) => a - b);
  let task = state.tasks[envCode];
  const sameTask =
    task &&
    Array.isArray(task.case_ids) &&
    JSON.stringify([...task.case_ids].sort((a, b) => a - b)) === JSON.stringify(wantedIds);
  if (!sameTask || rerun) {
    const policy = TASK_POLICY[envCode] || { concurrency: 2, qps_limit: 4 };
    const name = `Atlas Lab · ${label} · ${envCode} (${cases.length})`;
    const r = await api(
      "POST",
      "/tasks",
      {
        name,
        description:
          "真实运行 local Atlas lab：agent-eval worker → 被测环境 → DeepSeek 裁判；用例来自 suite-manifest.jsonl",
        environment_id: env.id,
        case_scope: "SELECTED",
        case_ids: cases.map((c) => c.id),
        concurrency: policy.concurrency,
        qps_limit: policy.qps_limit,
        retry_on_env_error: true,
        max_env_retries: 2,
        auto_start: true,
        schedule_type: "IMMEDIATE",
      },
      token,
      projectId,
    );
    task = {
      id: r.data.id,
      name,
      envCode,
      envId: env.id,
      case_ids: cases.map((c) => c.id),
      status: r.data.status,
      createdAt: new Date().toISOString(),
      selectedCodes: cases.map((c) => c.code),
    };
    state.tasks[envCode] = task;
    writeFileSync(statePath, JSON.stringify(state, null, 2) + "\n", "utf8");
    console.log(`TASK CREATED #${task.id} ${envCode} cases=${cases.length}`);
  } else {
    console.log(`TASK REUSE #${task.id} ${envCode} cases=${cases.length} status=${task.status}`);
  }

  if (!noPoll) {
    const deadline = Date.now() + maxWaitMin * 60_000;
    let current = task;
    let dots = 0;
    while (Date.now() < deadline) {
      const r = await api("GET", `/tasks/${task.id}`, undefined, token, projectId);
      current = r.data;
      task.status = current.status;
      task.total_cases = current.total_cases;
      task.completed_cases = current.completed_cases ?? current.finished_cases;
      if (TERMINAL.has(current.status)) break;
      if (++dots % 15 === 0) {
        console.log(
          `  ... ${envCode} #${task.id} ${current.status} completed=${current.completed_cases ?? "?"}/${current.total_cases ?? cases.length}`,
        );
      }
      await sleep(2000);
    }
    if (!TERMINAL.has(task.status)) {
      console.log(`TASK TIMEOUT #${task.id} ${envCode} status=${task.status}`);
      state.tasks[envCode] = task;
      writeFileSync(statePath, JSON.stringify(state, null, 2) + "\n", "utf8");
      process.exitCode = 2;
      break;
    }
  }

  if (TERMINAL.has(task.status)) {
    let metrics = {};
    try {
      metrics = (await api("GET", `/tasks/${task.id}/metrics`, undefined, token, projectId)).data;
    } catch (error) {
      console.log(`METRICS ERROR #${task.id}: ${error.message.slice(0, 200)}`);
    }
    task.metrics = metrics;
    const rows = await buildRows(task.id, cases, envCode);
    task.rows = rows;
    task.finishedAt = new Date().toISOString();
    const pass = rows.filter((r) => r.status === "PASS").length;
    const failed = rows.filter((r) => r.status === "FAIL").length;
    const errors = rows.filter((r) => !["PASS", "FAIL", "MISSING"].includes(r.status)).length;
    const scored = rows.filter((r) => typeof r.score === "number");
    const avg = scored.length ? scored.reduce((n, r) => n + r.score, 0) / scored.length : null;
    const summaryRow = {
      envCode,
      taskId: task.id,
      status: task.status,
      cases: rows.length,
      pass,
      fail: failed,
      errors,
      avgScore: avg,
      judgeTokens: rows.reduce((n, r) => n + (r.judge_tokens || 0), 0),
      elapsedSeconds: metrics.elapsed_seconds ?? null,
      metrics: {
        status_distribution: metrics.status_distribution,
        pass_rate: metrics.pass_rate,
        avg_score: metrics.avg_score,
        judge_tokens: metrics.judge_tokens,
        p95_latency_ms: metrics.p95_latency_ms,
        elapsed_seconds: metrics.elapsed_seconds,
      },
      rows,
    };
    summary.push(summaryRow);
    state.tasks[envCode] = task;
    writeFileSync(statePath, JSON.stringify(state, null, 2) + "\n", "utf8");
    console.log(
      `TASK DONE #${task.id} ${envCode} ${task.status} pass=${pass} fail=${failed} err=${errors} avg=${avg === null ? "-" : avg.toFixed(2)}`,
    );
    for (const f of rows.filter((r) => r.status !== "PASS")) {
      console.log(
        `  NOT PASS ${f.code} ${f.status} score=${f.score ?? "-"} rule=${f.ruleFails.join("、") || "-"} why=${(f.reason || f.answer).slice(0, 140)}`,
      );
    }
  }
}

if (!noPoll && !process.exitCode) {
  // Build a report from all tasks recorded in this state file.
  const allSummaries = [];
  for (const [envCode, task] of Object.entries(state.tasks)) {
    if (!task.rows) continue;
    const rows = task.rows;
    const pass = rows.filter((r) => r.status === "PASS").length;
    const failed = rows.filter((r) => r.status === "FAIL").length;
    const errors = rows.filter((r) => !["PASS", "FAIL", "MISSING"].includes(r.status)).length;
    const scored = rows.filter((r) => typeof r.score === "number");
    const avg = scored.length ? scored.reduce((n, r) => n + r.score, 0) / scored.length : null;
    allSummaries.push({
      envCode,
      taskId: task.id,
      status: task.status,
      cases: rows.length,
      pass,
      fail: failed,
      errors,
      avgScore: avg,
      judgeTokens: rows.reduce((n, r) => n + (r.judge_tokens || 0), 0),
      elapsedSeconds: task.metrics?.elapsed_seconds ?? null,
      rows,
    });
  }
  const allRows = allSummaries.flatMap((s) => s.rows);
  const total = allRows.length;
  const passed = allRows.filter((r) => r.status === "PASS").length;
  const failed = allRows.filter((r) => r.status === "FAIL").length;
  const errored = allRows.filter((r) => !["PASS", "FAIL", "MISSING"].includes(r.status)).length;
  const avgAll = allRows.filter((r) => typeof r.score === "number");
  const avg = avgAll.length ? avgAll.reduce((n, r) => n + r.score, 0) / avgAll.length : null;
  const now = new Date().toISOString();
  const lines = [];
  lines.push(`# Atlas 本地真实批跑报告（${label}）`);
  lines.push("");
  lines.push(`- 生成时间：${now}`);
  lines.push(`- agent-eval API：${BASE}`);
  lines.push(`- 项目：${project.code} (#${projectId})；裁判模型：${judge.code} / ${judge.model_name} (#${judge.id})`);
  lines.push(`- 用例总数：${total}；PASS：${passed}；FAIL：${failed}；ERROR/其他：${errored}；平均分：${avg === null ? "-" : avg.toFixed(2)}`);
  lines.push(`- 判定口径：所有步骤真实执行（DeepSeek 模型、Studio/查询服务、评测 worker/DB/Redis）；资产、本体与数据为仿真。`);
  lines.push("");
  lines.push("## 按环境汇总");
  lines.push("");
  lines.push("| 任务 | 环境 | 用例 | PASS | FAIL | ERROR | 平均分 | 裁判 tokens | 耗时(s) | 任务状态 |");
  lines.push("| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |");
  for (const s of allSummaries) {
    lines.push(
      `| #${s.taskId} | ${s.envCode} | ${s.cases} | ${s.pass} | ${s.fail} | ${s.errors} | ${s.avgScore === null ? "-" : s.avgScore.toFixed(2)} | ${s.judgeTokens} | ${s.elapsedSeconds === null ? "-" : Math.round(s.elapsedSeconds)} | ${s.status} |`,
    );
  }
  const suiteMap = new Map();
  for (const r of allRows) {
    if (!suiteMap.has(r.suite)) suiteMap.set(r.suite, { total: 0, pass: 0 });
    const x = suiteMap.get(r.suite);
    x.total++;
    if (r.status === "PASS") x.pass++;
  }
  lines.push("");
  lines.push("## 按用例套件汇总");
  lines.push("");
  lines.push("| 套件 | 用例 | PASS | 通过率 |");
  lines.push("| --- | ---: | ---: | ---: |");
  for (const [suite, x] of suiteMap) {
    lines.push(`| ${suite} | ${x.total} | ${x.pass} | ${((x.pass / x.total) * 100).toFixed(1)}% |`);
  }
  const groupMap = new Map();
  for (const r of allRows) {
    const key = `${r.suite} / ${r.category || "(未分组)"}`;
    if (!groupMap.has(key)) groupMap.set(key, { total: 0, pass: 0 });
    const x = groupMap.get(key);
    x.total++;
    if (r.status === "PASS") x.pass++;
  }
  lines.push("");
  lines.push("## 按问法/业务分组");
  lines.push("");
  lines.push("| 套件 / 分组 | 用例 | PASS | 通过率 |");
  lines.push("| --- | ---: | ---: | ---: |");
  for (const [key, x] of groupMap) {
    lines.push(`| ${key} | ${x.total} | ${x.pass} | ${((x.pass / x.total) * 100).toFixed(1)}% |`);
  }
  const cypher = allRows.filter((r) => r.suite === "cypher" || r.suite === "cypher-real");
  if (cypher.length) {
    lines.push("");
    lines.push("## Cypher 真实使用场景分类");
    lines.push("");
    lines.push("| 类别 | 用例 | PASS |");
    lines.push("| --- | ---: | ---: |");
    const cats = new Map();
    for (const r of cypher) {
      const key = r.category || "(未分类)";
      if (!cats.has(key)) cats.set(key, { total: 0, pass: 0 });
      const x = cats.get(key);
      x.total++;
      if (r.status === "PASS") x.pass++;
    }
    for (const [cat, x] of cats) lines.push(`| ${cat} | ${x.total} | ${x.pass} |`);
  }
  const studioRows = allRows.filter((r) => r.suite === "studio");
  if (studioRows.length) {
    lines.push("");
    lines.push("## Studio 真实 Agent 结果");
    lines.push("");
    lines.push("| 用例 | 环境 | 状态 | 得分 | 耗时(ms) | 工具步骤数 | 回答摘要 |");
    lines.push("| --- | --- | --- | ---: | ---: | ---: | --- |");
    for (const r of studioRows) {
      lines.push(
        `| ${r.code} | ${r.env} | ${r.status} | ${r.score ?? "-"} | ${r.latency_ms === null ? "-" : Math.round(r.latency_ms)} | ${r.toolCalls ?? "-"} | ${String(r.answer || "").replaceAll("|", "\\|").slice(0, 150)} |`,
      );
    }
  }
  const bad = allRows.filter((r) => r.status !== "PASS");
  lines.push("");
  lines.push("## 未通过明细");
  lines.push("");
  if (!bad.length) {
    lines.push("无。");
  } else {
    lines.push("| 用例 | 环境 | 状态 | 得分 | 规则失败 | 原因/回答 | 执行 ID |");
    lines.push("| --- | --- | --- | ---: | --- | --- | ---: |");
    for (const f of bad) {
      const why = (f.ruleFails.length ? "规则：" + f.ruleFails.join("、") + "；" : "") + (f.reason || f.answer);
      lines.push(
        `| ${f.code} | ${f.env} | ${f.status} | ${f.score ?? "-"} | ${f.ruleFails.join("、") || "-"} | ${String(why).replaceAll("|", "\\|").slice(0, 240)} | ${f.executionId ?? "-"} |`,
      );
    }
  }
  lines.push("");
  lines.push("## 说明");
  lines.push("");
  lines.push("- 本报告由 `runtime/integration/run-batch.mjs` 从 agent-eval 的任务、执行明细和指标接口回收生成，未伪造数据。");
  lines.push("- 402 条清单排除了 4 条仅存于旧批跑结果、没有源定义的 Studio 用例（BN-006..009），也未纳入需要另一套批量协议的 Hybrid-Billing 880 条设计用例；详见 reports/design-vs-code.md。");
  lines.push("- 完整逐题结果（答案、裁判理由、规则检查、执行 ID）保存在对应 state JSON 中，可按执行 ID 在 agent-eval 界面复核。");
  mkdirSync(dirname(reportPath), { recursive: true });
  writeFileSync(reportPath, lines.join("\n") + "\n", "utf8");
  state.generatedAt = now;
  state.overall = {
    total,
    passed,
    failed,
    errored,
    avgScore: avg,
    byEnv: allSummaries.map(({ rows, ...rest }) => rest),
  };
  state.results = allSummaries;
  writeFileSync(statePath, JSON.stringify(state, null, 2) + "\n", "utf8");
  console.log(`REPORT ${reportPath}`);
  console.log(`OVERALL total=${total} pass=${passed} fail=${failed} error=${errored} avg=${avg === null ? "-" : avg.toFixed(2)}`);
}

// Read-only final acceptance check for the local Atlas lab. Prints only aggregate/
// health info and never reads or prints model credentials.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BASE,
  PROJECT_CODE,
  login,
  api,
  asList,
  listAll,
  resolveProject,
  resolveJudgeModel,
} from "./eval-client.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const checks = [];
const check = (name, ok, detail) => {
  checks.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? "PASS" : "FAIL"} | ${name} | ${detail}`);
};

async function safeJson(url, opts = {}) {
  try {
    const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(15_000) });
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { data = text; }
    return { ok: res.ok, status: res.status, data };
  } catch (error) {
    return { ok: false, status: 0, error: error.message };
  }
}

// --- HTTP health -----------------------------------------------------------------
const health = await safeJson("http://127.0.0.1:8000/health/ready");
check("agent-eval API ready", health.ok && health.data.status === "ready", `HTTP ${health.status}`);
const apiHealth = await safeJson("http://127.0.0.1:8000/health");
check("agent-eval API health", apiHealth.ok && apiHealth.data.status === "ok", JSON.stringify(apiHealth.data));
const ui = await safeJson("http://127.0.0.1:5173/");
check("agent-eval frontend", ui.ok && /<div id=["']app["']>|<title>/.test(String(ui.data)), `HTTP ${ui.status}`);
const uiProxy = await safeJson("http://127.0.0.1:5173/health");
check("frontend -> API proxy", uiProxy.ok && uiProxy.data.status === "ok", `HTTP ${uiProxy.status}`);
const studio = await safeJson("http://127.0.0.1:3000/api/state", { headers: { "X-Atlas": "1" } });
check(
  "AgentStudio state",
  studio.ok && studio.data.projects?.length === 4 && studio.data.models?.some((m) => m.name === "deepseek-v41-flash-1214"),
  studio.ok
    ? `projects=${studio.data.projects.length} models=${studio.data.models.length} runs=${studio.data.runs.length} libraries=${studio.data.libraries.length}`
    : `HTTP ${studio.status}`,
);
const queryHealth = {};
for (const port of [8004, 8005, 8006, 8007]) {
  const h = await safeJson(`http://127.0.0.1:${port}/health`);
  queryHealth[port] = h.ok ? h.data : { error: h.error || `HTTP ${h.status}` };
  check(`query service ${port}`, h.ok && (h.data.status === "ok" || h.data.status === "ok"), h.ok ? `service=${h.data.service} nodes=${h.data.nodes ?? "-"} tables=${h.data.tables ?? "-"}` : `HTTP ${h.status}`);
}

// --- agent-eval objects -----------------------------------------------------------
const token = await login();
const project = await resolveProject(token);
const projectId = project.id;
check("project", project.code === PROJECT_CODE && projectId === 7, `${project.code} #${projectId} stage=${project.stage}`);
const judge = await resolveJudgeModel(token, projectId);
check(
  "judge model",
  judge.id === 10 && judge.code === "DEEPSEEK-FLASH-JUDGE" && judge.model_name === "deepseek-flash" && judge.role === "JUDGE",
  `#${judge.id} ${judge.code} model=${judge.model_name} base=${judge.base_url} role=${judge.role}`,
);
const envs = (await listAll("/environments", token, projectId)).items;
const coreEnvCodes = ["STUDIO-ENTERPRISE-BILLING", "TELECOM-CYPHER-AGENT"];
const realEnvs = envs.filter((e) => coreEnvCodes.includes(e.code));
const ontoEnvs = envs.filter((e) => e.code.startsWith("ONTO-"));
const legacyEnvs = envs.filter((e) => ["STUDIO-TELECOM-BN", "STUDIO-TELECOM-AR"].includes(e.code));
check(
  "active environments (real usage only; legacy/ONTO removed)",
  realEnvs.length === 2 &&
    realEnvs.every((e) => e.last_health_status === "UP") &&
    ontoEnvs.length === 0 &&
    legacyEnvs.length === 0 &&
    envs.length === 3,
  `${realEnvs.length}/2 active real environments UP; total envs=${envs.length} (includes 1 smoke); ONTO envs=${ontoEnvs.length}; legacy tool-probe envs=${legacyEnvs.length}`,
);
const cases = (await listAll("/cases", token, projectId)).items;
const coreEnvIds = new Set(realEnvs.map((e) => e.id));
const realCases = cases.filter((c) => coreEnvIds.has(c.environment_id));
const bogusCases = cases.filter(
  (c) =>
    String(c.code).startsWith("ONTO") ||
    String(c.code).startsWith("STUDIO-") ||
    /^(amount|direct|instance|reverse|multi|guard|path|catalog)-/.test(c.code),
);
const enterpriseCases = realCases.filter((c) => String(c.code).startsWith("EN-"));
const cypherCases = realCases.filter((c) => String(c.code).startsWith("CYPHER-"));
const deepseekBound = realCases.filter((c) => (c.judge_model_ids || []).includes(judge.id)).length;
check(
  "active real-usage cases (Enterprise 24 + Cypher 76) bound to DeepSeek judge",
  realCases.length === 100 &&
    enterpriseCases.length === 24 &&
    cypherCases.length === 76 &&
    deepseekBound === 100 &&
    bogusCases.length === 0 &&
    cases.length === 101,
  `total active cases=${cases.length} (100 real + 1 smoke); Enterprise=${enterpriseCases.length}; Cypher=${cypherCases.length}; legacy/ONTO active cases=${bogusCases.length}; bound to judge #10=${deepseekBound}`,
);

// --- task statuses and baseline/retry state --------------------------------------
const full = JSON.parse(readFileSync(join(HERE, "eval-batch-state.json"), "utf8"));
const retry = JSON.parse(readFileSync(join(HERE, "eval-retry-state.json"), "utf8"));
const { items: activeTasks } = await listAll("/tasks", token, projectId, 200);
const taskStatuses = activeTasks.map((t) => ({
  id: t.id,
  env: t.environment_id,
  status: t.status,
  total: t.total_cases,
}));
const removedEnvIds = new Set([22, 23, 25, 26, 27, 28, 29, 30]);
const activeEnvIds = new Set(realEnvs.map((e) => e.id));
check(
  "all remaining tasks COMPLETED; no legacy/ONTO task or env remains",
  activeTasks.length >= 3 &&
    activeTasks.every((t) => t.status === "COMPLETED" && !removedEnvIds.has(t.environment_id)) &&
    activeTasks.some((t) => t.environment_id === 24) &&
    activeTasks.some((t) => t.environment_id === 32),
  taskStatuses.map((t) => `#${t.id}:${t.status}`).join(" "),
);
const baseline = full.overall;
const retryOverall = retry.overall;
const effective = {
  total: baseline.total,
  pass: baseline.passed + retryOverall.passed,
  businessFail: baseline.failed,
  unresolvedError: baseline.errored - retryOverall.passed,
  avgScore: baseline.avgScore,
};
check(
  "archived 402-case baseline counts (historical report)",
  baseline.total === 402 && baseline.passed === 399 && baseline.failed === 2 && baseline.errored === 1,
  `${baseline.passed} PASS / ${baseline.failed} FAIL / ${baseline.errored} ERROR; avg=${baseline.avgScore.toFixed(2)}`,
);
check(
  "archived targeted retry of infra-error case",
  retryOverall.total === 1 && retryOverall.passed === 1,
  `task #${retry.results[0].taskId} ${retry.results[0].rows[0].code} ${retry.results[0].rows[0].status} score=${retry.results[0].rows[0].score}`,
);
check(
  "archived effective outcome",
  effective.pass === 400 && effective.businessFail === 2 && effective.unresolvedError === 0,
  `${effective.pass}/${effective.total} passed; ${effective.businessFail} real model-behavior failures; ${effective.unresolvedError} unresolved errors`,
);

// --- reports / state files --------------------------------------------------------
const deliverables = [
  "README.md",
  "reports/eval-batch-full.md",
  "reports/eval-retry-error.md",
  "reports/pilot-batch.md",
  "reports/design-vs-code.md",
  "reports/studio-runtime.md",
  "reports/eval-infra.md",
  "reports/query-services.md",
  "reports/pg-window-fix.md",
  "reports/onto-case-removal.md",
  "reports/real-usage-suite.md",
  "reports/eval-batch-usage.md",
  "runtime/integration/suite-manifest.jsonl",
  "runtime/integration/eval-setup-state.json",
  "runtime/integration/eval-batch-state.json",
  "runtime/integration/eval-batch-usage-state.json",
  "runtime/integration/archive/suite-manifest-402-before-onto-removal.jsonl",
  "runtime/integration/archive/onto-removed-backup.json",
  "runtime/integration/archive/legacy-tests-before-usage-rebuild.json",
];
for (const rel of deliverables) check(`file ${rel}`, existsSync(join(ROOT, rel)), existsSync(join(ROOT, rel)) ? "exists" : "missing");

const result = {
  checkedAt: new Date().toISOString(),
  apiBase: BASE,
  project: { id: projectId, code: project.code, stage: project.stage },
  judge: { id: judge.id, code: judge.code, model: judge.model_name, baseUrl: judge.base_url },
  studio: {
    projects: studio.data.projects.map((p) => p.name),
    models: studio.data.models.map((m) => m.name),
    libraries: studio.data.libraries.map((l) => l.name),
    runs: studio.data.runs.length,
    lastRunError: studio.data.runs[0]?.error || "",
  },
  queryHealth,
  active: {
    environments: envs.map((e) => `${e.id}:${e.code}`),
    cases: cases.length,
    realCases: realCases.length,
    casesByEnv: Object.fromEntries(realEnvs.map((e) => [e.code, realCases.filter((c) => c.environment_id === e.id).length])),
    tasks: taskStatuses.map((t) => `#${t.id}:${t.status}`),
  },
  taskStatuses,
  archived: {
    baseline: { ...baseline, byEnv: baseline.byEnv },
    retry: retryOverall,
    effective,
  },
  checks,
  failures: full.results.flatMap((s) => s.rows).filter((r) => r.status !== "PASS").map((r) => ({ code: r.code, env: r.env, status: r.status, score: r.score, ruleFails: r.ruleFails, reason: r.reason.slice(0, 300) })),
};
writeFileSync(join(HERE, "final-verification.json"), JSON.stringify(result, null, 2) + "\n", "utf8");
const failed = checks.filter((c) => !c.ok);
console.log(`CHECKS ${checks.length - failed.length}/${checks.length} passed`);
if (failed.length) process.exitCode = 1;

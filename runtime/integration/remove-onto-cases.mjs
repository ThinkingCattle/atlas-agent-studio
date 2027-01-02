// Remove all synthetic ONTO-* fixture cases/environments from agent-eval project 7.
// Keeps Studio + Cypher real cases and their task history.
// 1) backups all ONTO cases/envs/tasks/execution summaries under runtime/integration/archive/
// 2) soft-deletes ONTO cases (platform recycle bin)
// 3) hard-deletes ONTO-only tasks (required before env physical deletion)
// 4) physically deletes the 6 ONTO environments
// Run with --execute to apply; without it only previews and writes nothing.
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { login, api, listAll, resolveProject, asList } from "./eval-client.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const EXECUTE = process.argv.includes("--execute");
const PROJECT_ID = 7;
const token = await login();
const project = await resolveProject(token);
if (project.id !== PROJECT_ID) throw new Error("unexpected project " + project.id + " expected 7");

const envs = (await listAll("/environments", token, PROJECT_ID)).items;
const ontoEnvs = envs.filter((e) => e.code.startsWith("ONTO-")).sort((a, b) => a.id - b.id);
const ontoEnvIds = new Set(ontoEnvs.map((e) => e.id));
const cases = (await listAll("/cases", token, PROJECT_ID)).items;
const ontoCases = cases.filter((c) => ontoEnvIds.has(c.environment_id));
const { items: tasks } = await listAll("/tasks", token, PROJECT_ID, 200);
const ontoTasks = tasks.filter((t) => ontoEnvIds.has(t.environment_id));

console.log("PREVIEW", {
  ontoEnvironments: ontoEnvs.map((e) => `${e.id}:${e.code}`),
  ontoCases: ontoCases.length,
  ontoTasks: ontoTasks.map((t) => `${t.id}:${t.status}:${t.total_cases}`),
  activeEnvs: envs.length,
  activeCases: cases.length,
  activeTasks: tasks.length,
});
const blockers = ontoTasks.filter((t) => ["RUNNING", "PENDING", "SCHEDULED"].includes(t.status));
if (blockers.length) throw new Error("ONTO tasks are not terminal: " + blockers.map((t) => t.id).join(","));
if (ontoEnvs.length !== 6 || ontoCases.length !== 297) {
  throw new Error(`unexpected scope: envs=${ontoEnvs.length} cases=${ontoCases.length}; refusing`);
}

if (!EXECUTE) {
  console.log("DRY RUN: add --execute to back up and delete");
  process.exit(0);
}

const archiveDir = join(HERE, "archive");
mkdirSync(archiveDir, { recursive: true });
const removedAt = new Date().toISOString();

// Save the original manifests/states before the active suite shrinks.
for (const [src, dst] of [
  [join(HERE, "suite-manifest.jsonl"), "suite-manifest-402-before-onto-removal.jsonl"],
  [join(HERE, "suite-summary.json"), "suite-summary-402-before-onto-removal.json"],
  [join(HERE, "eval-setup-state.json"), "eval-setup-state-402-before-onto-removal.json"],
]) {
  if (existsSync(src)) copyFileSync(src, join(archiveDir, dst));
}

// Full export of ONTO cases/environments and task/execution summaries.
const exportedTasks = [];
for (const task of ontoTasks) {
  const detail = (await api("GET", `/tasks/${task.id}`, undefined, token, PROJECT_ID)).data;
  const executions = [];
  for (let page = 1; page <= 20; page++) {
    const r = await api(
      "GET",
      `/tasks/${task.id}/executions?page=${page}&page_size=200`,
      undefined,
      token,
      PROJECT_ID,
    );
    const chunk = asList(r.data);
    executions.push(...chunk);
    const total = typeof r.data?.total === "number" ? r.data.total : executions.length;
    if (executions.length >= total || !chunk.length) break;
  }
  exportedTasks.push({ task: detail, executions });
  console.log(`BACKUP task #${task.id} executions=${executions.length}`);
}
writeFileSync(
  join(archiveDir, "onto-removed-backup.json"),
  JSON.stringify(
    {
      removedAt,
      project: { id: PROJECT_ID, code: project.code },
      note: "Backup before removing synthetic ONTO-* fixtures at user request. Reports and runtime state retain full 402-case baseline.",
      environments: ontoEnvs,
      cases: ontoCases,
      tasks: exportedTasks,
    },
    null,
    2,
  ) + "\n",
  "utf8",
);
console.log(`BACKUP written: ${join(archiveDir, "onto-removed-backup.json")}`);

// 1) Soft-delete cases in one batch (platform's delete API; goes to recycle bin).
const caseIds = ontoCases.map((c) => c.id);
const preview = await api(
  "POST",
  "/cases/batch-delete",
  { ids: caseIds, dry_run: true },
  token,
  PROJECT_ID,
);
console.log("CASE DELETE PREVIEW", JSON.stringify(preview.data));
const delCases = await api(
  "POST",
  "/cases/batch-delete",
  { ids: caseIds, dry_run: false },
  token,
  PROJECT_ID,
);
console.log("CASE DELETE RESULT", JSON.stringify(delCases.data));
if (Number(delCases.data?.deleted) !== ontoCases.length) {
  throw new Error(`case delete mismatch: ${JSON.stringify(delCases.data)}`);
}

// 2) Hard-delete ONTO-only tasks (removes their executions/traces from the platform; backup above).
const taskErrors = [];
for (const taskId of ontoTasks.map((t) => t.id)) {
  try {
    const r = await api("DELETE", `/tasks/${taskId}`, undefined, token, PROJECT_ID);
    console.log(`TASK DELETED #${taskId}: ${r.data?.message || "ok"}`);
  } catch (error) {
    taskErrors.push({ taskId, error: error.message });
    console.log(`TASK DELETE ERROR #${taskId}: ${error.message.slice(0, 240)}`);
  }
}

// 3) Physically delete the 6 ONTO environments (now unreferenced).
const envErrors = [];
for (const env of ontoEnvs) {
  try {
    const r = await api("DELETE", `/environments/${env.id}`, undefined, token, PROJECT_ID);
    console.log(`ENV DELETED ${env.code} (#${env.id}): ${r.data?.message || "ok"}`);
  } catch (error) {
    envErrors.push({ envId: env.id, code: env.code, error: error.message });
    console.log(`ENV DELETE ERROR ${env.code}: ${error.message.slice(0, 240)}`);
  }
}

// 4) Post-check active objects.
const envsAfter = (await listAll("/environments", token, PROJECT_ID)).items;
const casesAfter = (await listAll("/cases", token, PROJECT_ID)).items;
const { items: tasksAfter } = await listAll("/tasks", token, PROJECT_ID, 200);
const remainingByEnv = {};
for (const c of casesAfter) {
  const e = envsAfter.find((x) => x.id === c.environment_id);
  const key = e?.code || `env#${c.environment_id}`;
  remainingByEnv[key] = (remainingByEnv[key] || 0) + 1;
}
const summary = {
  removedAt,
  removed: {
    environments: ontoEnvs.map((e) => ({ id: e.id, code: e.code })),
    cases: ontoCases.length,
    tasks: ontoTasks.map((t) => t.id),
  },
  taskErrors,
  envErrors,
  remaining: {
    environments: envsAfter.map((e) => `${e.id}:${e.code}`),
    cases: casesAfter.length,
    casesByEnv: remainingByEnv,
    tasks: tasksAfter.map((t) => `${t.id}:${t.status}`),
  },
  backup: "runtime/integration/archive/onto-removed-backup.json",
};
writeFileSync(join(HERE, "onto-removal-result.json"), JSON.stringify(summary, null, 2) + "\n", "utf8");
console.log("RESULT", JSON.stringify(summary, null, 2));
if (taskErrors.length || envErrors.length) process.exitCode = 1;

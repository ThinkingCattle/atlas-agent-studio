// Retire test-function-style cases before switching the active lab suite to real
// user questions:
//   - 7 Studio TelecomAtlas BillingNavigator/AmountReview tool probes (+ their envs/tasks)
//   - 22 Cypher clarity / safety-refusal / not-found probes (env stays, now 76 cases)
// Backs up all removed objects/executions under runtime/integration/archive/.
// Run --execute to apply; otherwise preview only.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { login, api, listAll, resolveProject, asList } from "./eval-client.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const EXECUTE = process.argv.includes("--execute");
const PROJECT_ID = 7;
const RETIRED_CYPHER_CATS = new Set(["澄清", "安全拒绝", "不存在空结果"]);
const oldManifest = readFileSync(join(HERE, "archive", "suite-manifest-105-before-usage-rebuild.jsonl"), "utf8")
  .trim()
  .split(/\r?\n/)
  .map((line) => JSON.parse(line));
const studioCodes = new Set(oldManifest.filter((r) => r.suite === "studio").map((r) => r.code));
const retiredCypherCodes = new Set(
  oldManifest
    .filter((r) => (r.suite === "cypher" || r.suite === "cypher-real") && RETIRED_CYPHER_CATS.has(r.reference?.cat))
    .map((r) => r.code),
);
console.log("expected", { studioCodes: [...studioCodes], retiredCypher: retiredCypherCodes.size });

const token = await login();
const project = await resolveProject(token);
if (project.id !== PROJECT_ID) throw new Error("unexpected project");
const envs = (await listAll("/environments", token, PROJECT_ID)).items;
const cases = (await listAll("/cases", token, PROJECT_ID)).items;
const { items: tasks } = await listAll("/tasks", token, PROJECT_ID, 200);
const legacyEnvs = envs.filter((e) => ["STUDIO-TELECOM-BN", "STUDIO-TELECOM-AR"].includes(e.code));
const legacyEnvIds = new Set(legacyEnvs.map((e) => e.id));
const studioCases = cases.filter((c) => studioCodes.has(c.code));
const cypherRetired = cases.filter((c) => retiredCypherCodes.has(c.code));
const legacyTasks = tasks.filter((t) => legacyEnvIds.has(t.environment_id));
const casesToDelete = [...studioCases, ...cypherRetired];
console.log("PREVIEW", {
  legacyEnvs: legacyEnvs.map((e) => `${e.id}:${e.code}`),
  studioCases: studioCases.length,
  retiredCypherCases: cypherRetired.length,
  legacyTasks: legacyTasks.map((t) => `${t.id}:${t.status}:${t.name}`),
  activeEnvs: envs.length,
  activeCases: cases.length,
  activeTasks: tasks.length,
});
const blockers = legacyTasks.filter((t) => ["RUNNING", "PENDING", "SCHEDULED"].includes(t.status));
if (blockers.length) throw new Error("legacy tasks not terminal: " + blockers.map((t) => t.id).join(","));
if (legacyEnvs.length !== 2 || studioCases.length !== 7 || cypherRetired.length !== 22) {
  throw new Error(`unexpected scope: envs=${legacyEnvs.length} studio=${studioCases.length} cypher=${cypherRetired.length}`);
}
if (!EXECUTE) {
  console.log("DRY RUN: add --execute to back up and delete");
  process.exit(0);
}

const archiveDir = join(HERE, "archive");
mkdirSync(archiveDir, { recursive: true });
const retiredAt = new Date().toISOString();
const exportedTasks = [];
for (const task of legacyTasks) {
  const detail = (await api("GET", `/tasks/${task.id}`, undefined, token, PROJECT_ID)).data;
  const executions = [];
  for (let page = 1; page <= 20; page++) {
    const r = await api("GET", `/tasks/${task.id}/executions?page=${page}&page_size=200`, undefined, token, PROJECT_ID);
    const chunk = asList(r.data);
    executions.push(...chunk);
    const total = typeof r.data?.total === "number" ? r.data.total : executions.length;
    if (executions.length >= total || !chunk.length) break;
  }
  exportedTasks.push({ task: detail, executions });
  console.log(`BACKUP legacy task #${task.id} executions=${executions.length}`);
}
writeFileSync(
  join(archiveDir, "legacy-tests-before-usage-rebuild.json"),
  JSON.stringify(
    {
      retiredAt,
      project: { id: PROJECT_ID, code: project.code },
      note:
        "Retired test-function-style cases at the user's request. Active suite is now real-user monthly billing + ordinary telecom business questions.",
      environments: legacyEnvs,
      cases: casesToDelete,
      tasks: exportedTasks,
    },
    null,
    2,
  ) + "\n",
  "utf8",
);

// Soft-delete retired cases.
const ids = casesToDelete.map((c) => c.id);
const del = await api("POST", "/cases/batch-delete", { ids, dry_run: false }, token, PROJECT_ID);
console.log("CASE DELETE", JSON.stringify(del.data));
if (Number(del.data?.deleted) !== casesToDelete.length) throw new Error("case delete count mismatch");

// Delete tasks bound to retired Studio tool-probe environments, then environments.
for (const task of legacyTasks) {
  const r = await api("DELETE", `/tasks/${task.id}`, undefined, token, PROJECT_ID);
  console.log(`TASK DELETED #${task.id}: ${r.data?.message || "ok"}`);
}
for (const env of legacyEnvs) {
  const r = await api("DELETE", `/environments/${env.id}`, undefined, token, PROJECT_ID);
  console.log(`ENV DELETED ${env.code}: ${r.data?.message || "ok"}`);
}

const envsAfter = (await listAll("/environments", token, PROJECT_ID)).items;
const casesAfter = (await listAll("/cases", token, PROJECT_ID)).items;
const { items: tasksAfter } = await listAll("/tasks", token, PROJECT_ID, 200);
const summary = {
  retiredAt,
  removed: {
    environments: legacyEnvs.map((e) => ({ id: e.id, code: e.code })),
    studioCases: studioCases.map((c) => c.code),
    cypherCases: cypherRetired.map((c) => c.code),
    tasks: legacyTasks.map((t) => t.id),
  },
  backup: "runtime/integration/archive/legacy-tests-before-usage-rebuild.json",
  remaining: {
    environments: envsAfter.map((e) => `${e.id}:${e.code}`),
    cases: casesAfter.length,
    tasks: tasksAfter.map((t) => `${t.id}:${t.status}`),
  },
};
writeFileSync(join(HERE, "legacy-test-retirement-result.json"), JSON.stringify(summary, null, 2) + "\n", "utf8");
console.log("RESULT", JSON.stringify(summary, null, 2));

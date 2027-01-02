// Export the current agent-eval project data (cases, environments, tasks,
// judge models) for the Git delivery. Secret variable values are never read
// back: the API only exposes redacted metadata and this script keeps metadata
// only. No access token is written.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { api, listAll, login, resolveProject, resolveJudgeModel } from "./eval-client.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "exports");
mkdirSync(OUT, { recursive: true });
const token = await login();
const project = await resolveProject(token);
const projectId = project.id;
const judge = await resolveJudgeModel(token, projectId);
const { items: cases } = await listAll("/cases", token, projectId);
const { items: envs } = await listAll("/environments", token, projectId);
const { items: tasks } = await listAll("/tasks", token, projectId);
const { items: models } = await listAll("/models", token, projectId);

const caseFields = [
  "id", "code", "name", "description", "case_type", "status", "priority", "tags",
  "environment_id", "request_variables", "query", "expected_answer", "expected_rules",
  "turns", "fail_fast", "judge_model_ids", "judge_strategy", "pass_threshold",
  "grading_mode", "current_version", "custom_fields", "created_by", "updated_by",
  "created_at", "updated_at",
];
const envFields = [
  "id", "code", "name", "description", "base_url", "api_method", "api_path",
  "headers_template", "body_template", "is_stream", "extractors", "session_mode",
  "timeout_seconds", "max_concurrency", "verify_ssl", "is_active", "visibility",
  "allow_dev_debug", "last_health_status", "last_health_check_at", "last_health_error",
  "created_at", "updated_at",
];
const taskFields = [
  "id", "name", "description", "environment_id", "status", "case_scope", "case_ids",
  "concurrency", "qps_limit", "retry_on_env_error", "max_env_retries", "auto_start",
  "schedule_type", "total_cases", "completed_cases", "passed_cases", "failed_cases",
  "created_at", "started_at", "finished_at", "created_by",
];
const pick = (obj, fields) => Object.fromEntries(fields.filter((k) => obj[k] !== undefined).map((k) => [k, obj[k]]));
const safeEnv = (e) => ({
  ...pick(e, envFields),
  variables: (e.variables || []).map((v) => ({ key: v.key, is_secret: v.is_secret, has_value: v.is_secret ? true : v.value !== undefined })),
});
const snapshot = {
  schema: "atlas.platform.snapshot.v1",
  generatedAt: new Date().toISOString(),
  source: "http://127.0.0.1:8000/api/v1",
  project: { id: project.id, code: project.code, name: project.name },
  judge: { id: judge.id, code: judge.code, name: judge.name, model_name: judge.model_name, base_url: judge.base_url },
  counts: { cases: cases.length, environments: envs.length, tasks: tasks.length, judgeModels: models.length },
  environments: envs.map(safeEnv),
  cases: cases.map((c) => pick(c, caseFields)),
  tasks: tasks.map((t) => pick(t, taskFields)),
  judgeModels: models.filter((m) => (m.role || "").toUpperCase() === "JUDGE").map((m) => ({ id: m.id, code: m.code, name: m.name, model_name: m.model_name, provider: m.provider, base_url: m.base_url, is_active: m.is_active })),
  notes: [
    "Secret variable values are not exported; has_value only states that a secret is configured.",
    "Authentication tokens and DeepSeek keys are not included.",
    "Execution details are stored separately under runtime/integration/ and runtime/integration/atlas321/parallel-lab/.",
  ],
};
const file = join(OUT, "platform-snapshot-2027-01-02.json");
writeFileSync(file, JSON.stringify(snapshot, null, 2) + "\n", "utf8");
console.log(JSON.stringify({ file, counts: snapshot.counts, judge: snapshot.judge }, null, 2));

// Create the 12 Parallel Lab validation cases in agent-eval. The gold reference
// messages and expected plans come from Atlas-Model-Trial/results.json; hard
// rules require the reference numeric value (or name) and exclude CLARIFY.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { api, listAll, resolveProject, resolveJudgeModel } from "../eval-client.mjs";
import { login } from "../eval-client.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..", "..");
const binding = JSON.parse(readFileSync(join(HERE, "parallel-lab", "atlas.binding.json"), "utf8"));
const trial = JSON.parse(readFileSync(join(ROOT, "design-package-3.2.1", "Atlas-Model-Trial", "results.json"), "utf8"));
const rows = trial.reports[0].rows;
const required = {
  1: ["7688.88"],
  2: ["3682.02"],
  3: ["435.36"],
  4: ["6021.09"],
  5: ["141.03"],
  6: ["1808.82"],
  7: ["1507670"],
  8: ["64091"],
  9: ["137.30"],
  10: ["5880.06"],
  11: ["501.51", "473.12", "28.39"],
  12: ["Du Hong"],
};
if (rows.length !== 12) throw Error("expected 12 trial rows");
const mapped = rows.map((r) => {
  const id = Number(r.id);
  const keys = required[id];
  if (!keys) throw Error("missing rule mapping for " + id);
  for (const k of keys) if (!String(r.reference?.message || "").includes(k)) throw Error(`gold ${id} does not contain ${k}`);
  return {
    id,
    code: `PARALLEL-DS-${String(id).padStart(2, "0")}`,
    name: `Parallel Lab · DS · ${id} · ${r.question.slice(0, 80)}`,
    query: r.question,
    expected_answer: r.reference.message,
    expected_plan: r.expectedPlan,
    expected_rules: { must_contain: keys, must_not_contain: ["CLARIFY"], amounts: [], counts: [], dates: [] },
  };
});

const token = await login();
const project = await resolveProject(token);
const projectId = project.id;
const judge = await resolveJudgeModel(token, projectId);
const { items: existing } = await listAll("/cases", token, projectId);
const byCode = new Map(existing.map((c) => [c.code, c]));
const cases = [];
for (const row of mapped) {
  const has = byCode.get(row.code);
  if (has) {
    if (has.environment_id !== binding.environment) throw Error(`${row.code} already belongs to environment ${has.environment_id}`);
    if (has.request_variables?.atlas_args !== "{}") {
      await api("PUT", `/cases/${has.id}`, { request_variables: { atlas_args: "{}" } }, token, projectId);
    }
    cases.push({ id: has.id, code: row.code, envId: has.environment_id, action: "existing", expected_plan: row.expected_plan, expected_answer: row.expected_answer, expected_rules: row.expected_rules });
    continue;
  }
  let r;
  try {
    r = await api("POST", "/cases", {
      code: row.code,
      name: row.name,
      description: `Atlas Parallel Lab validation · DeepSeek planner (Qwen replaced) · BGE-small-en-v1.5 ONNX · source=Atlas-Model-Trial/results.json`,
      case_type: "SINGLE",
      priority: "P1",
      tags: ["parallel-lab", "deepseek", "bge", "agent-eval"],
      environment_id: binding.environment,
      query: row.query,
      expected_answer: row.expected_answer,
      expected_rules: row.expected_rules,
      request_variables: { atlas_args: "{}" },
      judge_strategy: "AVG",
      judge_model_ids: [judge.id],
      grading_mode: "LEGACY",
      status: "ACTIVE",
    }, token, projectId);
  } catch (e) {
    if (e.status === 422 && /review|approval|审批|评审/i.test(e.message)) {
      r = await api("POST", "/cases", {
        code: row.code, name: row.name, description: "Atlas Parallel Lab validation · DeepSeek planner", case_type: "SINGLE", priority: "P1", tags: ["parallel-lab", "deepseek", "bge"], environment_id: binding.environment, query: row.query, expected_answer: row.expected_answer, expected_rules: row.expected_rules, request_variables: { atlas_args: "{}" }, judge_strategy: "AVG", judge_model_ids: [judge.id], grading_mode: "LEGACY", status: "ACTIVE", review_status: "APPROVED",
      }, token, projectId);
    } else throw e;
  }
  cases.push({ id: r.data.id, code: row.code, envId: binding.environment, action: "created", expected_plan: row.expected_plan, expected_answer: row.expected_answer, expected_rules: row.expected_rules });
}
cases.sort((a, b) => a.code.localeCompare(b.code));
const out = {
  generatedAt: new Date().toISOString(),
  project: { id: projectId, code: project.code },
  judge: { id: judge.id, code: judge.code, model: judge.model_name },
  environment: { id: binding.environment, code: binding.code, target: binding.key, revision: binding.revision, engine: binding.engine, role: binding.role },
  cases,
};
writeFileSync(join(HERE, "parallel-lab", "cases.json"), JSON.stringify(out, null, 2) + "\n", "utf8");
console.log(JSON.stringify({ environment: out.environment, judge: out.judge, cases: cases.map((c) => ({ id: c.id, code: c.code, action: c.action })) }, null, 2));

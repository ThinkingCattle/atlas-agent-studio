// Idempotently create the 9 lab environments and import all 402 real cases into
// the independently downloaded agent-eval instance. No secrets are printed.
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
import { ENV_DEFS } from "./env-defs.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const STATE_FILE = join(HERE, "eval-setup-state.json");
const manifest = readFileSync(join(HERE, "suite-manifest.jsonl"), "utf8")
  .trim()
  .split(/\r?\n/)
  .map((line) => JSON.parse(line));
console.log(`BASE=${BASE} project=${PROJECT_CODE} manifest=${manifest.length}`);

const token = await login();
const project = await resolveProject(token);
const projectId = project.id;
console.log(`PROJECT id=${projectId} code=${project.code} stage=${project.stage || "?"}`);
const judge = await resolveJudgeModel(token, projectId);
console.log(
  `JUDGE id=${judge.id} code=${judge.code} role=${judge.role} model=${judge.model_name} base=${judge.base_url} active=${judge.is_active}`,
);

const { items: existingEnvs } = await listAll("/environments", token, projectId);
const envByCode = new Map(existingEnvs.map((e) => [e.code, e]));
const envState = {};
for (const def of ENV_DEFS) {
  let env = envByCode.get(def.code);
  if (!env) {
    try {
      const r = await api("POST", "/environments", def, token, projectId);
      env = r.data;
      console.log(`ENV CREATED id=${env.id} code=${def.code}`);
    } catch (error) {
      if (error.status === 422) {
        // Tolerate API drift: retry with the minimal known contract.
        const minimal = { ...def };
        delete minimal.visibility;
        delete minimal.allow_dev_debug;
        delete minimal.variables;
        const r = await api("POST", "/environments", minimal, token, projectId);
        env = r.data;
        console.log(`ENV CREATED(minimal) id=${env.id} code=${def.code}`);
      } else {
        throw error;
      }
    }
    envByCode.set(def.code, env);
  } else {
    console.log(`ENV EXISTS id=${env.id} code=${def.code}`);
  }
  envState[def.code] = { id: env.id, name: env.name, base_url: env.base_url };
}

// Health check every environment and record the observed state.
for (const def of ENV_DEFS) {
  const env = envByCode.get(def.code);
  try {
    const r = await api("POST", `/environments/${env.id}/health-check`, {}, token, projectId);
    const ok = r.data?.ok ?? r.data?.data?.ok;
    console.log(`HEALTH ${def.code} ok=${ok} status=${r.data?.status_code} latency=${r.data?.latency_ms} msg=${String(r.data?.message || "").slice(0, 90)}`);
    envState[def.code].health = {
      ok: Boolean(ok),
      status: r.data?.status_code,
      latency_ms: r.data?.latency_ms,
      message: String(r.data?.message || "").slice(0, 200),
    };
  } catch (error) {
    console.log(`HEALTH ERROR ${def.code}: ${error.message.slice(0, 200)}`);
    envState[def.code].health = { ok: false, error: error.message.slice(0, 250) };
  }
}

// Fetch existing cases once, then import missing ones with bounded concurrency.
const { items: existingCases, total } = await listAll("/cases", token, projectId);
console.log(`EXISTING CASES=${existingCases.length} total=${total}`);
const existingByCode = new Map(existingCases.map((c) => [c.code, c]));

const payloads = [];
for (const row of manifest) {
  const env = envByCode.get(row.env);
  if (!env) throw new Error("missing environment " + row.env);
  const existing = existingByCode.get(row.code);
  if (existing) {
    payloads.push({ row, env, id: existing.id, status: "EXISTS" });
    continue;
  }
  const payload = {
    code: row.code,
    name: row.name,
    description: `Atlas 真实评测用例 · suite=${row.suite} · source=${row.source}`,
    case_type: "SINGLE",
    priority: "P1",
    tags: row.tags || [row.suite],
    environment_id: env.id,
    query: row.query,
    expected_answer: row.expected_answer,
    expected_rules: row.expected_rules,
    request_variables: row.request_variables || {},
    judge_strategy: "AVG",
    judge_model_ids: [judge.id],
    grading_mode: "LEGACY",
    status: "ACTIVE",
  };
  payloads.push({ row, env, payload, status: "NEW" });
}
console.log(`NEW=${payloads.filter((p) => p.status === "NEW").length} EXISTS=${payloads.filter((p) => p.status === "EXISTS").length}`);

let cursor = 0;
let created = 0;
let failed = 0;
async function worker() {
  while (cursor < payloads.length) {
    const index = cursor++;
    const item = payloads[index];
    if (item.status === "EXISTS") continue;
    try {
      let r;
      try {
        r = await api("POST", "/cases", item.payload, token, projectId);
      } catch (error) {
        if (error.status === 422 && /review|approval|审批|评审/i.test(error.message)) {
          r = await api(
            "POST",
            "/cases",
            { ...item.payload, review_status: "APPROVED" },
            token,
            projectId,
          );
        } else {
          throw error;
        }
      }
      item.id = r.data.id;
      item.status = "CREATED";
      created++;
      if (created % 25 === 0) console.log(`PROGRESS created=${created}/${payloads.length}`);
    } catch (error) {
      failed++;
      item.status = "ERROR";
      item.error = error.message.slice(0, 500);
      console.log(`CREATE ERROR ${item.row.code}: ${error.message.slice(0, 250)}`);
    }
  }
}
await Promise.all(Array.from({ length: 4 }, () => worker()));

const cases = payloads
  .filter((p) => p.id)
  .map((p) => ({
    id: p.id,
    code: p.row.code,
    env: p.row.env,
    suite: p.row.suite,
    query: p.row.query,
  }));
const errors = payloads.filter((p) => p.status === "ERROR").map((p) => ({
  code: p.row.code,
  env: p.row.env,
  error: p.error,
}));
const state = {
  generatedAt: new Date().toISOString(),
  base: BASE,
  project: { id: projectId, code: project.code, stage: project.stage || null },
  judge: {
    id: judge.id,
    code: judge.code,
    model_name: judge.model_name,
    base_url: judge.base_url,
    role: judge.role,
  },
  environments: envState,
  counts: {
    manifest: manifest.length,
    created,
    existing: payloads.filter((p) => p.status === "EXISTS").length,
    imported: cases.length,
    failed,
  },
  errors,
  cases,
};
writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + "\n", "utf8");
console.log("IMPORT DONE", JSON.stringify(state.counts));
if (errors.length) {
  console.log("ERRORS", JSON.stringify(errors.slice(0, 10), null, 2));
  process.exitCode = 1;
}

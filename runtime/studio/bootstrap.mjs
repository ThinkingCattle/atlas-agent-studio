// Configures the local Atlas Agent Studio and imports the real asset packages through the HTTP API.
// Usage: node runtime/studio/bootstrap.mjs
// - Registers the real DeepSeek model (alias deepseek-v41-flash-1214 -> https://api.deepseek.com/v1, chat=deepseek-flash).
//   The API key is read from runtime/secrets/deepseek.key and is never printed or written to any log/report.
// - Imports the asset zips from atlas-platform/agent-assets/studio and saves them as projects (binding every agent
//   to the DeepSeek model alias). Import previews and API responses are written under runtime/studio/imports/.
// - Optionally registers the TelecomOntology knowledge library (demo hash embeddings; not referenced by these agents).
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ATLAS = resolve(HERE, "..", "..");
const STUDIO = join(ATLAS, "atlas-agent-studio");
const ASSETS = join(STUDIO, "atlas-platform", "agent-assets", "studio");
const BASE = (process.env.STUDIO_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const MODEL_NAME = process.env.ATLAS_STUDIO_MODEL || "deepseek-v41-flash-1214";
const CHAT_MODEL = "deepseek-flash";
const CHAT_BASE_URL = "https://api.deepseek.com/v1";
const H = { "X-Atlas": "1", "Content-Type": "application/json" };
const outDir = join(HERE, "imports");
mkdirSync(outDir, { recursive: true });

const key = readFileSync(join(ATLAS, "runtime", "secrets", "deepseek.key"), "utf8").trim();

async function api(method, path, body, raw) {
  const res = await fetch(BASE + path, {
    method,
    headers: raw ? { "X-Atlas": "1", "Content-Type": raw } : H,
    body: raw ? body : body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(60000),
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, ok: res.ok, data };
}
function fail(label, r) {
  console.error(`FAIL ${label}: HTTP ${r.status} ${typeof r.data === "string" ? r.data.slice(0, 1500) : JSON.stringify(r.data).slice(0, 1500)}`);
  return false;
}
function state() { return api("GET", "/api/state"); }

// 1. Model (PUT /api/models) -- body contains the key, never logged.
let st = await state();
if (!st.ok) { fail("GET /api/state", st); process.exit(1); }
const m = await api("PUT", "/api/models", {
  name: MODEL_NAME,
  baseUrl: CHAT_BASE_URL,
  chat: CHAT_MODEL,
  embedding: "",
  apiKey: key,
});
if (!m.ok) { fail("PUT /api/models", m); process.exit(1); }
st = await state();
const registered = st.data.models.find((x) => x.name === MODEL_NAME);
console.log(`MODEL registered: name=${registered.name} baseUrl=${registered.baseUrl} chat=${registered.chat} embedding=${JSON.stringify(registered.embedding)} hasKey=${registered.hasKey}`);

// 2. Import + activate asset packages.
const zips = ["TelecomAtlas.zip", "AtlasEnterprise.zip", "Atlas43Lab.zip", "AtlasEnterprise-Candidate.zip"];
const activated = [];
for (const zip of zips) {
  const bytes = readFileSync(join(ASSETS, zip));
  const imp = await api("POST", "/api/import", bytes, "application/zip");
  if (!imp.ok) { fail(`POST /api/import ${zip}`, imp); continue; }
  const p = imp.data;
  writeFileSync(join(outDir, p.name + ".json"), JSON.stringify(p, null, 2));
  // Bind every agent to the real DeepSeek model alias.
  let bound = 0;
  for (const a of p.agents) { if (a.model !== MODEL_NAME) { a.model = MODEL_NAME; bound++; } }
  const exists = st.data.projects.some((x) => x.name === p.name);
  const saved = exists
    ? await api("PUT", "/api/projects/" + encodeURIComponent(p.name), p)
    : await api("POST", "/api/projects", p);
  if (!saved.ok) { fail(`save project ${p.name}`, saved); continue; }
  activated.push(p.name);
  console.log(`IMPORTED ${zip} -> project=${p.name} agents=[${p.agents.map((a) => a.name + ":" + a.model + ":sandbox=" + a.sandbox.min + "/" + a.sandbox.max).join(", ")}] modelsRebound=${bound} savedAs=${exists ? "PUT" : "POST"}`);
}

// 3. Knowledge library TelecomOntology (model=demo hash embeddings). Not referenced by the imported agents
//    (permissions.knowledge=false) but registered so the asset metadata is fully represented.
const libFile = join(ASSETS, "knowledge-libraries.json");
if (existsSync(libFile)) {
  const libs = JSON.parse(readFileSync(libFile, "utf8"));
  for (const lib of Array.isArray(libs) ? libs : libs.libraries || []) {
    if (st.data.libraries.some((x) => x.name === lib.name)) { console.log(`LIBRARY exists: ${lib.name}`); continue; }
    const r = await api("PUT", "/api/libraries", { name: lib.name, model: lib.model, items: lib.items });
    if (!r.ok) { fail(`PUT /api/libraries ${lib.name}`, r); continue; }
    console.log(`LIBRARY registered: ${lib.name} model=${lib.model} items=${lib.items.length}`);
  }
}

// 4. Final sanitized state summary.
st = await state();
const s = st.data;
console.log("--- STATE SUMMARY ---");
console.log("models:", s.models.map((x) => `${x.name}(chat=${x.chat},hasKey=${x.hasKey})`).join(", "));
console.log("projects:", s.projects.map((p) => `${p.name}[${p.agents.map((a) => a.name + "->" + a.model).join(", ")}]`).join(" | "));
console.log("libraries:", s.libraries.map((l) => `${l.name}(model=${l.model})`).join(", ") || "(none)");
console.log("pools:", JSON.stringify(s.pools));
writeFileSync(join(HERE, "bootstrap-result.json"), JSON.stringify({
  at: new Date().toISOString(), base: BASE, model: { name: MODEL_NAME, baseUrl: CHAT_BASE_URL, chat: CHAT_MODEL, hasKey: true },
  activated, models: s.models, projects: s.projects.map((p) => ({ name: p.name, agents: p.agents.map((a) => ({ name: a.name, model: a.model, sandbox: a.sandbox })) })),
  libraries: s.libraries.map((l) => ({ name: l.name, model: l.model })),
}, null, 2));
console.log("activated projects:", activated.join(", "));

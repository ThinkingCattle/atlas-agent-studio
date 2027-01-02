// Import and activate AtlasParallel/EnterpriseRecall in the long-running Studio
// instance. Idempotent: an existing project is left as-is.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..", "..");
const STUDIO = process.env.PARALLEL_STUDIO_URL || "http://127.0.0.1:3010";
const TARGET = "AtlasParallel/EnterpriseRecall";
const token = readFileSync(join(ROOT, "runtime", "secrets", "parallel-lab-admin.token"), "utf8").trim();
const zip = join(ROOT, "design-package-3.2.1", "Atlas-Parallel-Lab", "studio", "AtlasParallel.zip");

async function call(method, path, body, type = "application/json") {
  const res = await fetch(STUDIO + "/api/" + path, {
    method,
    headers: { "X-Atlas": "1", Authorization: "Bearer " + token, "Content-Type": type },
    body: body === undefined ? undefined : typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body),
    signal: AbortSignal.timeout(60000),
  });
  const text = await res.text();
  if (!res.ok) throw Error(`${method} /api/${path} -> HTTP ${res.status}: ${text.slice(0, 300)}`);
  return JSON.parse(text);
}
const state = await call("GET", "state");
let projects = state.projects.map((p) => p.name);
let action = "existing";
if (!projects.includes("AtlasParallel")) {
  const imported = await call("POST", "import", readFileSync(zip), "application/zip");
  if (imported.name !== "AtlasParallel" || imported.agents.length !== 1 || imported.agents[0].name !== "EnterpriseRecall")
    throw Error("unexpected archive contents");
  await call("POST", "projects", imported);
  projects = [...projects, "AtlasParallel"];
  action = "imported";
}
const target = await call("GET", "targets/" + TARGET);
console.log(JSON.stringify({ action, projects, target }, null, 2));

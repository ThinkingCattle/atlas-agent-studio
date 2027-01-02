// Direct Studio /api/run check of the AtlasParallel target with a runner token.
// Usage: node parallel-lab-run-once.mjs "question text" [revision]
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..", "..");
const STUDIO = process.env.PARALLEL_STUDIO_URL || "http://127.0.0.1:3010";
const TARGET = "AtlasParallel/EnterpriseRecall";
const token = readFileSync(join(ROOT, "runtime", "secrets", "parallel-lab-run.token"), "utf8").trim();
const message = process.argv[2];
if (!message) throw Error("question required");
async function call(method, path, body, extra = {}) {
  const res = await fetch(STUDIO + "/api/" + path, {
    method,
    headers: { "X-Atlas": "1", Authorization: "Bearer " + token, "Content-Type": "application/json", ...extra },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(200000),
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  if (!res.ok) return { status: res.status, body: data };
  return data;
}
const target = await call("GET", "targets/" + TARGET);
const revision = process.argv[3] || target.revision;
const started = Date.now();
const result = await call("POST", "run/" + TARGET, { message, revision }, { "Idempotency-Key": "direct-" + randomUUID() });
console.log(JSON.stringify({ message, revision, ms: Date.now() - started, result }, null, 2));

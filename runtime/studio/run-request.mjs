// Runs one real request against the local Atlas Agent Studio and records the full result.
// Usage: node runtime/studio/run-request.mjs <project> <agent> "<message>" [outFile]
// Prints: HTTP status, duration, output, error (if any), trace events and normalized tool_calls.
// The full API response is saved to runtime/studio/runs/<timestamp>-<project>-<agent>.json.
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const BASE = (process.env.STUDIO_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const [project, agent, message, outArg] = process.argv.slice(2);
if (!project || !agent || !message) {
  console.error('usage: node run-request.mjs <project> <agent> "<message>" [outFile]');
  process.exit(2);
}
const runsDir = join(HERE, "runs");
mkdirSync(runsDir, { recursive: true });
const safe = (s) => s.replace(/[^a-zA-Z0-9_-]+/g, "_").slice(0, 40);
const outFile = outArg || join(runsDir, `${new Date().toISOString().replace(/[:.]/g, "-")}-${safe(project)}-${safe(agent)}.json`);
const t0 = Date.now();
let status = 0, data;
try {
  const res = await fetch(`${BASE}/api/run/${encodeURIComponent(project)}/${encodeURIComponent(agent)}`, {
    method: "POST",
    headers: { "X-Atlas": "1", "Content-Type": "application/json" },
    body: JSON.stringify({ message, params: {} }),
    signal: AbortSignal.timeout(180000),
  });
  status = res.status;
  const text = await res.text();
  try { data = JSON.parse(text); } catch { data = { raw: text }; }
} catch (e) {
  data = { error: "client: " + (e.cause?.code || e.message) };
}
const wall = Date.now() - t0;
writeFileSync(outFile, JSON.stringify(data, null, 2));
console.log(`HTTP ${status} wall=${wall}ms saved=${outFile}`);
console.log("id:", data.id ?? "-", "| key:", data.key ?? `${project}/${agent}`, "| duration_ms:", data.duration ?? "-", "| error:", data.error ?? "(none)");
const trace = data.trace || [];
console.log(`trace events (${trace.length}):`, trace.map((e) => `${e.type}${e.name ? ":" + e.name : ""}${e.at != null ? "@" + e.at : ""}`).join(" -> "));
const calls = data.tool_calls || [];
console.log(`tool_calls (${calls.length}):`);
for (const c of calls) console.log(`  ${c.index}. ${c.kind}:${c.name} phase=${c.phase} status=${c.status}${c.latency_ms != null ? " latency_ms=" + c.latency_ms : ""}`);
console.log("--- output ---");
console.log(data.output ?? "(no output)");
if (data.error) console.log("--- error ---\n" + data.error);
process.exit(status === 200 && !data.error ? 0 : 1);

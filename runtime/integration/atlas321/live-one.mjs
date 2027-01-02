// Fire one live-model question through the patched Studio 2.3 local OpenCode
// engine and the AtlasNext gateway. Useful for debugging model/tool compliance
// without running a whole batch.
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..", "..");
const BILLING = join(ROOT, "design-package-3.2.1", "Hybrid-Billing");
const fixture = process.env.LIVE_FIXTURE || "S01";
const dept = process.env.ATLAS_DEPT || "";
const message = process.argv.slice(2).join(" ") || "帮我查一下集团2026年11月的账单";
const dir = join(HERE, "live-one", "run-" + Date.now());
mkdirSync(dir, { recursive: true });
const token = randomBytes(32).toString("hex");
const gatewayToken = randomBytes(32).toString("hex");
const env = {
  ...process.env,
  ATLAS_ENGINE: "opencode-local",
  HYBRID_CHAT_MODEL: process.env.HYBRID_CHAT_MODEL || "deepseek-flash",
  HYBRID_CHAT_URL: process.env.HYBRID_CHAT_URL || "http://127.0.0.1:3439/v1",
  ATLAS_OPENCODE_BIN:
    process.env.ATLAS_OPENCODE_BIN ||
    join(ROOT, "atlas-agent-studio", "sandbox", "node_modules", "opencode-windows-x64", "bin", "opencode.exe"),
  ATLAS_SESSION_ROOT: process.env.ATLAS_SESSION_ROOT || join(HERE, "live-sessions"),
  ATLAS_TOKEN: token,
  HYBRID_GATEWAY_TOKEN: gatewayToken,
  PORT: "0",
  BILLING_READ_PORT: "0",
  HYBRID_GATEWAY_PORT: "0",
  BILLING_DIR: dir,
  ATLAS_FIXTURE: fixture,
  ATLAS_DEPT: dept,
};
const child = spawn(process.execPath, ["next/launch.mjs"], { cwd: BILLING, env, stdio: ["ignore", "pipe", "inherit"] });
let out = "";
const end = once(child, "exit");
const url = await Promise.race([
  end.then(() => {
    throw Error("launch failed");
  }),
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error("gateway timeout")), 60000);
    timer.unref();
    child.stdout.on("data", (b) => {
      const s = String(b);
      out += s;
      const u = s.match(/http:\/\/127\.0\.0\.1:\d+\/v1\/ask/);
      if (u) {
        clearTimeout(timer);
        resolve(u[0]);
      }
    });
  }),
]);
try {
  const started = Date.now();
  const resp = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + gatewayToken },
    body: JSON.stringify({ custId: fixture === "S01" ? "DEMO" : "90501372", message }),
    signal: AbortSignal.timeout(120000),
  });
  const body = await resp.json();
  const result = { message, fixture, http: resp.status, ms: Date.now() - started, traceId: body.traceId, output: body.output };
  writeFileSync(join(dir, "result.json"), JSON.stringify(result, null, 2) + "\n", "utf8");
  console.log(JSON.stringify(result, null, 2));
  if (out.trim()) console.log("--- launcher output ---\n" + out.trim().split("\n").slice(-6).join("\n"));
} finally {
  child.kill("SIGTERM");
  await end;
}

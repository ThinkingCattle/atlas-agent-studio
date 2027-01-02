// Run the full 469-interaction Atlas 3.2.1 live-model batch through the
// hardened local OpenCode path. Two replay processes run concurrently:
//   A: old (255 interactions, incl. 15 follow-ups)
//   B: session + transfer + dept + challenge + acceptance + fresh
// The two groups write distinct files in the same REPLAY_DIR; judge runs after.
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, openSync, writeSync, closeSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..", "..");
const BILLING = join(ROOT, "design-package-3.2.1", "Hybrid-Billing");
const OUT = join(BILLING, "next", "live-strict");
if (existsSync(OUT)) throw Error("live-strict output exists; move it before rerun");
mkdirSync(OUT, { recursive: true });
const env = {
  ...process.env,
  PATH: "C:\\Users\\WIN\\.dsh\\dsh-runtimes\\dsh-primary-runtime\\dependencies\\python\\DLLs;" + (process.env.PATH || ""),
  ATLAS_ENGINE: "opencode-local",
  HYBRID_CHAT_MODEL: "deepseek-flash",
  HYBRID_CHAT_URL: "http://127.0.0.1:3439/v1",
  ATLAS_OPENCODE_BIN: join(ROOT, "atlas-agent-studio", "sandbox", "node_modules", "opencode-windows-x64", "bin", "opencode.exe"),
  ATLAS_SESSION_ROOT: join(HERE, "live-sessions"),
  LIVE_STRICT_NOTE: "1",
  REPLAY_DIR: "live-strict",
  NODE_NO_WARNINGS: "1",
};
const run = (args, log) =>
  new Promise((resolve, reject) => {
    const fd = openSync(log, "w");
    const child = spawn(process.execPath, ["next/eval/replay.mjs", ...args], {
      cwd: BILLING,
      env,
      stdio: ["ignore", fd, fd],
    });
    const started = Date.now();
    child.on("error", reject);
    child.on("exit", (code) => {
      closeSync(fd);
      resolve({ args, code, ms: Date.now() - started, log });
    });
  });
const jobs = [
  run(["old"], join(HERE, "live-strict-old.log")),
  run(["session", "transfer", "dept", "challenge", "acceptance", "fresh"], join(HERE, "live-strict-other.log")),
];
const results = await Promise.all(jobs);
for (const r of results) console.log(JSON.stringify(r));
if (results.some((r) => r.code !== 0)) throw Error("replay failed; not running judge");
const judgeLog = join(HERE, "live-strict-judge.log");
const judge = await new Promise((resolve, reject) => {
  const fd = openSync(judgeLog, "w");
  const child = spawn(process.execPath, ["next/eval/judge.mjs"], { cwd: BILLING, env, stdio: ["ignore", fd, fd] });
  child.on("error", reject);
  child.on("exit", (code) => {
    closeSync(fd);
    resolve(code);
  });
});
console.log("judge exit", judge, "log", judgeLog);
process.exit(judge);

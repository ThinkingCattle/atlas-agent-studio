import { mkdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const GDE = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const NODE = process.execPath;
const CWD = "D:/Atlas-Agent";
const HOME = join(GDE, "runtime", "atlas-home");
const REPORT_DIR = join(GDE, "runtime", "reports");
mkdirSync(HOME, { recursive: true });
mkdirSync(REPORT_DIR, { recursive: true });

console.log("[gde] node dist/cli.js simulate --home " + HOME);
const result = spawnSync(NODE, ["dist/cli.js", "simulate", "--home", HOME], {
  cwd: CWD,
  encoding: "utf8",
  env: { ...process.env, NO_COLOR: "1" },
  maxBuffer: 64 * 1024 * 1024,
});
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
const out = result.stdout || "";
const match = out.match(/PASSED\s+simulate\/\S+\s+totalChecks=(\d+)\/(\d+)/);
const passed = match ? Number(match[1]) : null;
const total = match ? Number(match[2]) : null;
const pick = (re) => {
  const m = out.match(re);
  return m ? m[1] : null;
};
const agentProtocol = pick(/agent protocol:\s*(\d+\/\d+)/);
const telecomProtocol = pick(/telecom protocol:\s*(\d+\/\d+)/);
const e2e = pick(/end-to-end run:\s*(passed)/);
const telecomE2e = pick(/telecom end-to-end:\s*(passed)/);
const selfOptBaseline = pick(/self-optimize baseline:\s*(DEMO_PASS)/);
const selfOptRound2 = pick(/self-optimize round2:\s*(DEMO_PASS)/);
const ok = result.status === 0 && passed !== null && passed === total;
const summary = {
  status: ok ? "passed" : "failed",
  passed,
  total,
  metrics: [
    { label: "总检查", value: (passed ?? "?") + "/" + (total ?? "?") },
    { label: "4.2 协议", value: agentProtocol || "-" },
    { label: "电信协议", value: telecomProtocol || "-" },
    { label: "E2E", value: e2e && telecomE2e ? "passed" : "-" },
    { label: "自优化", value: selfOptBaseline && selfOptRound2 ? "DEMO_PASS" : "-" },
  ],
  details: {
    exitCode: result.status,
    agentProtocol,
    telecomProtocol,
    e2e,
    telecomE2e,
    selfOptBaseline,
    selfOptRound2,
  },
};
const lines = out
  .split(/\r?\n/)
  .filter((line) =>
    /PASSED|protocol:|end-to-end|self-optimize|telecom asset:|report:/.test(line),
  )
  .map((line) => line.trim());
writeFileSync(
  join(REPORT_DIR, "atlas-agent-simulate.md"),
  [
    "# Atlas-Agent · telecom-billing 整体仿真报告",
    "",
    "- 生成时间: " + new Date().toISOString(),
    "- 目录: `" + CWD + "`（atlas-studio/v1 资产 telecom-billing / atlas-4.2）",
    "- 命令: `node dist/cli.js simulate --home " + HOME + "`",
    "- 结果: totalChecks=" + passed + "/" + total + "，退出码 " + result.status,
    "- 结论: " + (ok ? "PASS" : "FAIL"),
    "",
    "```text",
    ...lines,
    "```",
    "",
  ].join("\n"),
);
console.log("GDE_SUMMARY " + JSON.stringify(summary));
if (!ok) process.exitCode = 1;

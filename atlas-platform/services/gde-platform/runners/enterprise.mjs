import { mkdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const GDE = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const NODE = process.execPath;
const CWD = "D:/Atlas/Atlas_Agent/EnterpriseCare-Memory-Lab/EnterpriseKit-2.1";
const REPORT_DIR = join(GDE, "runtime", "reports");
mkdirSync(REPORT_DIR, { recursive: true });

console.log("[gde] node --test tests/core.test.js tests/optimizer.test.js tests/memory.test.js");
const result = spawnSync(
  NODE,
  [
    "--test",
    "tests/core.test.js",
    "tests/optimizer.test.js",
    "tests/memory.test.js",
  ],
  {
    cwd: CWD,
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1" },
    maxBuffer: 32 * 1024 * 1024,
  },
);
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
const out = (result.stdout || "") + "\n" + (result.stderr || "");
const numberAfter = (label) => {
  const match = out.match(new RegExp("(?:^|\\s)" + label + "\\s+(\\d+)", "m"));
  return match ? Number(match[1]) : null;
};
const tests = numberAfter("tests");
const passCount = numberAfter("pass");
const failCount = numberAfter("fail");
const passed = passCount ?? (result.status === 0 ? tests : 0);
const failed = failCount ?? (result.status === 0 ? 0 : Math.max(1, (tests || 1) - (passed || 0)));
const ok = result.status === 0 && failed === 0;
const summary = {
  status: ok ? "passed" : "failed",
  passed: passed ?? 0,
  total: tests ?? undefined,
  metrics: [
    { label: "通过", value: (passed ?? "?") + "/" + (tests ?? "?") },
    { label: "失败", value: failed ?? "?" },
    { label: "覆盖", value: "core + optimizer + memory" },
  ],
  details: { exitCode: result.status, tests, pass: passed, fail: failed },
};
writeFileSync(
  join(REPORT_DIR, "enterprise.md"),
  [
    "# AtlasEnterprise · EnterpriseCare 2.1 测试报告",
    "",
    "- 生成时间: " + new Date().toISOString(),
    "- 目录: `" + CWD + "`",
    "- 命令: `node --test tests/core.test.js tests/optimizer.test.js tests/memory.test.js`",
    "- 结果: " + (passed ?? "?") + "/" + (tests ?? "?") + " 通过，失败 " + (failed ?? "?") + "，退出码 " + result.status,
    "- 结论: " + (ok ? "PASS" : "FAIL"),
    "",
  ].join("\n"),
);
console.log("GDE_SUMMARY " + JSON.stringify(summary));
if (!ok) process.exitCode = 1;

import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const GDE = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const NODE = process.execPath;
const SRC = "D:/Atlas/Atlas-Optimizer-1.0/AtlasOptimizer";
const WORK = join(GDE, "runtime", "atlas-optimizer-work");
const REPORT_DIR = join(GDE, "runtime", "reports");
mkdirSync(REPORT_DIR, { recursive: true });

if (!existsSync(join(WORK, "cli.mjs"))) {
  console.log("[gde] 复制 AtlasOptimizer 到独立工作副本（排除 runtime/data/docs）...");
  cpSync(SRC, WORK, {
    recursive: true,
    filter: (source) => {
      const rel = source.slice(SRC.length).replace(/\\/g, "/");
      return !/^\/(runtime|data|docs)(\/|$)/.test(rel);
    },
  });
}
rmSync(join(WORK, "data"), { recursive: true, force: true });

function run(args) {
  console.log("[gde] node " + args.join(" "));
  const result = spawnSync(NODE, args, {
    cwd: WORK,
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1" },
    maxBuffer: 32 * 1024 * 1024,
  });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.status !== 0)
    throw Error("命令失败: " + args.join(" ") + " (exit " + result.status + ")");
  return result.stdout || "";
}

function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start >= 0 && end > start) return JSON.parse(text.slice(start, end + 1));
    throw Error("无法解析 JSON 输出");
  }
}

const evaluation = parseJson(run(["cli.mjs", "practice", "evaluate"]));
if (!evaluation.ticket) throw Error("未取得评测票号");
const report = parseJson(
  run(["cli.mjs", "practice", "report", evaluation.ticket]),
);
const training = report.training;
const holdout = report.holdout;
const fixed = report.fixed;
const passed =
  training.after === training.total &&
  holdout.after === holdout.total &&
  fixed.passed === fixed.total &&
  evaluation.pass === true;
const summary = {
  status: passed ? "passed" : "failed",
  passed: fixed.passed,
  total: fixed.total,
  metrics: [
    { label: "训练命中", value: training.after + "/" + training.total },
    { label: "留出命中", value: holdout.after + "/" + holdout.total },
    { label: "固定回归", value: fixed.passed + "/" + fixed.total },
    { label: "评测票号", value: evaluation.ticket },
    { label: "基线别名", value: "5" },
  ],
  details: {
    ticket: evaluation.ticket,
    evaluationPass: evaluation.pass,
    training: { before: training.before, after: training.after, total: training.total },
    holdout: { before: holdout.before, after: holdout.after, total: holdout.total },
    fixed: { passed: fixed.passed, total: fixed.total },
  },
};
writeFileSync(join(REPORT_DIR, "optimizer.json"), JSON.stringify(report, null, 2));
writeFileSync(
  join(REPORT_DIR, "optimizer.md"),
  [
    "# TelecomAtlas · Atlas Optimizer 1.0 旧版回放报告",
    "",
    "- 生成时间: " + new Date().toISOString(),
    "- 方式: 独立工作副本运行 `cli.mjs practice evaluate` + `report`，不改原目录",
    "- 评测票号: `" + evaluation.ticket + "`（pass=" + evaluation.pass + "）",
    "- 训练: " + training.after + "/" + training.total,
    "- 留出: " + holdout.after + "/" + holdout.total,
    "- 固定回归: " + fixed.passed + "/" + fixed.total,
    "- 结论: " + (passed ? "PASS" : "FAIL") + "（演练基线，不代表生产准确率）",
    "",
  ].join("\n"),
);
console.log("GDE_SUMMARY " + JSON.stringify(summary));
if (!passed) process.exitCode = 1;

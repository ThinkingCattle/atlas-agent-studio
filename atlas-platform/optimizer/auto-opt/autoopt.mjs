#!/usr/bin/env node
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  ATLAS43_ROOT,
  DEFAULT_ASSET,
  DEFAULT_LAB,
  DEFAULT_ZIP,
  EXPERIENCE_DIR,
  IMPORTS_REGISTRY,
  REPORT_DIR,
  ensureDir,
  exists,
  nowIso,
  parseArgv,
  readJson,
  readText,
  writeJson,
  writeText,
} from "./lib/util.mjs";
import {
  ensureImported,
  importAsset,
  loadAsset,
} from "./lib/asset.mjs";
import { auditAsset } from "./lib/audit.mjs";
import { evaluatePaths } from "./lib/paths.mjs";
import { runPairedReplay } from "./lib/paired.mjs";
import { mineSuggestions } from "./lib/mine.mjs";
import { connect, validate } from "./lib/adapter.mjs";

const USAGE = `Atlas 4.3 资产包导入与自动优化工具（本地、只读、deploy=false）

用法:
  node autoopt.mjs import [--zip <Atlas43Lab.zip>] [--asset-root <dir>] [--force|--no-force]
  node autoopt.mjs status
  node autoopt.mjs audit [--asset <dir>] [--lab <dir>] [--json]
  node autoopt.mjs optimize [--before <json>] [--after <json>] [--paths <json>]
                            [--tenant DEMO] [--domain general] [--environment synthetic]
                            [--context po-demo-direct] [--task other] [--issue INPUT_BINDING]
                            [--method bind_original] [--batch <id>] [--at <iso>]
                            [--pack-out <file>] [--reset-experience] [--json]
  node autoopt.mjs advise [--pack <experience.json>] [--policy <policy.json>] [--rows <json|jsonl>]
  node autoopt.mjs paths [--input <paths.json>] [--json]
  node autoopt.mjs run [--reimport] [--zip <zip>] [--json]

说明:
  - 默认资产包: ${DEFAULT_ZIP}
  - 默认参考样例目录: ${DEFAULT_LAB}
  - 默认工作区: ${join(ATLAS43_ROOT, "workspace")}
  - 所有建议均为候选与复核材料，不会自动发布或改写生产配置。
`;

function log(value) {
  process.stdout.write(value + "\n");
}

function pathOption(value, fallback) {
  return value ? resolve(value) : fallback;
}

async function doImport(args) {
  const zipPath = pathOption(args.zip, DEFAULT_ZIP);
  const destRoot = args["asset-root"]
    ? resolve(args["asset-root"])
    : undefined;
  const record = await importAsset({
    zipPath,
    destRoot,
    force: args.force !== false,
  });
  return record;
}

function printImport(record) {
  log(
    "IMPORTED " +
      record.package +
      " @ " +
      record.version +
      " files=" +
      record.files +
      " agents=" +
      record.validation.agents +
      " tools=" +
      record.validation.tools +
      " workflows=" +
      record.validation.workflows +
      " skills=" +
      record.validation.skills,
  );
  log("  zip: " + record.sourceZip);
  log(
    "  sha256: " +
      record.sha256 +
      (record.hashVerified === null
        ? ""
        : record.hashVerified
          ? " (与 SHA256SUMS 一致)"
          : " (警告：与 SHA256SUMS 不一致)"),
  );
  log("  destination: " + record.destination);
  if (record.roundTrip?.checked)
    log(
      "  legacy-archive roundTrip: " +
        (record.roundTrip.ok ? "OK" : "FAILED") +
        " " +
        record.roundTrip.note,
    );
}

function loadImportedAsset(assetRoot) {
  const root = resolve(assetRoot || DEFAULT_ASSET);
  if (!existsSync(join(root, "package.json")))
    throw Error(
      "未找到已导入资产包 " + root + "，请先执行 import 或 run --reimport",
    );
  return loadAsset(root);
}

async function doAudit(args) {
  const asset = loadImportedAsset(args.asset);
  const labDir = pathOption(args.lab, DEFAULT_LAB);
  const result = auditAsset(asset, { labDir });
  writeJson(join(REPORT_DIR, "audit.json"), result);
  return result;
}

function printAudit(result) {
  log(
    "AUDIT " +
      result.package +
      "/" +
      result.agent +
      " " +
      result.passed +
      "/" +
      result.total +
      " passed; syntax=" +
      result.syntax.count +
      " scenarios=" +
      result.scenarios.passed +
      "/" +
      result.scenarios.total +
      " guards=" +
      result.guards.passed +
      "/" +
      result.guards.total +
      " faults=" +
      result.faults.passed +
      "/" +
      result.faults.total +
      " mutations=" +
      result.mutations.passed +
      "/" +
      result.mutations.total,
  );
  if (!result.allPass)
    for (const failure of result.checks.filter((c) => !c.ok))
      log("  FAIL " + failure.group + "/" + failure.id + " " + JSON.stringify(failure));
  if (result.syntax.errors.length)
    for (const error of result.syntax.errors)
      log("  SYNTAX " + JSON.stringify(error));
  log("  report: " + join(REPORT_DIR, "audit.json"));
}

function loadPairJson(filePath, label) {
  const value = readJson(filePath);
  if (!Array.isArray(value))
    throw Error(label + " 必须是 JSON 数组: " + filePath);
  return value;
}

async function doOptimize(args) {
  const beforePath = pathOption(
    args.before,
    join(DEFAULT_LAB, "optimizer", "input", "before.json"),
  );
  const afterPath = pathOption(
    args.after,
    join(DEFAULT_LAB, "optimizer", "input", "after.json"),
  );
  const pathsPath = pathOption(
    args.paths,
    join(DEFAULT_LAB, "optimizer", "input", "paths.json"),
  );
  const before = loadPairJson(beforePath, "before");
  const after = loadPairJson(afterPath, "after");
  const tenant = String(args.tenant || "DEMO");
  const experienceRoot = pathOption(
    args["experience-root"],
    EXPERIENCE_DIR,
  );
  if (args["reset-experience"])
    rmSync(join(experienceRoot, tenant), { recursive: true, force: true });
  const packPath = pathOption(
    args["pack-out"],
    join(experienceRoot, "experience.json"),
  );
  const options = {};
  for (const key of [
    "tenant",
    "domain",
    "environment",
    "context",
    "task",
    "issue",
    "method",
    "version",
    "at",
    "batch",
    "split",
    "familyPrefix",
    "casePrefix",
  ]) {
    if (args[key] !== undefined) options[key] = args[key];
  }
  options.tenant = tenant;
  const paired = runPairedReplay({
    before,
    after,
    options,
    root: experienceRoot,
    packPath,
    created: args.created,
  });

  const paths = evaluatePaths(readJson(pathsPath));
  writeJson(join(REPORT_DIR, "paths.json"), paths);

  let audit = null;
  try {
    if (existsSync(join(DEFAULT_ASSET, "package.json"))) {
      const asset = loadAsset(DEFAULT_ASSET);
      audit = auditAsset(asset, {
        labDir: pathOption(args.lab, DEFAULT_LAB),
      });
      writeJson(join(REPORT_DIR, "audit.json"), audit);
    }
  } catch (error) {
    audit = null;
  }

  const mining = mineSuggestions({ paired, paths, audit });
  const report = {
    generatedAt: nowIso(),
    tool: "atlas43-auto-opt/1.0.0",
    deploy: false,
    evidence: "synthetic",
    inputs: { beforePath, afterPath, pathsPath },
    paired,
    paths,
    mining,
    audit: audit
      ? {
          package: audit.package,
          agent: audit.agent,
          total: audit.total,
          passed: audit.passed,
          failed: audit.failed,
          allPass: audit.allPass,
          syntax: audit.syntax,
          scenarios: { passed: audit.scenarios.passed, total: audit.scenarios.total },
          guards: { passed: audit.guards.passed, total: audit.guards.total },
          faults: { passed: audit.faults.passed, total: audit.faults.total },
          mutations: {
            passed: audit.mutations.passed,
            total: audit.mutations.total,
          },
        }
      : null,
  };
  const reportJson = join(REPORT_DIR, "optimization-report.json");
  const reportMd = join(REPORT_DIR, "optimization-report.md");
  writeJson(reportJson, report);
  writeText(reportMd, renderReportMarkdown(report));
  return { report, reportJson, reportMd, packPath };
}

function renderReportMarkdown(report) {
  const lines = [];
  const p = report.paired;
  const card = p.card || {};
  lines.push("# Atlas 4.3 自动优化报告（合成样例）");
  lines.push("");
  lines.push("- 生成时间: " + report.generatedAt);
  lines.push("- 工具: " + report.tool);
  lines.push("- 状态: `deploy: false`（只生成候选与复核材料，不自动发布）");
  lines.push("- 证据来源: `synthetic`（合成样例，不代表生产正确率）");
  lines.push("");
  lines.push("## 配对回放");
  lines.push("");
  lines.push(
    "- 样本: " +
      p.after +
      "/" +
      p.total +
      "（修复前 " +
      p.before +
      "/" +
      p.total +
      "），提升 " +
      (p.after - p.before) +
      " 条",
  );
  lines.push(
    "- 入库: inserted=" +
      p.insert.inserted +
      " skipped=" +
      p.insert.skipped +
      "，重复导入 skipped=" +
      p.duplicate.skipped,
  );
  lines.push(
    "- 经验卡: " +
      (card.verdict || "N/A") +
      "（fixes=" +
      (card.fixes ?? "N/A") +
      ", batches=" +
      (card.batches ?? "N/A") +
      ", checks=" +
      (card.checks ?? "N/A") +
      "），建议动作: " +
      p.advice.action,
  );
  lines.push("- 经验包: " + (p.pack.file || "") + " sha256=" + p.pack.checksum);
  lines.push("");
  lines.push("## 路径策略");
  lines.push("");
  lines.push(
    "- 结论: " +
      report.paths.decision +
      (report.paths.primary ? "，候选路径 `" + report.paths.primary + "`" : ""),
  );
  for (const segment of report.paths.segments || [])
    lines.push(
      "- 切片 " +
        JSON.stringify(segment.context) +
        " n=" +
        segment.n +
        " best=" +
        segment.best +
        " allowed=" +
        JSON.stringify(segment.allowed),
    );
  lines.push("");
  if (report.audit) {
    lines.push("## 资产审计");
    lines.push("");
    lines.push(
      "- `" +
        report.audit.package +
        "/" +
        report.audit.agent +
        "`: " +
        report.audit.passed +
        "/" +
        report.audit.total +
        " 项通过，allPass=" +
        report.audit.allPass,
    );
    lines.push(
      "- scenarios " +
        report.audit.scenarios.passed +
        "/" +
        report.audit.scenarios.total +
        ", guards " +
        report.audit.guards.passed +
        "/" +
        report.audit.guards.total +
        ", faults " +
        report.audit.faults.passed +
        "/" +
        report.audit.faults.total +
        ", mutations " +
        report.audit.mutations.passed +
        "/" +
        report.audit.mutations.total +
        ", syntax=" +
        report.audit.syntax.count,
    );
    lines.push("");
  }
  lines.push("## 优化建议");
  lines.push("");
  if (!report.mining.proposals.length)
    lines.push("- 本轮无满足独立门槛的候选建议。");
  for (const item of report.mining.proposals)
    lines.push("- `" + item.id + "`: " + item.reason);
  for (const note of report.mining.notes) lines.push("- " + note);
  lines.push("");
  lines.push("## 边界");
  lines.push("");
  lines.push(
    "- 只读取导入的 `Atlas43Lab.zip` 与样例输入；不调用模型、不联网、不写业务库。",
  );
  lines.push(
    "- 经验门槛只决定是否值得再次验证，不构成上线验收；任何发布仍需独立复核、授权与人工审批。",
  );
  lines.push("");
  return lines.join("\n");
}

function printOptimize(result) {
  const report = result.report;
  const p = report.paired;
  const card = p.card || {};
  log(
    "OPTIMIZE before=" +
      p.before +
      "/" +
      p.total +
      " after=" +
      p.after +
      "/" +
      p.total +
      " verdict=" +
      (card.verdict || "N/A") +
      " advice=" +
      p.advice.action +
      " path=" +
      report.paths.decision +
      " primary=" +
      report.paths.primary +
      " insert=" +
      p.insert.inserted +
      " dedupSkipped=" +
      p.duplicate.skipped,
  );
  log("  experience pack: " + result.packPath);
  log("  report: " + result.reportJson);
  if (report.audit)
    log(
      "  audit: " +
        report.audit.passed +
        "/" +
        report.audit.total +
        " allPass=" +
        report.audit.allPass,
    );
  if (report.mining.proposals.length)
    log(
      "  proposals: " +
        report.mining.proposals.map((item) => item.id).join(", "),
    );
  else log("  proposals: none");
}

async function doAdvise(args) {
  const packPath = pathOption(
    args.pack,
    join(EXPERIENCE_DIR, "experience.json"),
  );
  if (!existsSync(packPath)) throw Error("找不到经验包 " + packPath);
  const pack = readJson(packPath);
  validate(pack);
  const policyPath = args.policy ? resolve(args.policy) : null;
  const policy = policyPath ? readJson(policyPath) : null;
  const apply = connect(pack, policy);

  let rows = [];
  if (args.rows) {
    const value = readJson(resolve(args.rows));
    rows = Array.isArray(value) ? value : [value];
  } else if (!process.stdin.isTTY) {
    const text = readText(0);
    const trimmed = text.trim();
    if (trimmed.startsWith("[")) rows = JSON.parse(trimmed);
    else
      rows = trimmed
        .split(/\r?\n/)
        .filter(Boolean)
        .map((line) => JSON.parse(line));
  }
  if (!rows.length) {
    const first = (pack.cards && pack.cards[0]) || {};
    rows = [
      {
        id: "sample",
        domain: pack.domain,
        environment: pack.environment,
        task: first.task || "other",
        issue: first.issue || "INPUT_BINDING",
      },
    ];
  }
  for (const row of rows) log(JSON.stringify(apply(row)));
}

function printStatus() {
  if (!existsSync(IMPORTS_REGISTRY)) {
    log("未导入任何资产包。先执行 node autoopt.mjs import");
    return;
  }
  const registry = readJson(IMPORTS_REGISTRY);
  for (const [name, record] of Object.entries(registry.imports || {})) {
    log(
      "ASSET " +
        name +
        " dest=" +
        record.destination +
        " files=" +
        record.files +
        " agents=" +
        record.validation.agents +
        " tools=" +
        record.validation.tools +
        " workflows=" +
        record.validation.workflows +
        " skills=" +
        record.validation.skills +
        " hashVerified=" +
        record.hashVerified,
    );
  }
}

async function main() {
  const args = parseArgv(process.argv.slice(2));
  const command = args._[0] || "help";
  if (command === "help" || command === "--help" || command === "-h") {
    log(USAGE);
    return;
  }
  if (command === "import") {
    const record = await doImport(args);
    if (args.json) log(JSON.stringify(record, null, 2));
    else printImport(record);
    return;
  }
  if (command === "status") {
    if (args.json && existsSync(IMPORTS_REGISTRY))
      log(JSON.stringify(readJson(IMPORTS_REGISTRY), null, 2));
    else printStatus();
    return;
  }
  if (command === "audit") {
    const result = await doAudit(args);
    if (args.json) log(JSON.stringify(result, null, 2));
    else printAudit(result);
    if (!result.allPass) process.exitCode = 1;
    return;
  }
  if (command === "optimize") {
    const result = await doOptimize(args);
    if (args.json) log(JSON.stringify(result.report, null, 2));
    else printOptimize(result);
    return;
  }
  if (command === "paths") {
    const inputPath = pathOption(
      args.input,
      join(DEFAULT_LAB, "optimizer", "input", "paths.json"),
    );
    const result = evaluatePaths(readJson(inputPath));
    writeJson(join(REPORT_DIR, "paths.json"), result);
    if (args.json) log(JSON.stringify(result, null, 2));
    else
      log(
        "PATHS " +
          result.decision +
          " primary=" +
          result.primary +
          " segments=" +
          result.segments.length,
      );
    return;
  }
  if (command === "advise") {
    await doAdvise(args);
    return;
  }
  if (command === "run") {
    let record = null;
    const existing = ensureImported();
    if (args.reimport || !existing.record) {
      record = await doImport(args);
      if (!args.json) printImport(record);
    } else {
      record = existing.record;
    }
    const audit = await doAudit(args);
    const optimized = await doOptimize(args);
    const combined = {
      generatedAt: nowIso(),
      deploy: false,
      evidence: "synthetic",
      import: record,
      audit,
      optimization: optimized.report,
    };
    const file = join(REPORT_DIR, "atlas43-run-report.json");
    writeJson(file, combined);
    if (args.json) log(JSON.stringify(combined, null, 2));
    else {
      printAudit(audit);
      printOptimize(optimized);
      log("RUN report: " + file);
    }
    if (!audit.allPass) process.exitCode = 1;
    return;
  }
  throw Error("未知命令: " + command);
}

main().catch((error) => {
  console.error("ERROR: " + (error && error.stack ? error.stack : error));
  process.exitCode = 1;
});

#!/usr/bin/env node
import { join } from "node:path";
import { existsSync } from "node:fs";
import {
  CASES_DIR,
  DATA_DIR,
  EXPERIENCE_DIR,
  REPORT_DIR,
  WORKSPACE,
  ensureDir,
  parseArgv,
  readJson,
  readText,
  resetDir,
  writeJson,
  writeJsonl,
  writeText,
} from "./src/util.mjs";
import { loadOntology } from "./src/ontology.mjs";
import { buildAllFixtures, SENSITIVE_ENTITIES } from "./src/fixtures.mjs";
import { buildCases } from "./src/cases.mjs";
import { runBatch } from "./src/runner.mjs";
import { runOptimization } from "./src/optimize.mjs";

const USAGE = `电信计费本体测试用例生成、批跑与自优化（只读、deploy=false）

用法:
  node run-suite.mjs generate [--zip <telecom_billing_ontology_neo4j.zip>]
  node run-suite.mjs batch [--concurrency 8] [--json]
  node run-suite.mjs optimize [--json]
  node run-suite.mjs all [--concurrency 8] [--json]
  node run-suite.mjs selftest

说明:
  - 默认本体包: ../telecom_billing_ontology_neo4j.zip（SHA-256 冻结）
  - 被测引擎: ../../Atlas-Optimizer-1.0/AtlasOptimizer/engine.mjs
  - 参考实现: src/reference.mjs（独立重写，不调用被测引擎）
  - 所有输出写入 workspace/{data,cases,reports,experience}
  - 优化只提审候选，不自动发布；无真实流量分布，不宣称 95% 业务覆盖。
`;

function log(text) {
  process.stdout.write(text + "\n");
}

function loadAll(args) {
  const onto = loadOntology({ zipPath: args.zip });
  const { layerC, fixtures } = buildAllFixtures(onto);
  const cases = buildCases(onto, fixtures);
  return { onto, layerC, fixtures, cases };
}

function emitCases(context) {
  const { onto, layerC, fixtures, cases } = context;
  resetDir(DATA_DIR);
  resetDir(CASES_DIR);
  ensureDir(join(DATA_DIR, "layer-R"));
  ensureDir(join(DATA_DIR, "layer-C"));
  ensureDir(join(DATA_DIR, "layer-B"));
  ensureDir(join(DATA_DIR, "layer-M"));
  writeJson(join(DATA_DIR, "layer-R", "audit.json"), {
    sourceZip: onto.zipPath,
    zipSha256: onto.zipSha256,
    generatedAt: onto.generatedAt,
    note: "原样保留原始快照作质量基线；不修改原包。",
    audit: onto.auditR,
  });
  writeJsonl(join(DATA_DIR, "layer-C", "entities.full.jsonl"), layerC.full);
  writeJsonl(join(DATA_DIR, "layer-C", "entities.minimal.jsonl"), layerC.minimal);
  writeJsonl(join(DATA_DIR, "layer-C", "relations.jsonl"), layerC.edges);
  for (const [name, fixture] of Object.entries(fixtures)) {
    writeJson(join(DATA_DIR, "fixtures", name + ".json"), {
      id: fixture.id,
      layer: fixture.layer,
      description: fixture.description,
      tenant: "T_CN_01",
      seed: "deterministic-v1",
      nodes: fixture.nodeRows,
      edges: fixture.edgeRows,
      snapshot: fixture.snapshot,
    });
  }
  writeJsonl(join(CASES_DIR, "cases.jsonl"), cases);
  const groups = {};
  for (const testCase of cases) groups[testCase.group] = (groups[testCase.group] || 0) + 1;
  writeJson(join(CASES_DIR, "cases.summary.json"), {
    version: "1.0",
    ontologyZipSha256: onto.zipSha256,
    total: cases.length,
    groups,
  });
  return { cases: cases.length, groups };
}

function coverageOf(onto, fixtures, cases, batch) {
  const schemaCases = cases.filter((c) => c.group === "catalog-schema");
  const relationCases = cases.filter((c) => c.group === "catalog-relation");
  const directionCases = cases.filter((c) => c.group === "catalog-direction");
  const directionPath = directionCases.filter((c) => c.expect.status === "PATH").length;
  const directionDenied = directionCases.filter((c) => c.expect.status === "DENY").length;
  const onehop = cases.filter(
    (c) => c.group === "direct-onehop" || c.group === "reverse-onehop",
  );
  const byTag = {};
  for (const testCase of cases)
    for (const tag of testCase.tags || [])
      if (/^[A-G]$/.test(tag)) byTag[tag] = (byTag[tag] || 0) + 1;
  const hops = {};
  for (const testCase of cases.filter((c) => c.group === "multi-hop")) {
    const hop = testCase.expect.hop;
    hops[hop] = (hops[hop] || 0) + 1;
  }
  return {
    ontology: {
      sourceZipSha256: onto.zipSha256,
      domains: new Set([...onto.entities.values()].map((e) => e.domain)).size,
      entityTypes: onto.entities.size,
      relationTypes: onto.relations.size,
      directionTraversals: {
        total: directionCases.length,
        path: directionPath,
        guardBlockedStructure: directionDenied,
      },
      fields: onto.auditR.fields,
      originalSnapshot: {
        nodes: onto.auditR.nodes,
        edges: onto.auditR.edges,
        emptyIntervals: onto.auditR.emptyIntervals,
        duplicateBareIds: onto.auditR.duplicateBareIds,
        nodeIssues: onto.auditR.nodeIssues,
        relationIssues: onto.auditR.relationIssues,
        linkedEntityTypes: onto.auditR.linkedEntityTypes,
        unlinkedEntityTypes: onto.auditR.unlinkedEntityTypes,
      },
      typePairs: onto.auditR.typePairs,
    },
    cases: {
      total: cases.length,
      groups: batch.byGroup,
      schemaEntitiesCovered: new Set(schemaCases.map((c) => c.expect.target)).size,
      relationsCovered: new Set(relationCases.map((c) => c.expect.relation)).size,
      oneHopAssertions: {
        total: onehop.length,
        found: onehop.filter((c) => c.expect.status === "FOUND").length,
        privacyDenied: onehop.filter((c) => c.expect.status === "DENY").length,
      },
      multiHopByHops: hops,
      tagsAtoG: byTag,
    },
    fixtures: Object.fromEntries(
      Object.entries(fixtures).map(([name, f]) => [
        name,
        { layer: f.layer, nodes: f.snapshot.nodes.length, edges: f.snapshot.edges.length },
      ]),
    ),
  };
}

function batchMarkdown(onto, batch, coverage) {
  const lines = [];
  lines.push("# 电信计费本体测试批跑报告（合成样例）");
  lines.push("");
  lines.push("- 本体包 SHA-256: `" + onto.zipSha256 + "`");
  lines.push("- 生成时间: " + batch.generatedAt);
  lines.push(
    "- 用例: " +
      batch.passed +
      "/" +
      batch.caseCount +
      " 通过（" +
      batch.passRate +
      "%），失败 " +
      batch.failed +
      "；并发 " +
      batch.concurrency +
      "，耗时 " +
      batch.durationMs +
      " ms",
  );
  lines.push("- 被测引擎: `Atlas-Optimizer-1.0/AtlasOptimizer/engine.mjs`；期望值由 `src/reference.mjs` 独立生成");
  lines.push("");
  lines.push("## 分组结果");
  lines.push("");
  lines.push("| 分组 | 用例 | 通过 |");
  lines.push("| --- | ---: | ---: |");
  for (const [group, stat] of Object.entries(batch.byGroup).sort((a, b) =>
    a[0].localeCompare(b[0]),
  ))
    lines.push("| " + group + " | " + stat.total + " | " + stat.passed + " |");
  lines.push("");
  lines.push("## 预期状态分布");
  lines.push("");
  lines.push("| 状态 | 用例 | 通过 |");
  lines.push("| --- | ---: | ---: |");
  for (const [status, stat] of Object.entries(batch.byStatus).sort((a, b) =>
    a[0].localeCompare(b[0]),
  ))
    lines.push("| " + status + " | " + stat.total + " | " + stat.passed + " |");
  lines.push("");
  lines.push("## 本体与数据覆盖");
  lines.push("");
  lines.push(
    "- 实体字典: " +
      coverage.cases.schemaEntitiesCovered +
      "/" +
      coverage.ontology.entityTypes +
      "；关系定义: " +
      coverage.cases.relationsCovered +
      "/" +
      coverage.ontology.relationTypes,
  );
  lines.push(
    "- 有向遍历: " +
      coverage.ontology.directionTraversals.path +
      " 条 PATH + " +
      coverage.ontology.directionTraversals.guardBlockedStructure +
      " 条被入口 guard 拦截（敏感类型结构未公开，记为发现项）",
  );
  lines.push(
    "- 一跳断言: " +
      coverage.cases.oneHopAssertions.total +
      "（FOUND " +
      coverage.cases.oneHopAssertions.found +
      "，隐私 DENY " +
      coverage.cases.oneHopAssertions.privacyDenied +
      "）",
  );
  lines.push(
    "- 多跳正向（2~6 跳）: " + JSON.stringify(coverage.cases.multiHopByHops),
  );
  lines.push(
    "- 原始快照质量基线 R: " +
      coverage.ontology.originalSnapshot.nodes +
      " 节点 / " +
      coverage.ontology.originalSnapshot.edges +
      " 边；空区间 " +
      coverage.ontology.originalSnapshot.emptyIntervals +
      "；version_no 类型不符 " +
      (coverage.ontology.originalSnapshot.nodeIssues["invalid.version_no"] || 0) +
      "；裸编号重复 " +
      coverage.ontology.originalSnapshot.duplicateBareIds,
  );
  lines.push(
    "- 类型对最短距离: 可达 " +
      coverage.ontology.typePairs.reachable +
      "（≤6 跳 " +
      coverage.ontology.typePairs.within6 +
      "，>6 跳 " +
      coverage.ontology.typePairs.over6 +
      "），不可达 " +
      coverage.ontology.typePairs.unreachable,
  );
  lines.push("");
  if (batch.failures.length) {
    lines.push("## 失败明细");
    lines.push("");
    for (const failure of batch.failures)
      lines.push(
        "- `" +
          failure.id +
          "` " +
          failure.query +
          "：预期 " +
          failure.expectedStatus +
          "，实际 " +
          failure.actualStatus,
      );
  } else {
    lines.push("## 失败明细");
    lines.push("");
    lines.push("- 无。");
  }
  lines.push("");
  lines.push("## 口径说明");
  lines.push("");
  lines.push(
    "- 本批为可执行参数化用例（" +
      batch.caseCount +
      " 条），结构与部分多跳/金额/守卫全覆盖；不等同于 480 条逻辑预算全部完成，也不代表真实流量 95% 覆盖。",
  );
  lines.push("- 原始快照中 360 个节点的有效期为空区间、version_no 为字符串；合规样例使用修正后的合规模板与场景子图。");
  lines.push("");
  return lines.join("\n");
}

function optimizationMarkdown(result) {
  const a = result.alias;
  const lines = [];
  lines.push("# 电信计费本体自优化实验报告（合成样例）");
  lines.push("");
  lines.push("- 生成时间: " + result.generatedAt);
  lines.push("- 状态: `deploy: false`；证据: `synthetic`；不调用模型、不自动发布");
  lines.push("- 结论: " + (a.pass ? "PASS（候选可进入人工复核）" : "BLOCKED：" + a.reasons.join("；")));
  lines.push("");
  lines.push("## 候选别名");
  lines.push("");
  lines.push("| 词 | 目标 | 训练支持 | 独立留出改善 |");
  lines.push("| --- | --- | ---: | ---: |");
  for (const item of a.proposed)
    lines.push("| " + item.term + " | " + item.target + " | " + item.support + " | " + item.verified + " |");
  if (!a.proposed.length) lines.push("| — | — | — | — |");
  lines.push("");
  lines.push("## 训练 / 留出 / 保护");
  lines.push("");
  lines.push("| 集合 | 修复前 | 修复后 | 总数 |");
  lines.push("| --- | ---: | ---: | ---: |");
  lines.push("| train | " + a.training.before + " | " + a.training.after + " | " + a.training.total + " |");
  lines.push("| holdout | " + a.holdout.before + " | " + a.holdout.after + " | " + a.holdout.total + " |");
  lines.push("| guard | " + a.guards.before + " | " + a.guards.after + " | " + a.guards.total + " |");
  lines.push("");
  lines.push("- baseId: `" + a.baseId + "`；candidateId: `" + a.candidateId + "`");
  if (a.rejected.length) {
    lines.push("- 拒绝: " + a.rejected.map((r) => r.term + "（" + r.reason + "）").join("；"));
  }
  lines.push("");
  lines.push("## 经验记忆与本地建议");
  lines.push("");
  const ex = result.experience;
  const card = ex.card || {};
  lines.push("- 经验库: `" + ex.root + "`（SQLite，按 tenant 隔离；重复导入自动跳过）");
  lines.push(
    "- 经验卡: " +
      (card.verdict || "N/A") +
      "（pairs=" +
      card.pairs +
      ", families=" +
      card.families +
      ", fixes=" +
      card.fixes +
      ", batches=" +
      card.batches +
      ", checks=" +
      card.checks +
      "）",
  );
  lines.push("- 经验包: `" + ex.pack.file + "` checksum=`" + ex.pack.checksum + "`");
  lines.push(
    "- 无本地策略: `" +
      ex.adviceWithoutPolicy.action +
      "`（trial=" +
      JSON.stringify(ex.adviceWithoutPolicy.trial) +
      "）",
  );
  lines.push(
    "- 已批准本地策略: " +
      ex.adviceWithPolicy.map((x) => x.term + "→" + x.advice.action).join("，"),
  );
  lines.push("");
  lines.push("## 边界");
  lines.push("");
  lines.push("- 训练/留出数据来自同一合成回归批次，经验判定只决定是否值得再次验证，不构成上线验收。");
  lines.push("- 候选词表与经验包仅供人工审核；不修改被测引擎、本体定义或生产配置。");
  lines.push("");
  return lines.join("\n");
}

async function main() {
  const args = parseArgv(process.argv.slice(2));
  const command = args._[0] || "all";
  if (command === "help" || command === "--help") {
    log(USAGE);
    return;
  }
  const concurrency = Number(args.concurrency) || 8;
  if (command === "generate") {
    const context = loadAll(args);
    const summary = emitCases(context);
    if (args.json) log(JSON.stringify(summary, null, 2));
    else
      log(
        "GENERATE cases=" +
          summary.cases +
          " groups=" +
          Object.keys(summary.groups).length +
          " -> " +
          CASES_DIR,
      );
    return;
  }
  if (command === "batch" || command === "optimize" || command === "all") {
    const context = loadAll(args);
    const generated = emitCases(context);
    let batch = null;
    let coverage = null;
    let optimization = null;
    if (command === "batch" || command === "all") {
      ensureDir(REPORT_DIR);
      batch = await runBatch(context.onto, context.fixtures, context.cases, {
        concurrency,
      });
      writeJsonl(
        join(REPORT_DIR, "batch-results.jsonl"),
        batch.results,
      );
      coverage = coverageOf(
        context.onto,
        context.fixtures,
        context.cases,
        batch,
      );
      const batchReport = {
        sourceZip: context.onto.zipPath,
        zipSha256: context.onto.zipSha256,
        ...batch,
        coverage,
      };
      writeJson(join(REPORT_DIR, "batch-report.json"), batchReport);
      writeJson(join(REPORT_DIR, "coverage.json"), coverage);
      writeText(
        join(REPORT_DIR, "batch-report.md"),
        batchMarkdown(context.onto, batch, coverage),
      );
    }
    if (command === "optimize" || command === "all") {
      ensureDir(REPORT_DIR);
      optimization = await runOptimization(context.onto, context.fixtures, {
        experienceRoot: EXPERIENCE_DIR,
        reportDir: REPORT_DIR,
      });
      writeJson(join(REPORT_DIR, "optimization-report.json"), optimization);
      writeText(
        join(REPORT_DIR, "optimization-report.md"),
        optimizationMarkdown(optimization),
      );
    }
    const summary = {
      generatedAt: new Date().toISOString(),
      deploy: false,
      evidence: "synthetic",
      sourceZip: context.onto.zipPath,
      zipSha256: context.onto.zipSha256,
      generated,
      batch: batch
        ? {
            caseCount: batch.caseCount,
            passed: batch.passed,
            failed: batch.failed,
            passRate: batch.passRate,
            durationMs: batch.durationMs,
            byGroup: batch.byGroup,
            byStatus: batch.byStatus,
          }
        : null,
      optimization: optimization
        ? {
            pass: optimization.alias.pass,
            aliases: optimization.alias.aliases,
            training: {
              before: optimization.alias.training.before,
              after: optimization.alias.training.after,
              total: optimization.alias.training.total,
            },
            holdout: {
              before: optimization.alias.holdout.before,
              after: optimization.alias.holdout.after,
              total: optimization.alias.holdout.total,
            },
            guards: {
              before: optimization.alias.guards.before,
              after: optimization.alias.guards.after,
              total: optimization.alias.guards.total,
            },
            verdict: optimization.experience.verdict,
            adviceWithoutPolicy: optimization.experience.adviceWithoutPolicy.action,
            adviceWithPolicy: optimization.experience.adviceWithPolicy.map(
              (x) => ({ term: x.term, action: x.advice.action }),
            ),
          }
        : null,
    };
    if (command === "all") {
      ensureDir(REPORT_DIR);
      writeJson(join(REPORT_DIR, "summary.json"), summary);
    }
    if (args.json) log(JSON.stringify(summary, null, 2));
    else {
      if (batch)
        log(
          "BATCH " +
            batch.passed +
            "/" +
            batch.caseCount +
            " passed (" +
            batch.passRate +
            "%) failed=" +
            batch.failed +
            " concurrency=" +
            batch.concurrency +
            " durationMs=" +
            batch.durationMs,
        );
      if (optimization)
        log(
          "OPTIMIZE " +
            (optimization.alias.pass ? "PASS" : "BLOCKED") +
            " aliases=" +
            Object.keys(optimization.alias.aliases).length +
            " train=" +
            optimization.alias.training.before +
            "/" +
            optimization.alias.training.total +
            "->" +
            optimization.alias.training.after +
            "/" +
            optimization.alias.training.total +
            " holdout=" +
            optimization.alias.holdout.before +
            "/" +
            optimization.alias.holdout.total +
            "->" +
            optimization.alias.holdout.after +
            "/" +
            optimization.alias.holdout.total +
            " verdict=" +
            optimization.experience.verdict +
            " advice=" +
            optimization.experience.adviceWithPolicy
              .map((x) => x.term + "→" + x.advice.action)
              .join(","),
        );
      log("REPORTS " + REPORT_DIR);
    }
    if (batch && batch.failed > 0) process.exitCode = 1;
    return;
  }
  if (command === "selftest") {
    const context = loadAll(args);
    const generated = emitCases(context);
    const batch = await runBatch(context.onto, context.fixtures, context.cases, {
      concurrency,
    });
    const opt = await runOptimization(context.onto, context.fixtures, {
      experienceRoot: EXPERIENCE_DIR,
      reportDir: REPORT_DIR,
    });
    if (batch.failed !== 0) throw Error("批跑存在失败用例: " + batch.failed);
    const onDiskCases = readText(join(CASES_DIR, "cases.jsonl"))
      .trim()
      .split(/\r?\n/);
    if (onDiskCases.length !== generated.cases)
      throw Error("磁盘用例数与生成数不一致");
    const hopFile = readJson(join(DATA_DIR, "fixtures", "hop-lab.json"));
    if (hopFile.snapshot.nodes.length !== 44 || hopFile.snapshot.edges.length !== 43)
      throw Error("hop-lab 场景子图规模不符");
    const layerR = readJson(join(DATA_DIR, "layer-R", "audit.json"));
    const r = layerR.audit;
    if (
      r.nodes !== 360 ||
      r.edges !== 94 ||
      r.emptyIntervals !== 360 ||
      (r.nodeIssues["invalid.version_no"] || 0) !== 360 ||
      r.duplicateBareIds !== 54 ||
      r.typePairs.reachable !== 2256 ||
      r.typePairs.unreachable !== 12024
    )
      throw Error("原始快照 R 质量基线统计不符");
    if (!opt.alias.pass) throw Error("自优化未通过: " + opt.alias.reasons.join(";"));
    if (!["TRIAL", "WEAK", "STALE"].includes(opt.experience.verdict))
      throw Error("经验判定异常: " + opt.experience.verdict);
    if (opt.experience.adviceWithoutPolicy.action !== "KEEP")
      throw Error("无策略建议应为 KEEP");
    if (
      !opt.experience.adviceWithPolicy.every(
        (x) => x.advice.action === "TRY_LOCAL_ROUTE",
      )
    )
      throw Error("已批准策略应给出 TRY_LOCAL_ROUTE");
    log(
      "OK · cases=" +
        generated.cases +
        " batch=" +
        batch.passed +
        "/" +
        batch.caseCount +
        " aliases=" +
        Object.keys(opt.alias.aliases).length +
        " verdict=" +
        opt.experience.verdict,
    );
    return;
  }
  throw Error("未知命令 " + command);
}

main().catch((error) => {
  console.error("ERROR: " + (error && error.stack ? error.stack : error));
  process.exitCode = 1;
});

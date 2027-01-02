// Merge the active real-usage suite (enterprise 24 + telecom 76) with the
// Atlas 3.2.1 package tests (469 interactions across 8 sets).
//
// Rules:
//   - The 24 enterprise questions in the active suite are exactly the 24
//     questions in AtlasNext 3.2.1's `session` set. They are deduplicated:
//     the AtlasNext result replaces the legacy AtlasEnterprise result; the
//     legacy 18/24 baseline is kept only as a historical comparison.
//   - All 469 AtlasNext 3.2.1 interactions are included (including 15 follow-up
//     turns in `follow`). They use two fixtures (S01 / hybrid), so this catalog
//     is a merged inventory, not a single-fixture request batch.
//   - Existing telecom 76 cases are a different agent (8006 NL->Cypher) and are
//     kept as a separate system in the merged catalog.
//   - optimizer-178.jsonl is a subset of 178 cases from transfer/challenge/
//     acceptance/fresh, not 178 additional cases.
import { readFileSync, writeFileSync, statSync } from "node:fs";
import { dirname, join, basename } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..", "..");
const PKG = join(ROOT, "design-package-3.2.1", "Hybrid-Billing");
const VENDOR = join(ROOT, "runtime", "integration", "archive", "atlas-3.2.1-vendor-release");
const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};
const RELEASE = arg("release", join(PKG, "next", "release"));
const label = arg("label", basename(RELEASE));
const readJsonl = (p) =>
  readFileSync(p, "utf8")
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line));
const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));
const count = (rows, fn) => rows.reduce((n, r) => n + (fn(r) ? 1 : 0), 0);
const pct = (n, d) => (d ? +((n / d) * 100).toFixed(2) : null);

const newGrades = readJsonl(join(RELEASE, "grades.jsonl"));
const vendorGrades = readJsonl(join(VENDOR, "grades.jsonl"));
const optimizer = readJsonl(join(RELEASE, "optimizer-178.jsonl"));
const vendorOptimizer = readJsonl(join(VENDOR, "optimizer-178.jsonl"));
const currentManifest = readJsonl(join(ROOT, "runtime", "integration", "suite-manifest.jsonl"));
const currentBatch = readJson(join(ROOT, "runtime", "integration", "eval-batch-usage-state.json"));
const freshFirst = readJsonl(join(PKG, "next", "history", "r3", "fresh-graded.jsonl"));

const SET_INFO = {
  session: {
    label: "补传会话 S01（原企业 24）",
    fixture: "S01",
    runner: "atlasnext-local-quickjs",
    note: "18 条标准问法 + 6 条口语变体；与当前企业 24 条原问完全相同",
  },
  old: {
    label: "客户原问 240",
    fixture: "hybrid",
    runner: "atlasnext-local-quickjs",
    note: "旧客户首轮问题；用于开发回归，保留全部失败",
  },
  follow: {
    label: "第二轮续答 15",
    fixture: "hybrid",
    runner: "atlasnext-local-quickjs",
    note: "原问澄清后的续答；id 以 b 结尾",
  },
  transfer: {
    label: "无编号迁移 64",
    fixture: "hybrid",
    runner: "atlasnext-local-quickjs",
    note: "48 个取数任务 + 16 个边界任务",
  },
  dept: {
    label: "部门与请求 12",
    fixture: "hybrid + ATLAS_DEPT=技术中心",
    runner: "atlasnext-local-quickjs",
    note: "4 授权读取 + 4 范围拒绝 + 4 HTTP 拦截",
  },
  challenge: {
    label: "压力题 42",
    fixture: "hybrid",
    runner: "atlasnext-local-quickjs",
    note: "开发期难度题；修复后转回归",
  },
  acceptance: {
    label: "追加题 32",
    fixture: "hybrid",
    runner: "atlasnext-local-quickjs",
    note: "追加验收题；修复后转回归",
  },
  fresh: {
    label: "冻结后新增 40",
    fixture: "hybrid",
    runner: "atlasnext-local-quickjs",
    note: "首测 37/40；修复后同批复验 40/40，当前为回归集",
  },
};

const oldEnterprise = currentManifest.filter((r) => r.suite === "enterprise");
const telecom = currentManifest.filter((r) => r.suite === "cypher");
const sessionRows = newGrades.filter((r) => r.set === "session");
const sessionByCode = new Map(sessionRows.map((r) => [r.id, r]));
const enterpriseOverlap = oldEnterprise.map((r) => {
  const s = sessionByCode.get(r.code);
  return { code: r.code, legacyQuery: r.query, atlasNextQuery: s?.message ?? null, textEqual: s?.message === r.query };
});
const optimizerIds = new Set(optimizer.map((r) => r.id));
const vendorById = new Map(vendorGrades.map((r) => [r.id, r]));
const newById = new Map(newGrades.map((r) => [r.id, r]));

const catalog = [];
for (const r of newGrades) {
  if (r.set === "follow" && !r.id.endsWith("b")) throw new Error(`unexpected follow id ${r.id}`);
  const info = SET_INFO[r.set];
  if (!info) throw new Error(`unknown set ${r.set}`);
  catalog.push({
    uid: `A321:${r.set}:${r.id}`,
    system: "AtlasNext/EnterpriseCare 3.2.1",
    suite: "atlas-next-3.2.1",
    set: r.set,
    group: info.label,
    slice: r.slice,
    kind: r.set === "follow" ? "followup" : "initial",
    fixture: info.fixture,
    runner: info.runner,
    id: r.id,
    message: r.message,
    expectedAction: r.expected,
    optimizer178: optimizerIds.has(r.id),
    source: `design-package-3.2.1/Hybrid-Billing/next/eval + release/${basename(RELEASE)}/grades.jsonl`,
    note: info.note,
  });
}
for (const r of telecom) {
  catalog.push({
    uid: `TELECOM:${r.code}`,
    system: "telecom-cypher-8006 (legacy real model)",
    suite: "telecom-cypher",
    set: "telecom",
    group: r.group,
    slice: r.reference?.cat || r.group,
    kind: "initial",
    fixture: "n/a",
    runner: "agent-eval-real-deepseek",
    id: r.code,
    message: r.query,
    expectedAction: "PASS",
    optimizer178: false,
    source: "runtime/integration/suite-manifest.jsonl",
    expectedMustContain: r.expected_rules?.must_contain ?? [],
    expectedMustNotContain: r.expected_rules?.must_not_contain ?? [],
    note: "既有电信 NL→Cypher 真实模型用例；不在 3.2.1 本地仿真能力内",
  });
}

const newPass = count(newGrades, (r) => r.pass);
const newDirect = newGrades.filter((r) => r.direct);
const newGuard = newGrades.filter((r) => !r.direct);
const vendorPass = count(vendorGrades, (r) => r.pass);
const changedVsVendor = newGrades
  .filter((r) => vendorById.get(r.id)?.pass !== r.pass)
  .map((r) => ({ id: r.id, set: r.set, vendor: vendorById.get(r.id)?.pass, run: r.pass }));

const bySet = {};
for (const [set, info] of Object.entries(SET_INFO)) {
  const rows = newGrades.filter((r) => r.set === set);
  bySet[set] = {
    label: info.label,
    n: rows.length,
    pass: count(rows, (r) => r.pass),
    fail: count(rows, (r) => !r.pass),
    direct: count(rows, (r) => r.direct),
    passedDirect: count(rows, (r) => r.direct && r.pass),
    guard: count(rows, (r) => !r.direct),
    passedGuard: count(rows, (r) => !r.direct && r.pass),
    failures: rows.filter((r) => !r.pass).map((r) => `${r.id} ${r.miss}`),
  };
}
const bySlice = {};
for (const r of newGrades) {
  const k = `${r.set} / ${r.slice}`;
  bySlice[k] ??= { n: 0, pass: 0, fail: 0, failures: [] };
  bySlice[k].n++;
  if (r.pass) bySlice[k].pass++;
  else {
    bySlice[k].fail++;
    bySlice[k].failures.push(`${r.id} ${r.miss}`);
  }
}

const telecomStateRows = currentBatch.results
  .filter((t) => t.envCode === "TELECOM-CYPHER-AGENT")
  .flatMap((t) => t.rows);
const enterpriseStateRows = currentBatch.results
  .filter((t) => t.envCode === "STUDIO-ENTERPRISE-BILLING")
  .flatMap((t) => t.rows);
const telecomPass = count(telecomStateRows, (r) => r.status === "PASS");
const telecomFail = telecomStateRows.filter((r) => r.status !== "PASS").map((r) => `${r.code} ${r.status}`);
const oldEnterprisePass = count(enterpriseStateRows, (r) => r.status === "PASS");

const summary = {
  generatedAt: new Date().toISOString(),
  atlasNextResults: {
    releaseDir: RELEASE,
    label,
    gradesMtime: statSync(join(RELEASE, "grades.jsonl")).mtime.toISOString(),
    totalInteractions: newGrades.length,
    pass: newPass,
    fail: newGrades.length - newPass,
    passRate: pct(newPass, newGrades.length),
    direct: { total: newDirect.length, pass: count(newDirect, (r) => r.pass), passRate: pct(count(newDirect, (r) => r.pass), newDirect.length) },
    guard: { total: newGuard.length, pass: count(newGuard, (r) => r.pass), passRate: pct(count(newGuard, (r) => r.pass), newGuard.length) },
    bySet,
    bySlice,
    failures: newGrades.filter((r) => !r.pass).map((r) => ({ id: r.id, set: r.set, slice: r.slice, message: r.message, expected: r.expected, actual: r.actual, miss: r.miss, issue: r.issue })),
    firstRunFresh: {
      total: freshFirst.length,
      pass: count(freshFirst, (r) => r.pass),
      passRate: pct(count(freshFirst, (r) => r.pass), freshFirst.length),
      failedIds: freshFirst.filter((r) => !r.pass).map((r) => r.id),
      source: "next/history/r3/fresh-graded.jsonl",
      note: "修复前冻结首测；当前复验组为回归，不等于首测未知样本准确率",
    },
  },
  vendorSnapshot: {
    totalInteractions: vendorGrades.length,
    pass: vendorPass,
    passRate: pct(vendorPass, vendorGrades.length),
    changedVsVendor,
  },
  overlap: {
    legacyEnterpriseCases: oldEnterprise.length,
    matchedByCodeAndText: count(enterpriseOverlap, (r) => r.textEqual),
    enterpriseOverlap,
    legacyEnterprisePass: oldEnterprisePass,
    atlasNextSessionPass: count(sessionRows, (r) => r.pass),
    policy: "企业 24 条以 AtlasNext 3.2.1 session 结果为准；旧 AtlasEnterprise 18/24 仅作历史对照，不重复计入",
  },
  optimizer178: {
    count: optimizer.length,
    vendorCount: vendorOptimizer.length,
    overlapWithAtlasNext: count(optimizer, (r) => newById.has(r.id)),
    additiveCases: 0,
    slices: optimizer.reduce((m, r) => ((m[r.slice] = (m[r.slice] ?? 0) + 1), m), {}),
  },
  legacyTelecom: {
    total: telecomStateRows.length,
    pass: telecomPass,
    fail: telecomFail,
    passRate: pct(telecomPass, telecomStateRows.length),
    source: "runtime/integration/eval-batch-usage-state.json",
    note: "8006 NL→Cypher 真实 DeepSeek 链路的既有结果；未在本次 3.2.1 本地仿真中重跑",
  },
  merged: {
    uniqueInteractions: newGrades.length + telecomStateRows.length,
    atlasNext: newGrades.length,
    legacyTelecom: telecomStateRows.length,
    duplicateLegacyEnterpriseRemoved: enterpriseOverlap.length,
    optimizerSubsetNotAdditive: optimizer.length,
    combinedPass: newPass + telecomPass,
    combinedPassRate: pct(newPass + telecomPass, newGrades.length + telecomStateRows.length),
    note: "合计数混用 AtlasNext 3.2.1 本地仿真与既有真实模型结果；仅供清单级计数，不能当作同口径统一准确率",
  },
  caveats: [
    "3.2.1 的 8 组包含重复意图、15 条续答与 12 条协议/权限测试；包方与本次报告均不建议把它们当成一个生产准确率。",
    "新的 240/15/64/12/42/32 是开发/回归题；唯一冻结首测为 fresh 40 条，首测 37/40（92.5%），修复后 40/40。",
    "本次 Windows 运行需要为 LadybugDB 补充 OpenSSL 3 DLL 的 PATH；包内默认未带这两个 DLL。",
    "旧企业 24 条与新 session 24 条文本完全相同；已去重，新结果替代旧 18/24。",
    "电信 76 条使用另一个 Agent/运行时，3.2.1 资产包不包含该能力，单独列示。",
  ],
};

const outDir = HERE;
writeFileSync(join(outDir, "merged-catalog.jsonl"), catalog.map((r) => JSON.stringify(r)).join("\n") + "\n", "utf8");
const telecomByCode = new Map(telecomStateRows.map((r) => [r.code, r]));
const mergedResults = catalog.map((r) => {
  if (r.suite === "atlas-next-3.2.1") {
    const g = newById.get(r.id);
    return {
      uid: r.uid,
      system: r.system,
      suite: r.suite,
      set: r.set,
      id: r.id,
      message: r.message,
      pass: g.pass,
      expectedAction: g.expected,
      actualAction: g.actual,
      direct: g.direct,
      evidence: g.evidence,
      miss: g.miss,
      issue: g.issue,
      traceId: g.traceId,
      ms: g.ms,
    };
  }
  const t = telecomByCode.get(r.id);
  return {
    uid: r.uid,
    system: r.system,
    suite: r.suite,
    set: r.set,
    id: r.id,
    message: r.message,
    pass: t.status === "PASS",
    status: t.status,
    score: t.score,
    executionId: t.executionId,
    ruleFails: t.ruleFails,
    reason: t.reason,
    answer: t.answer,
  };
});
writeFileSync(join(outDir, "merged-results.jsonl"), mergedResults.map((r) => JSON.stringify(r)).join("\n") + "\n", "utf8");
writeFileSync(join(outDir, "merged-summary.json"), JSON.stringify(summary, null, 2) + "\n", "utf8");
console.log(
  JSON.stringify(
    {
      catalog: catalog.length,
      atlasNext: { total: newGrades.length, pass: newPass, passRate: pct(newPass, newGrades.length) },
      bySet: Object.fromEntries(Object.entries(bySet).map(([k, v]) => [k, `${v.pass}/${v.n}`])),
      direct: summary.atlasNextResults.direct,
      guard: summary.atlasNextResults.guard,
      legacyTelecom: { total: telecomStateRows.length, pass: telecomPass, passRate: pct(telecomPass, telecomStateRows.length) },
      merged: summary.merged,
      changedVsVendor,
    },
    null,
    2,
  ),
);

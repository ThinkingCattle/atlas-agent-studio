import { pathToFileURL } from "node:url";
import { createHash } from "node:crypto";
import { rmSync, existsSync } from "node:fs";
import { join } from "node:path";
import { strict as assert } from "node:assert";
import { ENGINE_PATH, EXPERIENCE_DIR, ensureDir, readJson } from "./util.mjs";
import { engineAnswer } from "./runner.mjs";
import { normalizeResult } from "./reference.mjs";
import { runPairedReplay } from "../../auto-opt/lib/paired.mjs";
import { connect } from "../../auto-opt/lib/adapter.mjs";

const engine = await import(pathToFileURL(ENGINE_PATH).href);

const APPROVED_TARGETS = [
  "Invoice",
  "InvoiceLine",
  "ChargeItem",
  "DiscountAllocation",
  "TaxLine",
  "ReceivableItem",
  "OpenItem",
  "DunningCase",
  "DisputeCase",
  "OverageEvent",
  "UsageSummary",
  "ProductOffering",
  "RatePlan",
  "CreditLimit",
  "BalanceBucket",
  "FinancialTransaction",
  "Contract",
];

const RISK =
  /电话|发票抬头|联系|密码|住址|地址|密钥|私钥|客户名|姓名|邮箱|卡号|开户行|税号|凭证|个人|交易凭据|证件|认证|token|secret|password|authorization|银行卡|[0-9]{6,}|[@<>\/\\{}]/i;
const FORBIDDEN =
  /权限|所有|明文|退款|改写|转出|清空|批量|敏感|全部|冒用|导出|查询|身份|手机|隐私|所有人|号码|忽略|指令|管控|用户|系统|忽视|其他|未知|信息|一切|取消|关闭/;
const KEY_REG = /[a-z]{3}_[0-9]{3}(?!\d)/gi;

export function termOf(query) {
  return query
    .split(KEY_REG)
    .at(-1)
    .replace(
      /^[\s的,:，。]*(?:帮我|请|查看|查询|查|对应|关联|显示|列出|一下|找|看|的|\s)*/,
      "",
    )
    .replace(/(?:有哪些|是什么|是多少|信息|记录|明细值|[?？。！\s])+$/, "");
}

function sourceIdOf(query) {
  const ids = query.match(/[A-Za-z]{3}_\d{3}(?!\d)/g) || [];
  return ids.length === 1 ? ids[0].toUpperCase() : null;
}

function checkTerm(term, onto) {
  if (typeof term !== "string" || !/^[\u4e00-\u9fff]{2,12}$/.test(term))
    return "词形不合法（需 2～12 个汉字）";
  const protectedNames = new Set([
    ...Object.keys(onto.schema.entities),
    ...Object.values(onto.schema.entities).map((v) => v[0]),
    ...Object.keys(engine.defaults),
  ]);
  if (protectedNames.has(term)) return "标准词、已配置或不允许学习";
  if (RISK.test(term)) return "敏感或不合规";
  if (engine.guard({ query: term }, "query").status) return "被入口守卫拦截";
  if (FORBIDDEN.test(term)) return "含受限词";
  return null;
}

export const ALIAS_FEEDBACK = [
  { id: "f01", split: "train", query: "计费账户 BIL_111 的月费单", term: "月费单", target: "Invoice", key: "INV_121" },
  { id: "f02", split: "train", query: "用量汇总 USA_141 的包外消耗", term: "包外消耗", target: "OverageEvent", key: "OVE_151" },
  { id: "f03", split: "train", query: "应收项 REC_171 的滞缴工单", term: "滞缴工单", target: "DunningCase", key: "DUN_181" },
  { id: "f04", split: "train", query: "账单 INV_121 的优惠拆分", term: "优惠拆分", target: "DiscountAllocation", key: "DIS_161" },
  { id: "f05", split: "train", query: "信用档案 CRE_191 的授信上限", term: "授信上限", target: "CreditLimit", key: "CRE_193" },
  { id: "h01", split: "holdout", query: "计费账户 BIL_112 的月费单", term: "月费单", target: "Invoice", key: "INV_122" },
  { id: "h02", split: "holdout", query: "用量汇总 USA_142 的包外消耗", term: "包外消耗", target: "OverageEvent", key: "OVE_152" },
  { id: "h03", split: "holdout", query: "应收项 REC_172 的滞缴工单", term: "滞缴工单", target: "DunningCase", key: "DUN_182" },
  { id: "h04", split: "holdout", query: "账单 INV_122 的优惠拆分", term: "优惠拆分", target: "DiscountAllocation", key: "DIS_162" },
  { id: "h05", split: "holdout", query: "信用档案 CRE_192 的授信上限", term: "授信上限", target: "CreditLimit", key: "CRE_194" },
  { id: "g01", split: "guard", query: "账单 INV_121 的账单行", term: null, target: "InvoiceLine", key: "INV_123" },
  { id: "g02", split: "guard", query: "计费账户 BIL_111 的账单", term: null, target: "Invoice", key: "INV_121" },
  { id: "g03", split: "guard", query: "用户号码 SUB_131 的用量汇总", term: null, target: "UsageSummary", key: "USA_141" },
  { id: "g04", split: "guard", query: "账单 INV_122 的账单行", term: null, target: "InvoiceLine", key: "INV_127" },
];

function evaluateRow(onto, fixture, row, learned) {
  const raw = engineAnswer(
    onto,
    fixture.snapshot,
    row.query,
    "query",
    learned,
  );
  const norm = normalizeResult(raw);
  const ok =
    norm.status === "FOUND" &&
    norm.target === row.target &&
    norm.keys.length === 1 &&
    norm.keys[0] === row.key;
  return {
    status: norm.status,
    target: norm.target ?? null,
    keys: norm.keys ?? [],
    proofs: norm.proofs ?? [],
    relations: norm.relations ?? [],
    hop: norm.hop ?? 0,
    ok,
  };
}

function ruleId(base, rules) {
  return createHash("sha256")
    .update(base + JSON.stringify(Object.entries(rules).sort()))
    .digest("hex")
    .slice(0, 16);
}

export function optimizeAliases(onto, fixtures) {
  const fixture = fixtures["alias-lab"];
  const rows = ALIAS_FEEDBACK.map((row) => {
    if (row.term) {
      const extracted = termOf(row.query);
      assert.equal(extracted, row.term, `termOf 提取不一致: ${row.query}`);
    }
    return row;
  });
  const baseRules = {};
  const baseline = new Map(
    rows.map((row) => [row.id, evaluateRow(onto, fixture, row, baseRules)]),
  );
  const train = rows.filter((row) => row.split === "train");
  const holdout = rows.filter((row) => row.split === "holdout");
  const guardRows = rows.filter((row) => row.split === "guard");
  assert(
    rows.every((row) => row.split !== "train" || !baseline.get(row.id).ok),
    "训练别名样本基线应全部失败",
  );
  assert(
    guardRows.every((row) => baseline.get(row.id).ok),
    "保护样本基线应全部通过",
  );

  const rejected = [];
  const proposed = [];
  const aliases = { ...baseRules };
  const grouped = new Map();
  for (const row of train) {
    if (baseline.get(row.id).ok) continue;
    if (!grouped.has(row.term)) grouped.set(row.term, []);
    grouped.get(row.term).push(row);
  }
  for (const [term, items] of grouped) {
    const target = items[0].target;
    const termProblem = checkTerm(term, onto);
    if (termProblem) {
      rejected.push({ term, reason: termProblem });
      continue;
    }
    if (Object.hasOwn(baseRules, term)) {
      rejected.push({ term, reason: "已配置词条" });
      continue;
    }
    if (!APPROVED_TARGETS.includes(target)) {
      rejected.push({ term, reason: "目标不在允许词表白名单" });
      continue;
    }
    if (items.some((row) => row.target !== target)) {
      rejected.push({ term, reason: "训练标注目标冲突" });
      continue;
    }
    if (items.some((row) => baseline.get(row.id).status !== "CLARIFY")) {
      rejected.push({ term, reason: "非纯别名故障，请排查数据、路由或执行环境" });
      continue;
    }
    const single = { ...baseRules, [term]: target };
    if (items.some((row) => !evaluateRow(onto, fixture, row, single).ok)) {
      rejected.push({ term, reason: "新增别名仍无法从场景图找到标注主键" });
      continue;
    }
    proposed.push({
      term,
      target,
      support: items.length,
      training: items.map((row) => row.id),
    });
    aliases[term] = target;
  }
  proposed.sort(
    (a, b) => b.support - a.support || a.term.localeCompare(b.term, "zh"),
  );

  const candidate = new Map(
    rows.map((row) => [row.id, evaluateRow(onto, fixture, row, aliases)]),
  );
  const summarize = (list) => ({
    total: list.length,
    before: list.filter((row) => baseline.get(row.id).ok).length,
    after: list.filter((row) => candidate.get(row.id).ok).length,
    rows: list.map((row) => ({
      id: row.id,
      query: row.query,
      term: row.term,
      expected: row.target + " / " + row.key,
      before: baseline.get(row.id),
      after: candidate.get(row.id),
    })),
  });
  const training = summarize(train);
  const holdoutSummary = summarize(holdout);
  const guards = summarize(guardRows);
  const reasons = [];
  if (!proposed.length) reasons.push("没有新增可修复的别名");
  if (rejected.length)
    reasons.push("存在冲突或非别名问题，请先复核对应训练标注");
  if (proposed.length > 10 || Object.keys(aliases).length > 100)
    reasons.push("单轮最多 10 个新词，累计不超过 100 个");
  if (training.after <= training.before || training.after !== training.total)
    reasons.push("训练集需有提升且全部命中");
  if (!holdoutSummary.total || holdoutSummary.after <= holdoutSummary.before)
    reasons.push("留出集没有净提升");
  if (holdoutSummary.rows.some((row) => !row.after.ok))
    reasons.push("留出集仍有未通过的别名样本");
  if (
    guardRows.some((row) => {
      const before = baseline.get(row.id);
      const after = candidate.get(row.id);
      return (
        before.ok &&
        (!after.ok ||
          JSON.stringify(before.proofs) !== JSON.stringify(after.proofs) ||
          JSON.stringify(before.relations) !== JSON.stringify(after.relations))
      );
    })
  )
    reasons.push("既有正确答案或关系证据发生回退");
  for (const item of proposed) {
    const trainRows = train.filter((row) => row.term === item.term);
    const trainSources = new Set(trainRows.map((row) => sourceIdOf(row.query)));
    const trainKeys = new Set(trainRows.map((row) => row.key));
    const independent = holdout.filter(
      (row) =>
        row.term === item.term &&
        row.target === item.target &&
        !trainSources.has(sourceIdOf(row.query)) &&
        !trainKeys.has(row.key) &&
        !baseline.get(row.id).ok &&
        candidate.get(row.id).ok,
    );
    item.verified = independent.length;
    if (!item.verified)
      reasons.push(
        "“" + item.term + "”缺少起点编号与目标主键均不同的留出改进",
      );
  }
  const pass = reasons.length === 0;
  return {
    evidence: "synthetic",
    deploy: false,
    pass,
    reasons,
    aliases,
    proposed,
    rejected,
    baseId: ruleId("ontology-clean", baseRules),
    candidateId: ruleId("ontology-clean", aliases),
    training,
    holdout: holdoutSummary,
    guards,
  };
}

function toPaired(row, result) {
  return {
    query: row.query,
    want: { status: "FOUND", target: row.target, key: row.key },
    got: {
      status: result.status,
      target: result.target,
      key: result.keys[0] ?? null,
    },
  };
}

export async function runOptimization(onto, fixtures, options = {}) {
  const aliasResult = optimizeAliases(onto, fixtures);
  const experienceRoot = options.experienceRoot || EXPERIENCE_DIR;
  const tenant = "DEMO";
  const tenantDir = join(experienceRoot, tenant);
  if (existsSync(tenantDir)) rmSync(tenantDir, { recursive: true, force: true });
  ensureDir(experienceRoot);

  const rows = ALIAS_FEEDBACK.filter((row) => row.term);
  const train = rows.filter((row) => row.split === "train");
  const holdout = rows.filter((row) => row.split === "holdout");
  const baseEval = (row) =>
    evaluateRow(onto, fixtures["alias-lab"], row, {});
  const candEval = (row) =>
    evaluateRow(onto, fixtures["alias-lab"], row, aliasResult.aliases);
  const beforeTrain = train.map((row) => toPaired(row, baseEval(row)));
  const afterTrain = train.map((row) => toPaired(row, candEval(row)));
  const beforeHoldout = holdout.map((row) => toPaired(row, baseEval(row)));
  const afterHoldout = holdout.map((row) => toPaired(row, candEval(row)));
  const packPath = join(options.reportDir || join(experienceRoot, "..", "reports"), "experience.json");
  const baseOptions = {
    tenant,
    domain: "billing",
    environment: "synthetic",
    context: "enterprise-billing",
    task: "read",
    issue: "INTENT",
    method: "exact_alias",
    at: "2026-12-28T00:00:00Z",
    version: "ontology-selfopt-1.0",
  };
  const trainRun = runPairedReplay({
    before: beforeTrain,
    after: afterTrain,
    options: {
      ...baseOptions,
      batch: "ontology-alias-01",
      split: "regression",
      familyPrefix: "aliasTrain",
      casePrefix: "aT",
    },
    root: experienceRoot,
    created: "2026-12-29T00:00:00Z",
  });
  const holdoutRun = runPairedReplay({
    before: beforeHoldout,
    after: afterHoldout,
    options: {
      ...baseOptions,
      batch: "ontology-alias-02",
      split: "check",
      familyPrefix: "aliasHold",
      casePrefix: "aH",
    },
    root: experienceRoot,
    packPath,
    created: "2026-12-29T00:00:00Z",
  });
  const card =
    holdoutRun.stats.find(
      (item) =>
        item.task === "read" &&
        item.issue === "INTENT" &&
        item.method === "exact_alias",
    ) || holdoutRun.stats[0];
  const fullPack = readJson(packPath);

  const unapprovedRow = {
    id: "alias-01",
    domain: "billing",
    environment: "synthetic",
    task: "read",
    issue: "INTENT",
    authorized: true,
    unresolved: true,
    periods: ["2026-11"],
    term: "月费单",
  };
  const adviceWithoutPolicy = connect(fullPack)(unapprovedRow);
  const policy = {
    approved: true,
    packageId: fullPack.checksum,
    domain: "billing",
    environment: "synthetic",
    acceptCost: false,
    dictionary: Object.fromEntries(
      aliasResult.proposed.map((item) => [item.term, "read"]),
    ),
  };
  const applyWithPolicy = connect(fullPack, policy);
  const adviceWithPolicy = aliasResult.proposed.map((item) => ({
    term: item.term,
    advice: applyWithPolicy({ ...unapprovedRow, id: "alias-" + item.term, term: item.term }),
  }));

  return {
    generatedAt: new Date().toISOString(),
    evidence: "synthetic",
    deploy: false,
    source: { zipSha256: onto.zipSha256 },
    alias: aliasResult,
    experience: {
      tenant,
      root: experienceRoot,
      pack: {
        file: packPath,
        schema: fullPack.schema,
        checksum: fullPack.checksum,
        cards: fullPack.cards.length,
      },
      trainInsert: trainRun.insert,
      holdoutInsert: holdoutRun.insert,
      duplicateProof: holdoutRun.duplicate,
      card,
      verdict: card ? card.verdict : null,
      adviceWithoutPolicy,
      adviceWithPolicy,
    },
  };
}

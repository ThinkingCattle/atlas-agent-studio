import { isDeepStrictEqual as equal } from "node:util";
import { memory } from "./history.mjs";
import { checksum, connect, validate } from "./adapter.mjs";
import { EXPERIENCE_DIR, ensureDir, writeJson } from "./util.mjs";

export const PAIR_DEFAULTS = Object.freeze({
  tenant: "DEMO",
  domain: "general",
  environment: "synthetic",
  context: "po-demo-direct",
  task: "other",
  issue: "INPUT_BINDING",
  method: "bind_original",
  version: "4.2-fix",
  at: "2026-12-28T00:00:00Z",
  batch: "direct-audit-01",
  split: "regression",
  familyPrefix: "direct",
  casePrefix: "sample",
});

export function gradeRow(row) {
  if (!row || typeof row !== "object" || !row.want || !row.got) return false;
  return Object.keys(row.want).every((key) =>
    equal(row.want[key], row.got[key]),
  );
}

function resultOf(row, index) {
  const pass = gradeRow(row);
  return {
    pass,
    critical: !pass && row.got && row.got.status === "COMPLETE",
  };
}

export function joinPairs(before, after) {
  if (!Array.isArray(before) || !Array.isArray(after))
    throw Error("before 与 after 必须是 JSON 数组");
  if (!before.length || before.length !== after.length)
    throw Error("before 与 after 条数必须一致且非零");
  const byQuery = new Map();
  for (const row of before) {
    if (!row || typeof row.query !== "string" || !row.query.trim())
      throw Error("before 记录缺少 query");
    if (byQuery.has(row.query)) throw Error("before 存在重复问题 " + row.query);
    byQuery.set(row.query, row);
  }
  const seenAfter = new Set();
  const pairs = [];
  for (const row of after) {
    if (!row || typeof row.query !== "string" || !row.query.trim())
      throw Error("after 记录缺少 query");
    if (seenAfter.has(row.query))
      throw Error("after 存在重复问题 " + row.query);
    seenAfter.add(row.query);
    const beforeRow = byQuery.get(row.query);
    if (!beforeRow)
      throw Error("after 存在 before 中没有的问题 " + row.query);
    if (!equal(beforeRow.want, row.want))
      throw Error("同一问题的 want 金标不一致 " + row.query);
    pairs.push({ index: pairs.length, query: row.query, beforeRow, afterRow: row });
  }
  if (pairs.length !== before.length)
    throw Error("after 未覆盖全部 before 问题");
  return pairs;
}

export function supportGroups(rows) {
  const groups = new Map();
  for (const row of rows) {
    const key = [row.task, row.issue, row.method].join("/");
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  const isNegative = (row) =>
    row.result === "regressed" ||
    row.result === "critical" ||
    (row.before && row.after && row.before.pass && !row.after.pass) ||
    (row.after && row.after.critical === true);
  const isFix = (row) =>
    row.result === "fixed" ||
    (row.before && row.after && !row.before.pass && row.after.pass);
  return [...groups.entries()].map(([key, items]) => {
    const [task, issue, method] = key.split("/");
    const spans = items.length;
    const traces = new Set(items.map((row) => row.caseId ?? row.caseRef)).size;
    const families = new Set(items.map((row) => row.family)).size;
    const batches = new Set(items.map((row) => row.batch)).size;
    const negatives = items.filter(isNegative).length;
    const fixes = items.filter(isFix).length;
    return {
      task,
      issue,
      method,
      spans,
      traces,
      families,
      batches,
      negatives,
      fixes,
      propose:
        families >= 3 &&
        traces >= 3 &&
        batches >= 2 &&
        negatives === 0 &&
        fixes >= 3,
    };
  });
}

export function runPairedReplay({
  before,
  after,
  options = {},
  root = EXPERIENCE_DIR,
  packPath = null,
  created = null,
} = {}) {
  const cfg = { ...PAIR_DEFAULTS, ...options };
  const pairs = joinPairs(before, after);
  const events = pairs.map((pair) => ({
    tenant: cfg.tenant,
    domain: cfg.domain,
    environment: cfg.environment,
    context: cfg.context,
    version: cfg.version,
    at: cfg.at,
    batch: cfg.batch,
    caseId: cfg.casePrefix + pair.index,
    family: cfg.familyPrefix + pair.index,
    split: cfg.split,
    task: cfg.task,
    issue: cfg.issue,
    method: cfg.method,
    before: resultOf(pair.beforeRow),
    after: resultOf(pair.afterRow),
  }));

  ensureDir(root);
  const db = memory(root, cfg.tenant);
  try {
    const insert = db.append(events);
    const duplicate = db.append(events);
    const stats = db.summary(cfg.domain, cfg.context, cfg.environment);
    const card =
      stats.find(
        (s) =>
          s.task === cfg.task &&
          s.issue === cfg.issue &&
          s.method === cfg.method,
      ) || stats[0];
    const data = {
      schema: "atlas.experience.v1",
      domain: cfg.domain,
      environment: cfg.environment,
      created: created || new Date().toISOString(),
      cards: stats,
    };
    const pack = { ...data, checksum: checksum(data) };
    validate(pack);
    if (packPath) writeJson(packPath, pack);
    const advice = connect(pack)({
      id: "try01",
      domain: cfg.domain,
      environment: cfg.environment,
      task: cfg.task,
      issue: cfg.issue,
    });
    const timeline = db.timeline(cfg.domain, cfg.context, cfg.environment);
    return {
      evidence: "synthetic",
      deploy: false,
      config: cfg,
      before: pairs.filter((pair) => gradeRow(pair.beforeRow)).length,
      after: pairs.filter((pair) => gradeRow(pair.afterRow)).length,
      total: pairs.length,
      pairs: pairs.map((pair) => ({
        index: pair.index,
        query: pair.query,
        beforePass: gradeRow(pair.beforeRow),
        afterPass: gradeRow(pair.afterRow),
      })),
      insert,
      duplicate,
      stats,
      card: card || null,
      pack: {
        file: packPath,
        schema: pack.schema,
        checksum: pack.checksum,
        cards: stats.length,
      },
      advice,
      support: supportGroups(timeline),
      timeline,
    };
  } finally {
    db.close();
  }
}

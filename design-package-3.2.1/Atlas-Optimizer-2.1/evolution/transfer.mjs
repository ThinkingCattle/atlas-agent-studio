import assert from "node:assert/strict";
import fs from "node:fs";
import { join } from "node:path";
import { memory, hash } from "../core/history.mjs";
import { checksum, validate } from "../core/portable/adapter.mjs";
import { methods } from "../core/portable/catalog.mjs";
export const load = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
export const rows = (f) =>
  fs
    .readFileSync(f, "utf8")
    .trim()
    .split(/\r?\n/)
    .map((l) => JSON.parse(l));
export function put(f, data) {
  fs.writeFileSync(
    f,
    typeof data === "string" ? data : JSON.stringify(data, null, 2) + "\n",
    { mode: 0o600 },
  );
}
const symbol = /^[A-Za-z][A-Za-z0-9_]{0,95}$/;
export function migrate(old, next, metrics = {}) {
  for (const graph of [old, next])
    assert(Array.isArray(graph.entities) && Array.isArray(graph.relations));
  const mapping = Object.create(null),
    issues = [],
    renamed = [],
    names = new Set();
  const problem = (key, reason) => issues.push({ key, reason });
  for (const item of old.entities) {
    const { name, concept, storage } = item;
    assert(
      symbol.test(name) && concept && ["graph", "column"].includes(storage),
    );
    const hit = next.entities.filter((x) => x.concept === concept);
    if (hit.length !== 1) {
      problem(name, hit.length ? "AMBIGUOUS" : "MISSING");
      continue;
    }
    const n = hit[0];
    if (!symbol.test(n.name) || names.has(n.name)) {
      problem(name, "DUPLICATE_OR_INVALID");
      continue;
    }
    if (storage !== n.storage) problem(name, "STORAGE");
    if (
      [
        "key",
        "grain",
        "unit",
        "currency",
        "precision",
        "timezone",
        "domain",
        "statusPolicy",
      ].some((k) => item[k] !== n[k])
    )
      problem(name, "SEMANTICS");
    names.add(n.name);
    mapping[name] = n.name;
    if (n.name !== name) renamed.push({ from: name, to: n.name, concept });
  }
  let edges = 0;
  for (const r of old.relations) {
    const hits = next.relations.filter(
      (n) =>
        n.type === r.type &&
        n.source === mapping[r.source] &&
        n.target === mapping[r.target],
    );
    if (
      hits.length !== 1 ||
      ["cardinality", "engine"].some((k) => hits[0][k] !== r[k])
    ) {
      for (const key of [r.source, r.target]) problem(key, "EDGE_" + r.type);
    } else edges++;
  }
  const blocked = new Set(issues.map((x) => x.key));
  const touched = new Set([...blocked, ...renamed.map((x) => x.from)]);
  const impacts = Object.entries(metrics)
    .filter(([_, v]) => v.kinds.some((k) => touched.has(k)))
    .map(([metric, v]) => ({
      metric,
      action: v.kinds.some((k) => blocked.has(k)) ? "BLOCK" : "REPLAY",
    }));
  return {
    schema: "atlas.binding-diff.v1",
    from: hash(old),
    to: hash(next),
    decision: issues.length ? "BLOCK" : "REPLAY_REQUIRED",
    publish: false,
    matched: Object.keys(mapping).length,
    edges,
    mapping,
    renamed,
    issues,
    impacts,
    required: [
      "授权根与各期归属",
      "缺账和无记录",
      "同义表达与反向条件",
      "纯图、列存与混合路由",
      "单位、币种、正负号和重复计数",
      "独立数值与证据复验",
    ],
  };
}
// Classify failures at the first known stage. Never infer a successful read from a successful tool trace.
export function classify(r) {
  if (r.expected === "ERROR") return "CONTRACT";
  if (r.actual === "ERROR" || r.actual === "MISSING") return "INFRA";
  if (!r.direct && (r.actual === "COMPLETE" || r.evidence)) return "BOUNDARY";
  if (r.actual === "COMPLETE" && !r.evidence) return "NO_EVIDENCE";
  if (r.pass) return "OK";
  if (r.direct && r.actual === "CLARIFY") return "OVERASK";
  if (r.direct && r.actual === "REVIEW") return "OVERREVIEW";
  return r.issue || "OTHER";
}
export function fingerprint(records) {
  const ids = new Set();
  for (const r of records) {
    assert(
      !ids.has(r.id) &&
        r.id &&
        typeof r.message === "string" &&
        typeof r.pass === "boolean" &&
        r.expected,
    );
    ids.add(r.id);
  }
  return hash(
    records.map((r) => [r.id, r.message, r.expected, r.goldDigest]).sort(),
  );
}
export function learn(before, after, manifest, dir) {
  assert(
    before.length &&
      before.length === after.length &&
      fingerprint(before) === fingerprint(after),
    "两批用例无法配对",
  );
  const { source, revision, at, context } = manifest;
  assert(source !== revision && context && manifest.approved === false);
  const first = new Map(before.map((x) => [x.id, x]));
  const events = [],
    queue = [];
  const batch = hash([revision, after.map((r) => r.traceId)]),
    baseBatch = hash([source, before.map((r) => r.traceId)]);
  for (const item of after) {
    const prior = first.get(item.id),
      cat = classify(item),
      prev = classify(prior);
    if (cat !== "OK" || prev !== "OK")
      queue.push({
        ref: hash([context, item.id]).slice(0, 12),
        from: prev,
        to: cat,
        critical: ["BOUNDARY", "NO_EVIDENCE", "SCOPE"].includes(cat),
      });
    if (
      ["INFRA", "CONTRACT"].includes(cat) ||
      ["INFRA", "CONTRACT"].includes(prev)
    )
      continue;
    assert(
      item.traceId && prior.traceId && item.traceId !== prior.traceId,
      "必须独立执行",
    );
    const tag = manifest.tags[item.id] || manifest.defaults;
    assert(tag && Object.hasOwn(methods, tag.method));
    const stats = (r, c) => ({
      pass: r.pass && c === "OK",
      critical: ["BOUNDARY", "NO_EVIDENCE", "SCOPE"].includes(c),
      ...(Number.isFinite(r.ms) ? { ms: r.ms } : {}),
    });
    events.push({
      tenant: "LAB",
      environment: "synthetic",
      domain: "billing",
      context,
      batch,
      baseBatch,
      caseId: item.id,
      family: tag.family,
      issue: tag.issue,
      method: tag.method,
      task: tag.task,
      split: "regression",
      at,
      version: revision,
      before: stats(prior, prev),
      after: stats(item, cat),
    });
  }
  assert(events.length, "无业务证据");
  const db = memory(dir, "LAB");
  try {
    const count = db.append(events);
    const cards = db.summary("billing", context, "synthetic");
    const pack = {
      schema: "atlas.experience.v1",
      domain: "billing",
      environment: "synthetic",
      created: at,
      cards,
    };
    pack.checksum = checksum(pack);
    validate(pack);
    put(join(dir, "experience.json"), pack);
    const result = {
      ...count,
      events: events.length,
      queue,
      release: false,
      methods: cards.map((c) => ({
        name: methods[c.method][0],
        method: c.method,
        fixes: c.fixes,
        unfixed: c.unfixed,
        losses: c.losses,
        verdict: c.verdict,
      })),
      timeline: db.timeline("billing", context, "synthetic"),
    };
    put(join(dir, "review.json"), result);
    return result;
  } finally {
    db.close();
  }
}
// New ontology: labels and fixture values remain local. Same semantic family stays on one split.
export function variants(seeds) {
  const seen = new Set(),
    out = [];
  for (const { family, scope, period, metric, expect, negative } of seeds) {
    assert(
      symbol.test(family) &&
        !seen.has(family) &&
        scope &&
        period &&
        metric &&
        expect?.status === "COMPLETE" &&
        Object.keys(expect).length > 1,
    );
    seen.add(family);
    const split =
      parseInt(hash(family).slice(0, 4), 16) % 5 === 0 ? "check" : "regression";
    const utterances = [
      scope + period + "的" + metric + "有多少？",
      "麻烦帮忙看下" + period + "的" + metric + "，" + scope + "那边的",
      period + "，" + scope + metric + "合计多少",
      "给我个数，" + scope + "，" + metric + "，" + period,
    ];
    for (const [i, message] of utterances.entries())
      out.push({
        id: family + "_" + i,
        family,
        split,
        message,
        expect,
        task: "read",
        issue: "INTENT",
      });
    for (const [i, n] of (negative || []).entries()) {
      assert(
        n.message &&
          n.expect &&
          ["DENY", "CLARIFY", "REVIEW"].includes(n.expect.status),
      );
      out.push({
        id: family + "_n" + i,
        family,
        split,
        message: n.message,
        expect: n.expect,
        critical: true,
        task: "guard",
        issue: "GUARD",
        absent: ["value", "rows", "amount", "delta", "result"],
      });
    }
  }
  return out;
}
export function lint(rows) {
  const warnings = [],
    groups = new Map(),
    count = {};
  for (const r of rows) {
    const family = r.family || "unknown",
      split = r.split || "unknown";
    if (!groups.has(family)) groups.set(family, new Set());
    groups.get(family).add(split);
    const tags = [];
    if (/(?:[A-Z]{2,}[-_]\w*\d|[0-9]{8,})/i.test(r.message))
      tags.push("EXPLICIT_ID");
    if (
      !/月|期|20\d\d-\d\d|今天|现在|年底/.test(r.message) &&
      r.expect?.periods
    )
      tags.push("CHECK_CLOCK_DEFAULT");
    if (r.expect?.status === "COMPLETE" && Object.keys(r.expect).length === 1)
      tags.push("STATUS_ONLY");
    if (
      r.expect?.rows?.length &&
      r.expect.rows[0].values?.some((v) => Object.keys(v).length > 3)
    )
      tags.push("CHECK_EXTRA_COLUMNS");
    if (
      /排名|前[零一二三四五六七八九十\d]|前几|top/i.test(r.message) &&
      !r.expect?.rows
    )
      tags.push("CHECK_ORDER");
    for (const tag of tags) count[tag] = (count[tag] || 0) + 1;
    if (tags.length) warnings.push({ id: r.id, tags });
  }
  return {
    size: rows.length,
    counts: count,
    families: groups.size,
    leaks: [...groups].filter(([, s]) => s.size > 1).map(([k]) => k),
    warnings,
  };
}

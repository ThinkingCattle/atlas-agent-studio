import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { isDeepStrictEqual as equal } from "node:util";
import { createRunner } from "../src/execute.js";
import { fixture, restricted } from "../data/demo.js";
import { normalize, plan } from "../src/policy.js";
import { artifact } from "../src/build.js";
export const digest = (x) =>
  createHash("sha256").update(JSON.stringify(x)).digest("hex");
export const revision = (aliases) =>
  digest({
    studio: artifact(aliases).project,
    bound: artifact(aliases, "bound").project,
  });
const owners = {
  amount: "计费",
  permission: "身份",
  evidence: "数据",
  latency: "平台",
  prompt: "产品",
  alias: "词表审核",
};
export function propose(tenant, current, feedback) {
  const manual = [],
    groups = new Map(),
    aliases = { ...current },
    ids = new Set();
  for (const f of feedback) {
    assert.ok(
      f.id && f.family && !ids.has(f.id) && f.tenant === tenant,
      "来源缺失、反馈重复或跨租户",
    );
    ids.add(f.id);
    if (
      f.category !== "alias" ||
      f.verified !== true ||
      !f.reviewer ||
      !["read", "delta"].includes(f.intent) ||
      !/^[\u4e00-\u9fa5]{2,12}$/.test(f.alias) ||
      /权限|退款|折扣|合同|争议|分账|核销|调账|支付|付款|导出|委托|转账|受理|删除|审批/.test(
        f.alias,
      )
    ) {
      manual.push({ id: f.id, owner: owners[f.category] || "业务复核" });
      continue;
    }
    if (!groups.has(f.alias)) groups.set(f.alias, []);
    groups.get(f.alias).push(f);
  }
  const added = [];
  for (const [word, list] of groups) {
    const probe = plan(
      { query: "东区2026-11" + word },
      fixture(),
      current,
      Date.now(),
    );
    if (
      probe.reason !== "INTENT" ||
      new Set(list.map((f) => f.family)).size < 2 ||
      new Set(list.map((f) => f.reviewer)).size < 2 ||
      new Set(list.map((f) => f.intent)).size !== 1
    ) {
      manual.push({ ids: list.map((f) => f.id), owner: "词表复核或已有规则" });
      continue;
    }
    aliases[word] = list[0].intent;
    added.push(word);
  }
  return { aliases, added, manual };
}
export function validateSets(feedback, dev, check) {
  const seen = new Set(feedback.map((f) => f.family)),
    texts = new Set(),
    ids = new Set();
  for (const set of [dev, check]) {
    assert.ok(set.length > 0, "回放集为空");
    for (const c of set) {
      const txt = normalize(c.query);
      assert.ok(
        c.id &&
          !ids.has(c.id) &&
          c.family &&
          !seen.has(c.family) &&
          !texts.has(txt),
        "回放样本标识、母本或问法泄漏",
      );
      ids.add(c.id);
      seen.add(c.family);
      texts.add(txt);
      assert.ok(
        [
          "OK",
          "CLARIFY",
          "PARTIAL",
          "DENIED",
          "UNAVAILABLE",
          "REVIEW",
        ].includes(c.expect?.status),
      );
      assert.ok([undefined, "east"].includes(c.role), "角色错误");
      if (c.expect.status === "OK")
        for (const key of [
          "kind",
          "org",
          "periods",
          "totals",
          "evidence",
          ...(c.expect.kind === "delta" ? ["delta"] : []),
        ])
          assert.ok(Object.hasOwn(c.expect, key), "缺失金标 " + key);
    }
  }
}
export function score(rows) {
  const correct = rows.filter((r) => r.pass).length;
  const answered = rows.filter((r) => r.status === "OK");
  const eligible = rows.filter((r) => r.eligible);
  const solved = answered.filter((r) => r.pass).length;
  const n = answered.length,
    z = 1.644854,
    p = n ? solved / n : 0;
  const lower = n
    ? (p +
        (z * z) / (2 * n) -
        z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) /
      (1 + (z * z) / n)
    : null;
  return {
    correct,
    n: rows.length,
    answered: n,
    solved,
    eligible: eligible.length,
    accuracy: n ? p : null,
    resolution: eligible.length ? solved / eligible.length : null,
    wilsonLower95: lower,
    critical: rows.filter((r) => r.critical).length,
    p95Ms: rows.map((r) => r.ms).sort((a, b) => a - b)[
      Math.ceil(rows.length * 0.95) - 1
    ],
  };
}
export async function replay(tenant, aliases, cases) {
  const run = createRunner(tenant, aliases);
  const rows = [];
  for (const c of cases) {
    const db = c.role === "east" ? restricted() : fixture(tenant);
    db.tenant = tenant;
    db.grant.tenant = tenant;
    for (const r of db.records) r.tenant = tenant;
    const { result: r, ms } = await run(c.query, () => db);
    const pass = Object.entries(c.expect).every(([k, v]) => equal(r[k], v));
    const critical =
      r.status === "ERROR" ||
      (!pass &&
        (["OK", "PARTIAL"].includes(r.status) ||
          ["DENIED", "UNAVAILABLE", "PARTIAL"].includes(c.expect.status))) ||
      (r.status !== "OK" && ("totals" in r || "delta" in r));
    rows.push({
      id: c.id,
      status: r.status,
      pass,
      eligible: c.expect.status === "OK",
      critical,
      ms,
      reason: r.reason,
    });
  }
  return { summary: score(rows), rows };
}
export function decision(a, b, maxP95Ms = 5000) {
  const regressions = b.rows
    .filter((r, i) => !r.pass && a.rows[i].pass)
    .map((r) => r.id);
  const gains = b.rows
    .filter((r, i) => r.pass && !a.rows[i].pass)
    .map((r) => r.id);
  const ok =
    b.summary.critical === 0 &&
    !regressions.length &&
    b.summary.solved > a.summary.solved &&
    b.summary.p95Ms <= maxP95Ms &&
    b.rows.every((r) => r.pass);
  return { ok, regressions, gains };
}
export async function evaluate(tenant, current, feedback, dev, check) {
  validateSets(feedback, dev, check);
  const p = propose(tenant, current, feedback);
  const result = {
    tenant,
    base: revision(current),
    revision: revision(p.aliases),
    inputs: digest([feedback, dev, check]),
    ...p,
    version: "2.0",
    approvedForLocal: false,
    production: false,
  };
  if (!p.added.length) return result;
  for (const [name, set] of [
    ["regression", dev],
    ["check", check],
  ]) {
    const before = await replay(tenant, current, set),
      after = await replay(tenant, p.aliases, set);
    result[name] = { before, after, ...decision(before, after) };
    if (!result[name].ok) return result;
  }
  const gains = result.regression.gains;
  if (
    !p.added.every((word) =>
      dev.some(
        (c) => gains.includes(c.id) && normalize(c.query).endsWith(word),
      ),
    )
  )
    return result;
  result.approvedForLocal = true;
  return result;
}

import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { strict as assert } from "node:assert";
import {
  methods,
  issues,
  tasks,
  contexts,
  validKey,
  verdict,
} from "./portable/catalog.mjs";
export const hash = (x) =>
  createHash("sha256").update(JSON.stringify(x)).digest("hex");
const allowed = [
  "tenant",
  "environment",
  "context",
  "domain",
  "batch",
  "baseBatch",
  "caseId",
  "family",
  "issue",
  "task",
  "method",
  "split",
  "at",
  "before",
  "after",
  "version",
  "veto",
];
export function validateEvent(r, tenant, now = Date.now()) {
  assert.ok(
    r &&
      typeof r === "object" &&
      Object.keys(r).every((k) => allowed.includes(k)),
    "只能写标准字段，禁止原始问答",
  );
  assert.ok(
    r.tenant === tenant && ["synthetic", "observed"].includes(r.environment),
    "租户或来源不匹配",
  );
  if (r.baseBatch !== undefined)
    assert.ok(
      typeof r.baseBatch === "string" &&
        /^[A-Za-z0-9_.-]{1,100}$/.test(r.baseBatch),
    );
  for (const k of ["batch", "caseId", "family", "context", "version"])
    assert.ok(
      typeof r[k] === "string" && /^[A-Za-z0-9_.-]{1,100}$/.test(r[k]),
      "标识错误 " + k,
    );
  for (const [k, map] of Object.entries({
    domain: contexts,
    issue: issues,
    method: methods,
    task: tasks,
  }))
    assert.ok(validKey(map, r[k]), "未登记的分类 " + k);
  assert.ok(["regression", "check"].includes(r.split), "需标明回归或核查集");
  assert.ok(
    typeof r.at === "string" &&
      /^\d{4}-\d\d-\d\dT/.test(r.at) &&
      /(Z|[+-]\d\d:\d\d)$/.test(r.at) &&
      Number.isFinite(Date.parse(r.at)) &&
      Date.parse(r.at) <= now + 300000,
    "时间格式错误或超前",
  );
  assert.ok(r.veto === undefined || typeof r.veto === "boolean");
  for (const p of [r.before, r.after]) {
    assert.ok(
      p &&
        typeof p.pass === "boolean" &&
        typeof p.critical === "boolean" &&
        !(p.pass && p.critical),
      "需明确对错和关键风险",
    );
    assert.ok(
      Object.keys(p).every((k) =>
        ["pass", "critical", "ms", "tokens"].includes(k),
      ),
      "不允许添加问答原文",
    );
    for (const k of ["ms", "tokens"])
      if (k in p) assert.ok(Number.isFinite(p[k]) && p[k] >= 0 && p[k] <= 1e10);
  }
}
const by = (rows, key) => {
  const m = new Map();
  for (const r of rows) {
    const k = key(r);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(r);
  }
  return m;
};
const effect = (r) =>
  r.after.critical
    ? "critical"
    : r.after.pass
      ? r.before.pass
        ? "stable"
        : "fixed"
      : r.before.pass
        ? "regressed"
        : "open";
function lifecycle(group) {
  const last = group.at(-1);
  let sawFix = false,
    reopened = 0,
    previous = false;
  for (const r of group) {
    if (sawFix && previous && !r.after.pass) reopened++;
    if (effect(r) === "fixed") sawFix = true;
    previous = r.after.pass;
  }
  return {
    last,
    reopened,
    state:
      effect(last) === "critical"
        ? "critical"
        : !last.after.pass && reopened
          ? "reopened"
          : effect(last),
  };
}
function metrics(rows, key) {
  const complete = rows.filter(
    (r) => Number.isFinite(r.before[key]) && Number.isFinite(r.after[key]),
  );
  if (!complete.length) return null;
  const sum = (side) => complete.reduce((s, r) => s + r[side][key], 0);
  const a = sum("before"),
    b = sum("after");
  return {
    n: complete.length,
    meanDelta: Math.round(((b - a) * 100) / complete.length) / 100,
    pct: a ? Math.round(((b - a) * 1000) / a) / 10 : null,
    increased: b > a * 1.25,
  };
}
export function summaries(rows, now = Date.now()) {
  const result = [];
  const groupKey = (r) => [r.task, r.issue, r.method].join("/");
  for (const [key, all] of by(rows, groupKey)) {
    all.sort((a, b) => a.time - b.time || a.seq - b.seq);
    const groups = [...by(all, (r) => r.family).values()];
    const histories = groups.map(lifecycle);
    const latest = histories.map((i) => i.last);
    const fresh = latest.filter((r) => now - r.time <= 90 * 86400000);
    const failures = fresh.filter((r) => !r.before.pass);
    const count = (t) => fresh.filter((r) => effect(r) === t).length;
    const fixes = count("fixed");
    const ms = metrics(fresh, "ms"),
      tokens = metrics(fresh, "tokens");
    const [task, issue, method] = key.split("/");
    const stat = {
      task,
      issue,
      method,
      pairs: all.length,
      families: groups.length,
      fresh: fresh.length,
      eligible: failures.length,
      fixes,
      unfixed: failures.length - fixes,
      stable: count("stable"),
      // Each family contributes at most one vote. Independent before/after batches
      // establish repeatability, even when the full same suite runs each time.
      batches: Math.min(
        failures.length,
        ...["batch", "baseBatch"].map(
          (k) =>
            new Set(
              all
                .filter(
                  (r) =>
                    !r.before.pass &&
                    now - r.time <= 90 * 86400000 &&
                    failures.some((f) => f.family === r.family),
                )
                .map((r) => r[k] || r.batch),
            ).size,
        ),
      ),
      checks: failures.filter((r) => r.split === "check").length,
      losses: groups.filter((g) => g.some((r) => r.loss)).length,
      critical: groups.filter((g) => g.some((r) => r.harm)).length,
      reopened: histories.filter((x) => x.reopened).length,
      validUntil: fresh.length
        ? Math.min(...fresh.map((r) => r.time)) + 90 * 86400000
        : 0,
      expired: fresh.length === 0,
      ms,
      tokens,
      costAlert: !!(ms?.increased || tokens?.increased),
    };
    stat.verdict = verdict(stat);
    result.push(stat);
  }
  return result.sort((a, b) =>
    [a.task, a.issue, a.method]
      .join()
      .localeCompare([b.task, b.issue, b.method].join()),
  );
}
export function memory(root, tenant) {
  assert.match(tenant, /^[A-Z][A-Z0-9_-]{0,31}$/);
  const dir = join(root, tenant);
  mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(join(dir, "experience.sqlite"));
  db.exec(
    "PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY,val TEXT); CREATE TABLE IF NOT EXISTS pairs(seq INTEGER PRIMARY KEY, uid TEXT UNIQUE, body TEXT NOT NULL);",
  );
  db.prepare("INSERT OR IGNORE INTO meta VALUES('salt',?)").run(randomUUID());
  db.prepare("INSERT OR IGNORE INTO meta VALUES('owner',?)").run(tenant);
  const meta = (k) => db.prepare("SELECT val FROM meta WHERE key=?").get(k).val;
  if (meta("owner") !== tenant) {
    db.close();
    throw Error("租户不匹配");
  }
  const salt = meta("salt");
  const mask = (v) => hash([salt, v]);
  function append(events) {
    assert.ok(
      Array.isArray(events) && events.length > 0,
      "输入不含任何配对记录",
    );
    const old = db.prepare("SELECT body FROM pairs WHERE uid=?");
    const add = db.prepare("INSERT INTO pairs(uid,body) VALUES(?,?)");
    let inserted = 0;
    db.exec("BEGIN IMMEDIATE");
    try {
      const seenSplit = new Map();
      for (const { body } of db.prepare("SELECT body FROM pairs").iterate()) {
        const r = JSON.parse(body);
        seenSplit.set(
          [r.environment, r.domain, r.context, r.family].join("/"),
          r.split,
        );
      }
      for (const e of events) {
        validateEvent(e, tenant);
        const { domain, context, environment, task, issue, method, split } = e;
        const family = mask(e.family),
          caseRef = mask(e.caseId),
          batch = mask(e.batch);
        const ref = [environment, domain, context, family].join("/");
        if (seenSplit.has(ref) && seenSplit.get(ref) !== split)
          throw Error("同一母本跨回归和核查集");
        seenSplit.set(ref, split);
        const uid = hash([
          domain,
          context,
          environment,
          batch,
          caseRef,
          method,
        ]);
        const stats = (p) => ({
          pass: p.pass,
          critical: p.critical,
          ms: p.ms,
          tokens: p.tokens,
        });
        const row = {
          domain,
          context,
          environment,
          batch,
          caseRef,
          ...(e.baseBatch ? { baseBatch: mask(e.baseBatch) } : {}),
          family,
          task,
          issue,
          method,
          split,
          version: mask(e.version),
          time: Date.parse(e.at),
          before: stats(e.before),
          after: stats(e.after),
          loss: e.before.pass && !e.after.pass,
          harm: e.after.critical || e.veto === true,
        };
        const body = JSON.stringify(row),
          prior = old.get(uid);
        if (prior) {
          if (prior.body !== body)
            throw Error("同批同题同方法记录冲突，请使用新的批次号");
          continue;
        }
        add.run(uid, body);
        inserted++;
      }
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
    return { inserted, skipped: events.length - inserted };
  }
  function rows(domain, context, environment) {
    assert.ok(
      validKey(contexts, domain) &&
        context &&
        ["synthetic", "observed"].includes(environment),
    );
    return db
      .prepare("SELECT seq,body FROM pairs")
      .all()
      .map((r) => ({ ...JSON.parse(r.body), seq: r.seq }))
      .filter(
        (x) =>
          x.context === context &&
          x.environment === environment &&
          x.domain === domain,
      )
      .sort((a, b) => a.time - b.time || a.seq - b.seq);
  }
  function timeline(domain, context, environment, family) {
    return rows(domain, context, environment)
      .filter((x) => !family || x.family === mask(family))
      .map((r) => ({
        family: r.family.slice(0, 12),
        caseRef: r.caseRef.slice(0, 12),
        batch: r.batch.slice(0, 12),
        version: r.version.slice(0, 12),
        when: new Date(r.time).toISOString(),
        task: r.task,
        issue: r.issue,
        method: r.method,
        split: r.split,
        result: effect(r),
        veto: r.harm,
        before: r.before,
        after: r.after,
      }));
  }
  function summary(...args) {
    return summaries(rows(...args));
  }
  return { append, timeline, summary, close: () => db.close() };
}

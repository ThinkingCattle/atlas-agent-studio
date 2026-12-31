import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { isDeepStrictEqual as equal } from "node:util";
import { memory } from "./history.mjs";
import { checksum, connect } from "./portable/adapter.mjs";
import advisor from "./path-advisor.cjs";
const load = (f) =>
  JSON.parse(
    fs.readFileSync(new URL("./input/" + f + ".json", import.meta.url), "utf8"),
  );
const before = load("before"),
  after = load("after");
const byQuestion = new Map(before.map((x) => [x.query, x]));
assert(
  before.length === 5 &&
    after.length === 5 &&
    byQuestion.size === 5 &&
    new Set(after.map((x) => x.query)).size === 5,
);
// 金标只声明必验字段。按实际结果重算，不接受上游自报的 ok。
const grade = (row) =>
  Object.keys(row.want).every((k) => equal(row.want[k], row.got[k]));
const root = fs.mkdtempSync(path.join(os.tmpdir(), "atlas43-"));
const db = memory(root, "DEMO");
// 日期仅用于样例实验窗口。重复复跑不刷新证据日期。
const events = after.map((r, i) => {
  const b = byQuestion.get(r.query);
  assert(b && equal(b.want, r.want));
  const result = (x) => ({
    pass: grade(x),
    critical: !grade(x) && x.got.status === "COMPLETE",
  });
  return {
    tenant: "DEMO",
    domain: "general",
    environment: "synthetic",
    context: "po-demo-direct",
    version: "4.2-fix",
    at: "2026-12-28T00:00:00Z",
    batch: "direct-audit-01",
    caseId: "sample" + i,
    family: "direct" + i,
    split: "regression",
    task: "other",
    issue: "INPUT_BINDING",
    method: "bind_original",
    before: result(b),
    after: result(r),
  };
});
try {
  const insert = db.append(events),
    duplicate = db.append(events);
  assert.equal(insert.inserted, 5);
  assert.equal(duplicate.skipped, 5);
  const stats = db.summary("general", "po-demo-direct", "synthetic");
  const c = stats[0];
  assert(c.verdict === "WEAK" || c.verdict === "STALE");
  const data = {
    schema: "atlas.experience.v1",
    domain: "general",
    environment: "synthetic",
    created: new Date().toISOString(),
    cards: stats,
  };
  const pack = { ...data, checksum: checksum(data) };
  const advice = connect(pack)({
    id: "try01",
    domain: "general",
    environment: "synthetic",
    task: "other",
    issue: "INPUT_BINDING",
  });
  assert.equal(advice.action, "KEEP");
  assert.equal(advice.trial.length, 0);
  const input = load("paths");
  const family = advisor.discover(input.history)[0];
  const methods = advisor.evaluate(
    family,
    input.cases,
    input.minCases,
    input.tolerance,
  );
  assert.equal(methods.primary, "graph.v3");
  // 片段频次与问题支持度分开。此处只演示同一词、同一局部语境且均已确认的数据。
  function support(group) {
    const distinct = (k) => new Set(group.map((x) => x[k])).size;
    return {
      spans: group.length,
      traces: distinct("trace"),
      families: distinct("family"),
      propose:
        distinct("family") >= 3 &&
        distinct("trace") >= 3 &&
        !group.some((x) => x.negative),
    };
  }
  const repeated = support(
    [1, 2, 3].map((i) => ({ trace: "t1", family: "f1", span: i })),
  );
  assert(!repeated.propose);
  const result = {
    evidence: "synthetic",
    deploy: false,
    direct: {
      before: before.filter(grade).length,
      after: after.filter(grade).length,
      total: before.length,
      insert,
      duplicate,
      stats,
      advice,
    },
    repeated,
    path: methods,
  };
  fs.mkdirSync("checks", { recursive: true });
  fs.writeFileSync("checks/experience.json", JSON.stringify(pack, null, 2));
  fs.writeFileSync("checks/optimization.json", JSON.stringify(result, null, 2));
  console.log(
    JSON.stringify(
      {
        before: result.direct.before,
        after: result.direct.after,
        assessment: c.verdict,
        action: advice.action,
        repeated,
        path: methods.decision,
        primary: methods.primary,
        deploy: false,
      },
      null,
      2,
    ),
  );
} finally {
  db.close();
  fs.rmSync(root, { recursive: true, force: true });
}

// Smoke checks use the prior release's existing annotations, not the planned business suite.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openDB } from "./store.mjs";
import { read } from "./ontology.mjs";
import { unpack } from "./vendor/archive.js";
import { initialRows, optimize, prepareRows, approve } from "./optimizer.mjs";
const temp = mkdtempSync(join(tmpdir(), "atlas-opt-"));
let db = openDB(temp);
try {
  const before = db.state("practice"),
    work = db.state("work");
  assert.equal(before.rows.length, 15);
  assert.deepEqual(
    work.rules,
    JSON.parse(read("source/baseline.json")).aliases,
  );
  const v1 = db.download("practice", "active").bytes;
  const x = db.act("practice", before.revision, "evaluate");
  assert(x.pass);
  const candidate = db.download("practice", "candidate");
  const result = db.report("practice", x.ticket);
  assert.deepEqual(
    [
      result.training.before,
      result.training.after,
      result.holdout.before,
      result.holdout.after,
      result.fixed.passed,
    ],
    [0, 5, 5, 10, 331],
  );
  assert.deepEqual(
    unpack(candidate.bytes),
    unpack(db.download("work", "active").bytes),
  );
  for (const test of result.holdout.rows) {
    const pair = db.compare("practice", test.query);
    assert.equal(pair.next.status, "FOUND");
    assert(pair.next.text.includes(test.expected.split(" / ")[1]));
  }
  assert.throws(
    () => db.act("practice", before.revision, "promote", x),
    /版本/,
  );
  const rev = db.state("practice").revision;
  assert.throws(
    () => db.act("practice", rev, "promote", { ticket: "bad" }),
    /票号/,
  );
  db.act("practice", rev, "promote", x);
  db.close();
  db = openDB(temp);
  let current = db.state("practice");
  assert.equal(current.active, work.active);
  assert.equal(db.state("work").revision, work.revision);
  assert.throws(
    () => db.act("practice", current.revision, "promote", x),
    /票号/,
  );
  assert.equal(db.act("practice", current.revision, "evaluate").pass, false);
  assert.throws(() => db.download("practice", "candidate"));
  current = db.state("practice");
  db.act("practice", current.revision, "rollback", {
    current: current.active,
    previous: before.active,
  });
  assert.deepEqual(db.download("practice", "active").bytes, v1);
  console.log(
    "OK · 演练回放、资产往返、并发与旧票拦截、工作区隔离、重启恢复、原包回退",
  );
  const old = read("tests/feedback.jsonl");
  const clean = prepareRows(old, []);
  assert.equal(clean.rows.filter((x) => x.decision === "pending").length, 5);
  assert.equal(clean.counts.敏感或不合规, 1);
  assert.equal(prepareRows(old, clean.rows).rows.length, 0);
  const confirmed = clean.rows.map((r) =>
    approve(r, { ...r, decision: "approved" }),
  );
  const validation = initialRows().filter((r) => r.split === "holdout");
  assert(optimize({}, [...confirmed, ...validation]).pass);
  assert(!optimize({}, [...confirmed, ...validation.slice(1)]).pass);
  const ignored = db.act("work", work.revision, "import", { content: old });
  assert.equal(ignored.added, 0);
  console.log("OK · 反馈脱敏过滤、去重、重审、自动提词和独立主键门槛");
  console.log(
    "OK · 旧版固定检查 " +
      result.fixed.passed +
      "/" +
      result.fixed.total +
      "。未执行规划中的业务测试库。",
  );
} finally {
  db.close();
}

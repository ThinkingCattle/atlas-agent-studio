import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { memory } from "../memory/history.js";
import { migrate } from "../memory/link.js";
import { bundle } from "../memory/export.js";
import { connect } from "../memory/portable/adapter.mjs";
import { unzipSync, strFromU8 } from "fflate";
const folder = () => mkdtempSync(join(tmpdir(), "atlas-mem-test-"));
const ctx = ["billing", "local-001", "observed"];
const now = Date.now();
const trial = (i, x = {}) => ({
  domain: ctx[0],
  context: ctx[1],
  environment: ctx[2],
  tenant: "PRIVATEX",
  family: "fam" + i,
  caseId: "secretcase" + i,
  task: "read",
  issue: "INTENT",
  method: "exact_alias",
  batch: "batch" + i,
  version: "ver1",
  split: i === 1 ? "regression" : "check",
  at: new Date(now + i * 1000).toISOString(),
  before: { pass: false, critical: false, ms: 100 },
  after: { pass: true, critical: false, ms: 120 },
  ...x,
});
const setup = () => memory(folder(), "PRIVATEX");
const good = () => [1, 2, 3].map((i) => trial(i));
test("重启、重复、冲突、跨租户与隔离", () => {
  const root = folder(),
    a = memory(root, "PRIVATEX");
  a.append(good());
  a.close();
  const b = memory(root, "PRIVATEX");
  assert.equal(b.append(good()).skipped, 3);
  assert.throws(() => b.append([trial(5), trial(2, { task: "delta" })]));
  assert.throws(() => b.append([trial(6, { tenant: "OTHER" })]));
  assert.throws(() => b.append([trial(7, { query: "不能保存" })]));
  assert.throws(() => b.append([trial(1, { split: "check" })]));
  assert.equal(b.timeline(...ctx).length, 3);
  assert.equal(b.summary(...ctx)[0].verdict, "TRIAL");
  assert.equal(b.summary("billing", "local-001", "synthetic").length, 0);
  assert.equal(b.summary("billing", "other", "observed").length, 0);
  b.close();
});
test("复发后撤下，保留记录，同一母本不重复累计", () => {
  const d = setup();
  d.append(good());
  d.append([
    trial(5, { family: "fam2", after: { pass: false, critical: false } }),
  ]);
  const [s] = d.summary(...ctx);
  assert.equal(s.reopened, 1);
  assert.equal(s.families, 3);
  assert.equal(s.verdict, "REGRESSED");
  assert.equal(d.timeline(...ctx, "fam2").length, 2);
  d.close();
});
test("失败、不足两批、已过期和关键风险均不能推荐", () => {
  for (const [rows, expected] of [
    [good().map((x) => ({ ...x, batch: "same" })), "WEAK"],
    [
      good().map((x) => ({ ...x, after: { pass: false, critical: false } })),
      "NO_GAIN",
    ],
    [good().map((x) => ({ ...x, at: "2020-01-01T00:00:00Z" })), "STALE"],
    [
      good().concat(trial(6, { after: { pass: false, critical: true } })),
      "BLOCK",
    ],
    [
      good().concat(
        trial(7, {
          before: { pass: true, critical: false },
          after: { pass: false, critical: false },
        }),
      ),
      "REGRESSED",
    ],
  ]) {
    const d = setup();
    d.append(rows);
    assert.equal(d.summary(...ctx)[0].verdict, expected);
    d.close();
  }
});
test("旧报告核对摘要与原金标", () => {
  const root = folder();
  assert.equal(
    migrate(root, "DEMO", "output/optimization.json", "data").inserted,
    14,
  );
  assert.equal(
    migrate(root, "DEMO", "output/optimization.json", "data").skipped,
    14,
  );
  const v = JSON.parse(readFileSync("output/optimization.json"));
  v.report.aliases = {};
  const f = join(root, "wrong.json");
  writeFileSync(f, JSON.stringify(v));
  assert.throws(() => migrate(root, "DEMO", f, "data"));
});
test("导出脱敏、摘要、授权、环境、词表和成本", () => {
  const d = setup();
  d.append(good().map((r) => ({ ...r, after: { ...r.after, ms: 201 } })));
  const path = join(folder(), "experience");
  const pack = bundle(d.summary(...ctx), "billing", "observed", path);
  assert.equal(pack.cards[0].verdict, "COST");
  for (const file of Object.values(unzipSync(readFileSync(path + ".zip"))))
    assert.doesNotMatch(
      strFromU8(file),
      /secretcase|fam1|PRIVATEX|local-001|月结单|环比变动/,
    );
  const pol = {
    domain: "billing",
    approved: true,
    environment: "observed",
    packageId: pack.checksum,
    dictionary: { 核算清单: "read" },
  };
  const q = {
    domain: "billing",
    environment: "observed",
    task: "read",
    issue: "INTENT",
    authorized: true,
    unresolved: true,
    periods: ["2026-02"],
    term: "核算清单",
  };
  assert.equal(connect(pack, pol)(q).action, "KEEP");
  const fn = connect(pack, { ...pol, acceptCost: true });
  assert.equal(fn(q).intent, "read");
  for (const changed of [
    { issue: "SCOPE" },
    { environment: "synthetic" },
    { authorized: false },
    { term: "付款是否核销" },
    { periods: [] },
    { domain: "general" },
  ])
    assert.equal(fn({ ...q, ...changed }).action, "KEEP");
  assert.equal(connect(pack)(q).action, "KEEP");
  pack.cards[0].fixes = 99;
  assert.throws(() => connect(pack, pol));
  d.close();
});

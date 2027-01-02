import { test } from "node:test";
import assert from "node:assert/strict";
import {
  migrate,
  learn,
  load,
  variants,
  lint,
  classify,
} from "../evolution/transfer.mjs";
import { validate } from "../core/portable/adapter.mjs";
import os from "node:os";
import path from "node:path";
import fs from "node:fs";
const meta = {
  entities: [
    { name: "Account", concept: "Owner", storage: "graph", key: "accountKey" },
    { name: "Ledger", concept: "Bill", storage: "graph", unit: "cents" },
  ],
  relations: [
    {
      source: "Account",
      target: "Ledger",
      type: "OWNS",
      engine: "CYPHER",
      cardinality: "1:N",
    },
  ],
};
test("更换物理名称必须重放，单位、方向、重复映射和粒度冲突一律阻断", () => {
  const m = structuredClone(meta);
  m.entities[1].name = m.relations[0].target = "Invoice";
  assert.equal(migrate(meta, m).decision, "REPLAY_REQUIRED");
  for (const f of [
    (x) => (x.entities[1].unit = "yuan"),
    (x) => (x.relations[0].source = "Ledger"),
    (x) => x.entities.push(x.entities[0]),
    (x) => (x.relations[0].cardinality = "M:N"),
    (x) => (x.entities[1].storage = "column"),
  ]) {
    const n = structuredClone(m);
    f(n);
    assert.equal(migrate(meta, n).decision, "BLOCK");
  }
});
test("可迁移经验不带问题、身份和答案，重复对照不计票，不能用同一次执行冒充改善", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-test-"));
  try {
    const a = {
      id: "T1",
      traceId: "orig",
      expected: "COMPLETE",
      message: "不可导出张某某",
      actual: "CLARIFY",
      direct: true,
      pass: false,
      evidence: false,
    };
    const b = {
      ...a,
      traceId: "new",
      actual: "COMPLETE",
      pass: true,
      evidence: true,
    };
    const m = {
      source: "v1",
      revision: "v2",
      at: new Date().toISOString(),
      context: "test",
      approved: false,
      tags: {},
      defaults: {
        family: "f1",
        issue: "INTENT",
        task: "read",
        method: "semantic_slots",
      },
    };
    assert.equal(learn([a], [b], m, dir).inserted, 1);
    assert.equal(learn([a], [b], m, dir).skipped, 1);
    assert.throws(() => learn([a], [a], m, dir));
    assert.throws(() => learn([a], [{ ...b, message: "不同" }], m, dir));
    const pack = load(path.join(dir, "experience.json"));
    assert(!JSON.stringify(pack).includes("张某某"));
    validate(pack);
    assert.equal(pack.cards[0].verdict, "WEAK");
    pack.cards[0].fixes = 30;
    assert.throws(() => validate(pack));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
test("空 SUCCESS、越界返回、编号题和母本泄漏", () => {
  assert.equal(
    classify({ actual: "COMPLETE", direct: true, evidence: false, pass: true }),
    "NO_EVIDENCE",
  );
  assert.equal(
    classify({ actual: "COMPLETE", direct: false, evidence: true }),
    "BOUNDARY",
  );
  const report = lint([
    { family: "a", message: "查账户 CUS_002", split: "check" },
    { family: "a", message: "同一个账号费用", split: "regression" },
  ]);
  assert.equal(report.counts.EXPLICIT_ID, 1);
  assert.equal(report.leaks.length, 1);
  const group = variants([
    {
      family: "new",
      scope: "研发",
      period: "上月",
      metric: "费用",
      expect: { status: "COMPLETE", value: 25 },
    },
  ]);
  assert.equal(new Set(group.map((x) => x.split)).size, 1);
});
import { suggest, candidate } from "../evolution/terms.mjs";
test("学习只产候选，必须有独立家庭且无反例，审批只认摘要", () => {
  const base = {
    span: "套外费",
    key: "out",
    family: "a",
    positive: true,
    split: "regression",
  };
  const rows = [
    base,
    { ...base, family: "b" },
    { ...base, family: "c", split: "check" },
  ];
  const metrics = { out: {} };
  const p = suggest(rows, metrics).proposals[0];
  assert.equal(p.state, "REVIEW");
  assert.equal(candidate(rows, metrics, [p.id]).entries[0].key, "out");
  assert.equal(
    suggest([...rows, { ...base, positive: false }], metrics).proposals[0]
      .state,
    "CONFLICT",
  );
  assert.throws(() => candidate(rows.slice(1), metrics, [p.id]));
  assert.equal(
    suggest([...rows, { ...base, split: "check" }], metrics).proposals[0].state,
    "LEAK",
  );
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { propose, decision, score, validateSets } from "../optimizer/core.js";
import { read, store } from "../optimizer/store.js";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
const train = read("data/feedback.json"),
  dev = read("data/regression.json"),
  check = read("data/check.json");
test("缺确认、单一来源、危险词和冲突均不学习，跨企业输入拒绝", () => {
  const p = (f) => propose("DEMO", {}, f).added;
  assert.deepEqual(p(train), ["月结单", "环比变动"]);
  assert.deepEqual(p(train.slice(0, 1)), []);
  assert.deepEqual(p(train.map((f) => ({ ...f, alias: "自动退款" }))), []);
  assert.deepEqual(p([train[0], { ...train[1], intent: "delta" }]), []);
  assert.deepEqual(p(train.map((f) => ({ ...f, reviewer: "A" }))), []);
  assert.throws(() => p([{ ...train[0], tenant: "OTHER" }]));
});
test("问法规范化与母本隔离", () => {
  validateSets(train, dev, check);
  for (const changes of [
    { family: "train-1" },
    { query: "集团 2026-11 账单？" },
  ])
    assert.throws(() =>
      validateSets(train, dev, [{ ...check[0], ...changes }]),
    );
});
test("零回答无准确率，正确澄清不算业务解决，错误退化阻断", () => {
  const s = score([{ pass: true, status: "CLARIFY", ms: 12, eligible: false }]);
  assert.equal(s.accuracy, null);
  assert.equal(s.solved, 0);
  assert.equal(
    decision(
      { rows: [{ pass: true }], summary: { solved: 0 } },
      {
        rows: [{ id: "x", pass: false }],
        summary: { critical: 1, solved: 1, p95Ms: 100 },
      },
    ).ok,
    false,
  );
});
test("报告篡改不能激活、空历史不能回滚、不允许目录穿越", () => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-test-"));
  const s = store(dir, "DEMO");
  writeFileSync(join(dir, "DEMO", "0".repeat(64) + ".json"), "{}");
  assert.throws(() => s.promote("0".repeat(64), "ops"));
  assert.throws(() => s.rollback("ops"));
  assert.throws(() => store(dir, "../"));
});

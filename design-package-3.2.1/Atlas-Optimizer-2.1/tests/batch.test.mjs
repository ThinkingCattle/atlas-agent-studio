import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { join } from "node:path";
import { tmpdir } from "node:os";
import fs from "node:fs";
import { runBatch, readRows } from "../src/batch.mjs";
import { loadCases, grade } from "../src/cases.mjs";
import { compare } from "../src/compare.mjs";
import { connect, validate } from "../core/portable/adapter.mjs";
const cases = "cases/billing.jsonl";
const root = (t) => {
  const dir = fs.mkdtempSync(join(tmpdir(), "batchtest-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const read = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const entry = {
  id: "one",
  slice: "L1",
  message: "test-only",
  expect: { status: "COMPLETE", money: "12.34" },
  issue: "AMOUNT",
  family: "base1",
  task: "read",
};
function one(dir, c = [entry]) {
  const file = join(dir, "one.json");
  fs.writeFileSync(file, JSON.stringify(c));
  return file;
}
test("offline fixtures cover six routes, reports exclude questions and targets", async (t) => {
  const out = root(t);
  const { summary } = await runBatch({ cases, out, concurrency: 20 });
  assert.equal(summary.passed, 9);
  assert.equal(Object.keys(summary.bySlice).length, 6);
  assert.equal(summary.deploy, false);
  for (const n of [
    "report.html",
    "summary.json",
    "results.jsonl",
    "diagnosis.json",
  ])
    assert.doesNotMatch(
      fs.readFileSync(join(out, n), "utf8"),
      /集团2026|215\.77/,
    );
  await assert.rejects(runBatch({ cases, out, concurrency: 21 }), /超出/);
});
test("wrong completion, missing fields, forbidden facts and row order are scored", () => {
  const c = loadCases(cases)[1],
    output = structuredClone(c.expect);
  output.rows.reverse();
  const score = grade(c, { route: c.route, output });
  assert.ok(score.wrongComplete && score.critical);
  assert.ok(score.errors.includes("output.rows[0].amount"));
  assert.equal(
    grade(entry, { output: { status: "COMPLETE", money: 12.34 } }).pass,
    false,
  );
  assert.equal(
    grade(
      { ...entry, absent: ["extra"] },
      { output: { ...entry.expect, extra: null } },
    ).pass,
    false,
  );
  assert.equal(
    grade({ ...entry, tools: ["a"] }, { output: entry.expect, tools: [] }).pass,
    false,
  );
});
test("reject duplicate ids, bare success and incomplete check sets", (t) => {
  const d = root(t);
  for (const v of [
    [entry, entry],
    [{ ...entry, expect: { status: "COMPLETE" } }],
    [{ ...entry, split: "train" }],
  ])
    assert.throws(() => loadCases(one(d, v)));
});
test("stop, repair trailing partial record, resume exact batch, reject suite change", async (t) => {
  const out = root(t),
    signal = new AbortController();
  const options = { cases, out, concurrency: 1 };
  const first = await runBatch({
    ...options,
    signal: signal.signal,
    progress: () => signal.abort(),
  });
  assert.equal(first.summary.gate, "INCOMPLETE");
  fs.appendFileSync(join(out, "results.jsonl"), "{");
  const resumed = await runBatch({ ...options, resume: true });
  assert.equal(resumed.summary.batch, first.summary.batch);
  assert.equal(resumed.summary.passed, 9);
  assert.equal(readRows(join(out, "results.jsonl")).length, 9);
  await assert.rejects(
    runBatch({ ...options, resume: true, slice: "L1" }),
    /续跑/,
  );
});
test("remote only receives request, reuses idempotency key on 429, stops on revision mismatch", async (t) => {
  const dir = root(t),
    cases = one(dir);
  const seen = [];
  let drift = false;
  const target = {
    schema: "atlas.turn.v2",
    revision: "a".repeat(64),
    key: "Atlas43Lab/EnterpriseCare43",
    role: "finance",
    engine: "quickjs",
  };
  const srv = createServer(async (req, res) => {
    if (req.method === "GET") return res.end(JSON.stringify(target));
    let data = "";
    for await (const part of req) data += part;
    seen.push([JSON.parse(data), req.headers["idempotency-key"]]);
    if (seen.length === 1) {
      res.writeHead(429);
      return res.end();
    }
    res.end(
      JSON.stringify({
        ...target,
        revision: drift ? "b".repeat(64) : target.revision,
        id: "uuid",
        message: entry.message,
        status: "COMPLETE",
        output: entry.expect,
        trace: [],
      }),
    );
  });
  srv.listen(0, "127.0.0.1");
  await once(srv, "listening");
  t.after(() => srv.close());
  const url = "http://127.0.0.1:" + srv.address().port;
  const { summary } = await runBatch({ cases, out: join(dir, "ok"), url });
  assert.equal(summary.passed, 1);
  assert.equal(seen.length, 2);
  assert.deepEqual(seen[0], seen[1]);
  assert.deepEqual(seen[0][0], {
    message: entry.message,
    params: {},
    revision: target.revision,
  });
  drift = true;
  const broken = await runBatch({ cases, out: join(dir, "bad"), url });
  assert.equal(broken.summary.stopped, "RECEIPT_MISMATCH");
  assert.equal(broken.summary.gate, "INCOMPLETE");
});
test("paired memory preserves adverse results, does not double count, verifies digest and refuses mixed runs", async (t) => {
  const dir = root(t),
    cases = one(dir),
    before = join(dir, "A"),
    after = join(dir, "B"),
    out = join(dir, "mem");
  const run = (out, revision, money) =>
    runBatch({
      cases,
      out,
      adapter: {
        info: { revision, role: "finance", key: "lab", engine: "unit" },
        async run(x) {
          assert.equal(x.expect, undefined);
          return { output: { status: "COMPLETE", money } };
        },
      },
    });
  await run(before, "v1", "12.34");
  await run(after, "v2", "0");
  const opt = { cases, before, after, out, method: "route", context: "fixed" };
  const first = compare(opt);
  assert.equal(first.inserted.inserted, 1);
  assert.equal(compare(opt).inserted.skipped, 1);
  const pack = read(first.file);
  assert.equal(validate(pack).cards[0].verdict, "BLOCK");
  assert.equal(
    connect(pack)({
      domain: "general",
      environment: "synthetic",
      issue: "AMOUNT",
      task: "read",
    }).avoid[0],
    "route",
  );
  assert.doesNotMatch(JSON.stringify(pack), /test-only|12\.34|base1/);
  assert.throws(() => compare({ ...opt, after: before }), /不同版本/);
  const f = join(after, "results.jsonl");
  const rows = readRows(f);
  rows[0].pass = true;
  fs.writeFileSync(f, JSON.stringify(rows[0]) + "\n");
  assert.throws(() => compare(opt), /明细已变化/);
});
test("three failed families need a check split and a second independent paired batch", async (t) => {
  const d = root(t),
    cases = one(
      d,
      [1, 2, 3].map((i) => ({
        ...entry,
        id: "m" + i,
        family: "source" + i,
        split: i === 3 ? "check" : "regression",
      })),
    );
  const opt = {
    out: join(d, "state"),
    cases,
    method: "route",
    context: "demo",
  };
  for (const n of [1, 2]) {
    const before = join(d, "base" + n),
      after = join(d, "new" + n);
    const run = (out, revision, status) =>
      runBatch({
        out,
        cases,
        adapter: {
          info: { revision, key: "lab", engine: "unit", role: "finance" },
          async run() {
            return {
              output: status ? entry.expect : { status: "REVIEW" },
              tokens: 0,
            };
          },
        },
      });
    await run(before, "before", false);
    await run(after, "after", true);
    const result = compare({ ...opt, before, after });
    const card = validate(read(result.file)).cards[0];
    assert.equal(card.families, 3);
    assert.equal(card.batches, n);
    if (n === 1) assert.equal(card.verdict, "WEAK");
    else assert.ok(["TRIAL", "COST"].includes(card.verdict));
  }
});

const assert = require("node:assert/strict");
const engine = require("../example/engine.es5.js"),
  replay = require("../example/replay.es5.js");
const ledger = require("../example/ledger.json"),
  scenes = require("../example/scenarios.json");
const work = Object.fromEntries(scenes.map((s) => [s.id, s]));
const passed = [];
function check(name, test) {
  test();
  passed.push(name);
}
function run(id, f = "normal", db = ledger) {
  return replay(work[id], f, scenes, db, engine);
}
check("两期总额、分区与收费项分别核对", () => {
  const r = run("compare"),
    x = r.result;
  assert.deepEqual(
    [x.status, x.previous, x.total, x.delta, r.readCount],
    ["COMPLETE", "190.00", "215.77", "25.77", 2],
  );
  assert.deepEqual(x.groups, [
    { zone: "东区", amount: "135.77" },
    { zone: "西区", amount: "80.00" },
  ]);
  assert.deepEqual(
    x.components.map((c) => [c.kind, c.delta]),
    [
      ["月租", "20.00"],
      ["用量费", "5.00"],
      ["冲正", "-1.23"],
      ["待归类", "2.00"],
    ],
  );
  assert.equal(x.evidence.length, 4);
});
check("单期总额", () => assert.equal(run("direct").result.total, "215.77"));
check("明细排序与金额", () =>
  assert.deepEqual(run("rows").result.rows, [
    { account: "A", amount: "135.77" },
    { account: "B", amount: "80.00" },
  ]),
);
check("专业指标保留负号", () =>
  assert.equal(run("metric").result.reversal, "-1.23"),
);
check("两项目标复用同一次读取", () => {
  const x = run("plan");
  assert.equal(x.readCount, 1);
  assert.deepEqual(x.result.items, [
    { cap: "bill.total", amount: "215.77" },
    { cap: "bill.count", count: 2, unit: "张" },
  ]);
});
check("9 月缺账不交付部分金额", () =>
  assert.equal(run("missing").result.code, "COVERAGE"),
);
for (const [k, v] of Object.entries({
  explain: "EXPLAIN",
  clarify: "CLARIFY",
  unsupported: "REVIEW",
}))
  check(k + " 主 Agent 预录行动", () => {
    const x = run(k);
    assert.equal(x.readCount, 0);
    assert.equal(x.result.status, v);
  });
for (const [key, reason, reads] of [
  ["deny", "SCOPE", 0],
  ["rewrite", "ORIGINAL_MISMATCH", 0],
  ["timeout", "TIMEOUT", 1],
  ["missing", "COVERAGE", 2],
  ["snapshot", "SNAPSHOT", 2],
  ["money", "RECONCILE", 2],
])
  check(key + " 异常时停止", () => {
    const r = run("compare", key);
    assert.deepEqual([r.result.code, r.readCount], [reason, reads]);
    assert(!r.result.total && !r.result.evidence && !r.result.items);
  });
for (const [k, fn] of [
  ["账单重复", (d) => d.records.push(d.records.at(-1))],
  ["金额精度不符", (d) => (d.records.at(-1).total = "80.000")],
  ["行缺失", (d) => d.records.at(-1).lines.pop()],
  ["错误币种", (d) => (d.records.at(-1).currency = "USD")],
  ["分区迁移未提供规则", (d) => (d.history["2026-10"]["西区"] = ["A"])],
  ["第二期无权限", (d) => (d.grant.periods = ["2026-10"])],
  ["受信时间失效", (d) => (d.grant.expires = "2025-01-01T00:00:00Z")],
])
  check(k, () => {
    const db = structuredClone(ledger);
    fn(db);
    const x = run("compare", "normal", db);
    assert(["REVIEW", "DENY"].includes(x.result.status));
    assert(!x.result.total);
    if (x.result.status === "DENY") assert.equal(x.readCount, 0);
  });
check("并列请求不可丢失后一目标", () =>
  assert.equal(
    engine.start(
      { query: work.plan.query, mode: "separate", goals: [work.plan.goals[0]] },
      "atlas_plan",
      scenes,
    ).status,
    "REVIEW",
  ),
);
check("模型伪造额外作用域无效", () =>
  assert.equal(
    engine.start(
      { query: work.direct.query, scope: "其他集团" },
      "atlas_query",
      scenes,
    ).status,
    "REVIEW",
  ),
);
check("目录无账务事实", () => {
  const r = engine.start({ query: work.plan.query }, "atlas_catalog", scenes);
  assert.deepEqual(
    r.cards.map((c) => c.id),
    ["bill.total", "bill.count"],
  );
  assert(!r.evidence);
});
check("拒绝混用张数与金额", () =>
  assert.equal(
    engine.start(
      {
        query: work.plan.query,
        mode: "separate",
        goals: work.plan.goals.slice().reverse(),
      },
      "atlas_plan",
      scenes,
    ).code,
    "QUOTE",
  ),
);
console.log(
  JSON.stringify(
    {
      node: process.version,
      synthetic: true,
      tests: passed.length,
      passed,
      scenarios: scenes.map((s) => ({ id: s.id, ...run(s.id) })),
    },
    null,
    2,
  ),
);

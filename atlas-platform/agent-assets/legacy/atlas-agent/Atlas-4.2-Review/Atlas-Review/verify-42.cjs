// Node 24. 从命令行参数目录只读加载可信的 Atlas 4.2 本地演示工程和合成数据。
// 检查行为，记录观察结果，不启动模型、数据库或在线发布。
const fs = require("node:fs"),
  path = require("node:path"),
  { createRequire } = require("node:module");
if (!process.argv[2]) throw Error("node verify-42.cjs path/to/Atlas42");
const root = path.resolve(process.argv[2]),
  load = createRequire(path.join(root, "run.js"));
const { demo } = load("./tools/agent.js"),
  graph = load("./graph-demo.js"),
  sample = load("./fixtures/graph.json");
const first = "还有多少钱没付",
  second = "未结清结算单有几笔",
  query = first + "，同时" + second;
const plan = {
  query,
  mode: "separate",
  goals: [
    { quote: first, cap: "open.total" },
    { quote: second, cap: "open.count" },
  ],
};
function run(opt = {}, args = plan) {
  const t = demo(args.query, ["plan", "payables"], opt);
  const result = t.invoke("atlas_plan", args);
  return { result, reads: t.reads };
}
function direct(q) {
  return demo(q).invoke("atlas_query", { query: q });
}
const h = demo(query, [], { hidden: "open.total" });
const projection = {
  catalog: h.invoke("atlas_catalog", { query }).cards.map((x) => x.id),
  schema: h.assets.tools.find((x) => x.name === "atlas_plan").parameters
    .properties.goals.items.properties.cap.enum,
  mainMentionsHidden: h.assets.main.includes("open.total"),
  submission: h.invoke("atlas_plan", plan),
  reads: h.reads.length,
};
const phrase = "我们部门还欠供应商多少钱";
const qPool = structuredClone(sample.pool);
qPool.attributes = qPool.attributes.filter((x) => x !== "Supplier.regionCode");
function graphCase(pool) {
  const v = graph({ pool });
  return {
    path: v.job?.path || null,
    reads: v.reads,
    status: v.answer.status,
    reason: v.answer.reason,
    rows: v.answer.rows,
  };
}
const incomplete = structuredClone(qPool);
incomplete.edges = incomplete.edges.filter((x) => !x.includes("LOCATED_IN"));
const { build, evaluate } = load("./stats.js"),
  data = load("./fixtures/sample.json");
const check = {
  ...data,
  history: [1, 2, 3].map((i) => ({ ...data.history[0], spanId: String(i) })),
  cases: [
    {
      trace: "holdout",
      term: "采购单",
      kind: "entity",
      scene: "采购",
      parent: "",
      allowed: ["PO", "PR"],
      base: [],
      gold: "PO",
    },
  ],
};
const s = build(check);
const out = {
  node: process.version,
  assumptions:
    "Only local synthetic data and recorded tool arguments. No LLM or database.",
  direct: direct("查询我的待审批订单"),
  group: direct("按供应商统计未付余额和笔数"),
  plans: {
    normal: run(),
    preflight: run({ block: true }),
    partial: run({ partial: true }),
    split: run({ split: true }),
    timeout: run({ fail: true }),
    and: run({}, { ...plan, query: first + "，并且" + second }),
  },
  projection,
  skillPhrase: {
    phrase,
    direct: direct(phrase),
    single: run(
      {},
      {
        query: phrase,
        mode: "single",
        goals: [{ quote: phrase, cap: "open.total" }],
      },
    ),
  },
  graph: {
    normal: graphCase(sample.pool),
    fieldMissing: graphCase(qPool),
    bothIncomplete: graphCase(incomplete),
  },
  history: {
    traces: new Set(check.history.map((x) => x.trace)).size,
    spans: check.history.length,
    actions: s.actions,
    records: evaluate(check, s.shard).records,
  },
  metrics: evaluate(data, build(data).shard).metrics,
};
console.log(JSON.stringify(out, null, 2));

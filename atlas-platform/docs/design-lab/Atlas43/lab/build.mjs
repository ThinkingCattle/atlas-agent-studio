import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const base = resolve(process.argv[2] || "../../atlas-agent-studio");
const loadStudio = (p) => import(pathToFileURL(resolve(base, p)).href);
const { pack, unpack } = await loadStudio("src/archive.js");
const { buildGraph } = await loadStudio("web/graph.js");
const read = (f) => readFileSync(f, "utf8").trim();
const json = (p) => JSON.parse(read(p));
const engine = read("example/engine.es5.js").split("if (typeof module")[0];
const ledger = JSON.stringify(json("example/ledger.json")),
  scenarios = JSON.stringify(json("example/scenarios.json"));
const skills = Object.entries(json("design/skills.json")).map(
  ([name, [description, markdown]]) => ({
    name,
    description,
    markdown: "# " + description + "\n\n" + markdown,
    version: "4.3-lab",
  }),
);
const call = (ref) => ({ type: "tool", ref });
const flow = (ref) => ({ type: "workflow", ref });
const branch = (then, otherwise) => ({
  type: "branch",
  condition: "return !input.status",
  then,
  else: otherwise,
});
const keep = {
  type: "script",
  code: "// 停止时不再读取，不显示中间数据\nreturn input;",
};
const wf = (name, description, steps) => {
  const f = { name, description, steps };
  f.layout = Object.fromEntries(
    buildGraph(f)
      .nodes.filter((n) => n.draggable)
      .map((n) => [n.id, { x: 0, y: 0 }]),
  );
  return f;
};
const workflows = [
  wf("directBill", "直达与内置比较", [
    call("acceptQuery"),
    branch([flow("executeBill")], [keep]),
  ]),
  wf("planBill", "并列提案与逐字目标校验", [
    call("acceptPlan"),
    branch([flow("executeBill")], [keep]),
  ]),
  wf("executeBill", "全量预检、读取、按分对账与交付", [
    call("precheck"),
    branch(
      [
        call("readPeriod"),
        {
          type: "branch",
          condition: "return !input.status && input.spec.periods.length===2",
          then: [call("readPeriod")],
          else: [keep],
        },
        call("verifyBill"),
      ],
      [keep],
    ),
  ]),
];
const script = (name, description, code) => ({
  name,
  description,
  kind: "script",
  code: engine + "\nreturn Atlas43." + code + ";",
});
const accept = (name, via) =>
  script(
    name,
    "校验完整问法和能力边界",
    'start(input,"' + via + '",' + scenarios + ")",
  );
const tools = [
  {
    name: "atlas_query",
    description:
      "完整原文直达。支持示例“集团2026-11账单”。分区和两期比较请保留原句。",
    kind: "workflow",
    ref: "directBill",
  },
  script(
    "atlas_catalog",
    "按原文返回演示计划卡片，只读定义。",
    'start(input,"atlas_catalog",' + scenarios + ")",
  ),
  {
    name: "atlas_plan",
    description:
      "并列两问专用。传 query，data 为包含 mode=separate 和 goals 的 JSON 字符串，逐项包含 quote 与 cap。",
    kind: "workflow",
    ref: "planBill",
  },
  accept("acceptQuery", "atlas_query"),
  accept("acceptPlan", "atlas_plan"),
  script(
    "precheck",
    "核对合成授权、账期和历史归属",
    "preflight(input," + ledger + ")",
  ),
  script(
    "readPeriod",
    "按已核验账期取一次合成回执",
    "read(input," + ledger + ")",
  ),
  script("verifyBill", "核对版本、完整性和金额并投影最终结果", "finish(input)"),
];
const agent = {
  name: "EnterpriseCare43",
  model: "demo",
  systemPrompt: read("design/system.md"),
  mainPrompt: read("design/main.md"),
  hook: read("design/hook.ts"),
  compactAt: 12000,
  contextLimit: 16000,
  compress:
    'if(input.length>1500)throw Error("请缩短原问，不能截断条件");return input;',
  sandbox: { min: 0, max: 2 },
  skills,
  tools,
  workflows,
  useTools: ["atlas_query", "atlas_catalog", "atlas_plan"],
  useSkills: ["plan", "reconcile"],
  knowledge: [],
  subagents: [],
  permissions: {
    tools: true,
    skills: true,
    knowledge: false,
    llm: false,
    subagents: false,
    deniedTools: [],
  },
  bindings: [],
};
const file = pack({ name: "Atlas43Lab", agents: [agent] });
const parsed = unpack(file);
writeFileSync("Atlas43Lab.zip", file);
console.log(
  parsed.name,
  file.length,
  "bytes",
  workflows.map((f) => [f.name, buildGraph(f).nodes.length]),
);

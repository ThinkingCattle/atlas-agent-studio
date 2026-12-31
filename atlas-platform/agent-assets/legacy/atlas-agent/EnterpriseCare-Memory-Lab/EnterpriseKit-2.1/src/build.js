import { readFileSync } from "node:fs";
import { fixture } from "../data/demo.js";
import * as rules from "./policy.js";
import { readStatement, comparePeriods, deliver, render } from "./ledger.js";
import { verifySpecial } from "./special.js";
import { pack, unpack } from "../studio/archive.js";
import { buildGraph } from "../studio/graph.js";
const file = (p) =>
  readFileSync(new URL("../policies/" + p, import.meta.url), "utf8").trim();
const source = (...fns) => fns.map((f) => f.toString()).join("\n\n") + "\n";
const common = source(
  rules.stop,
  rules.deny,
  rules.review,
  rules.money,
  rules.yuan,
  rules.scope,
);
const tool = (ref) => ({ type: "tool", ref }),
  script = (code) => ({ type: "script", code });
const branch = (condition, yes, no = []) => ({
  type: "branch",
  condition: "return " + condition,
  then: yes,
  else: no,
});
const flow = (name, description, steps) => {
  const f = { name, description, steps };
  f.layout = Object.fromEntries(
    buildGraph(f)
      .nodes.filter((n) => n.draggable)
      .map((n) => [n.id, { x: 0, y: 0 }]),
  );
  return f;
};
const linked = (name, description, ref) => ({
  name,
  description,
  kind: "workflow",
  ref,
});
const js = (name, description, code) => ({
  name,
  description,
  kind: "script",
  code,
});
export const advanced = ["allocation", "discount", "payment", "dispute"];
export function build(aliases = {}, mode = "studio") {
  if (!["studio", "bound"].includes(mode)) throw Error("构建模式无效");
  if (
    Object.keys(aliases).length > 60 ||
    Object.entries(aliases).some(
      ([k, v]) =>
        !/^[\u4e00-\u9fa5]{2,16}$/.test(k) || !["read", "delta"].includes(v),
    )
  )
    throw Error("词表格式不合法");
  const bound = mode === "bound";
  const snapshot = bound ? "input.envelope" : JSON.stringify(fixture());
  const router =
    common +
    source(rules.normalize, rules.plan) +
    "const db = " +
    snapshot +
    ";\nif(!db)return deny();\nreturn plan(input,db," +
    JSON.stringify(aliases) +
    ",Date.now());";
  const extra = [
    ["checkAllocation", "按指定账单检查分摊完整性", "allocation"],
    ["checkDiscount", "按指定合同核对单行折扣", "discount"],
    ["traceSettlement", "核对交易、分摊、应收及冲销", "payment"],
    ["prepareDispute", "核对已有争议及受理凭据", "dispute"],
  ];
  const auditBranch = extra.reduceRight(
    (tail, [name, , key]) => [
      branch('input.kind==="' + key + '"', [tool(name)], tail),
    ],
    [script(common + "return deny()")],
  );
  const workflows = [
    flow("enterpriseRoute", "核验请求，确定事项，再进入专用画布", [
      tool("resolveScope"),
      branch(
        "!input.status",
        [
          branch(
            'input.kind==="read"',
            [tool("getEnterpriseStatement")],
            [
              branch(
                'input.kind==="delta"',
                [tool("compareEnterpriseBill")],
                [{ type: "workflow", ref: "specialRoute" }],
              ),
            ],
          ),
        ],
        [script("// 缺参、无权、未开放时禁止访问账单\nreturn input")],
      ),
      tool("readEvidence"),
      script(source(render) + "return render(input)"),
    ]),
    flow("statementRead", "单期取数和逐行校验", [tool("readStatement")]),
    flow("periodDelta", "固定读取两期，缺失时禁止汇总", [
      { type: "loop", times: 2, body: [tool("readStatement")] },
      branch(
        "!input.status",
        [tool("comparePeriods")],
        [script("return input")],
      ),
    ]),
    flow("specialRoute", "仅在内部实验配置中进入，按凭据核对一张账单", [
      tool("readStatement"),
      branch("!input.status", auditBranch, [script("return input")]),
    ]),
  ];
  const tools = [
    linked(
      "enterpriseCare",
      "唯一对客入口，原样传入完整问题。示例“集团2026-10与2026-11对账”。",
      "enterpriseRoute",
    ),
    linked("getEnterpriseStatement", "核实单期已出账记录", "statementRead"),
    linked("compareEnterpriseBill", "核实两期可比差额", "periodDelta"),
    js(
      "resolveScope",
      "仅信任服务端或固定的合成快照。核组织、委托、账期、事项。",
      router,
    ),
    js(
      "readStatement",
      "按授权期间取唯一封账版本并核对金额",
      common + source(readStatement) + "return readStatement(input)",
    ),
    js(
      "comparePeriods",
      "核对两期账户变化，保留未解释额",
      common + source(comparePeriods) + "return comparePeriods(input)",
    ),
    js(
      "readEvidence",
      "复查授权，只交付必要的金额和凭据",
      common + source(deliver) + "return deliver(input,Date.now())",
    ),
    ...extra.map(([n, d, key]) =>
      js(
        n,
        d,
        common +
          source(verifySpecial) +
          'if(input.kind!=="' +
          key +
          '")return deny();return verifySpecial(input)',
      ),
    ),
  ];
  const skills = [
    ["scope", "组织权限和澄清"],
    ["reconcile", "两期账单口径"],
    ["handoff", "缺证与复核"],
  ].map(([name, description]) => ({
    name,
    description,
    markdown: file(name + ".md"),
    version: "2.0.0",
  }));
  const agent = {
    name: "EnterpriseCare",
    model: "demo",
    systemPrompt: file("system.prompt"),
    mainPrompt: "为已授权企业财务查询封账账单，核对两期差额并展示可复查凭据。",
    hook: file("EnterpriseCare.ts"),
    contextLimit: 65536,
    compactAt: 48000,
    compress:
      '// 不能裁切财务依据。超长时停止。\\nif(input.length>8000)throw Error("证据过长，请缩小查询范围");return input;'.replace(
        "\\n",
        "\n",
      ),
    sandbox: { min: 0, max: 2 },
    skills,
    tools,
    workflows,
    useTools: ["enterpriseCare"],
    useSkills: skills.map((s) => s.name),
    permissions: {
      tools: true,
      skills: true,
      knowledge: false,
      llm: false,
      subagents: false,
      deniedTools: bound ? [] : extra.map((t) => t[0]),
    },
    knowledge: [],
    subagents: [],
    bindings: bound
      ? [{ input: "projection", tool: "resolveScope", param: "envelope" }]
      : [],
  };
  return { name: "AtlasEnterprise", agents: [agent] };
}
export function artifact(aliases = {}, mode = "studio") {
  const bytes = pack(build(aliases, mode));
  return { bytes, project: unpack(bytes) };
}

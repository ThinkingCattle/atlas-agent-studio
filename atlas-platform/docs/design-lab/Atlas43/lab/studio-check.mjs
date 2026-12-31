import fs from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const req = createRequire(import.meta.url);
const base = resolve(process.argv[2] || "../../atlas-agent-studio");
const load = (p) => import(pathToFileURL(resolve(base, p)).href);
const acorn = req(process.argv[3] ? resolve(process.argv[3]) : "acorn");
const { runtime } = await load("sandbox/runtime.js"),
  { unpack, pack } = await load("src/archive.js"),
  { buildGraph } = await load("web/graph.js");
const p = unpack(fs.readFileSync("Atlas43Lab.zip"));
assert.deepEqual(unpack(pack(p)), p);
const agent = p.agents[0],
  scenes = req("../example/scenarios.json");
const engine = req("../example/engine.es5.js"),
  replay = req("../example/replay.es5.js"),
  db = req("../example/ledger.json");
let es5 = 0;
function syntax(code) {
  acorn.parse("function node(input){\n" + code + "\n}", { ecmaVersion: 5 });
  es5++;
}
function scan(list) {
  for (const o of list) {
    if (o.condition) syntax(o.condition);
    if (o.code) syntax(o.code);
    for (const k of ["then", "else", "body"]) if (o[k]) scan(o[k]);
  }
}
scan(agent.tools);
for (const w of agent.workflows) {
  scan(w.steps);
  assert(buildGraph(w).nodes.length > 2);
}
syntax(agent.compress);
const rt = () =>
  runtime(
    agent,
    {},
    async () => {
      throw Error("unexpected external I/O");
    },
    () => {},
  );
const checks = [];
for (const s of scenes) {
  if (s.tool === "none") continue;
  const r = rt();
  const query = await r.hook("beforeRun", s.query);
  const res = await r.tool(
    s.tool,
    s.goals ? { query, mode: s.mode, goals: s.goals } : { query },
  );
  const gold = replay(s, "normal", scenes, db, engine);
  assert.deepEqual(res, gold.result);
  checks.push({ id: s.id, status: res.status });
}
const q = scenes.find((s) => s.goals);
const r = rt();
assert.equal(
  (await r.tool("atlas_catalog", { query: q.query })).cards.length,
  2,
);
checks.push({ id: "catalog", status: "CATALOG" });
assert.equal(
  (
    await r.tool("atlas_plan", {
      query: q.query,
      mode: "separate",
      goals: q.goals.slice(0, 1),
    })
  ).status,
  "REVIEW",
);
checks.push({ id: "dropped-goal", status: "REVIEW" });
await assert.rejects(() => r.tool("readPeriod", { query: q.query }));
checks.push({ id: "internal-tool", status: "rejected" });
console.log(
  JSON.stringify(
    {
      node: process.version,
      studio: p.name,
      es5,
      acorn: acorn.version,
      roundTrip: true,
      checks,
    },
    null,
    2,
  ),
);

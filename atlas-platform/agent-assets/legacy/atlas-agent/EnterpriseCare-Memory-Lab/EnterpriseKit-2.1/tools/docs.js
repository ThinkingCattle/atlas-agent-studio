import { readFileSync, writeFileSync } from "node:fs";
import { marked } from "marked";
import { unpack } from "../studio/archive.js";
import { buildGraph } from "../studio/graph.js";
const read = (f) => readFileSync(f, "utf8");
const agent = unpack(readFileSync("output/AtlasEnterprise.zip")).agents[0];
const graphs = agent.workflows.map((f) => ({
  name: f.name,
  description: f.description,
  ...buildGraph(f),
}));
const sources = Object.fromEntries(
  [
    "src/build.js",
    "src/policy.js",
    "src/ledger.js",
    "src/special.js",
    "policies/EnterpriseCare.ts",
    "policies/system.prompt",
    "policies/scope.md",
    "policies/reconcile.md",
    "policies/handoff.md",
    "src/execute.js",
    "src/api.js",
    "optimizer/core.js",
    "optimizer/store.js",
    "optimizer/cli.js",
    "data/demo.js",
    "output/optimization.json",
    "output/bench.json",
    "output/docker.json",
    "output/load.json",
  ].map((k) => [k, read(k)]),
);
const pages = [
  "README.md",
  "docs/01-Architecture.md",
  "docs/02-Optimizer.md",
  "docs/03-Economics.md",
].map((p) =>
  marked
    .parse(read(p))
    .replace(/<table>/g, '<div class="tbl"><table>')
    .replace(/<\/table>/g, "</table></div>"),
);
const data = JSON.stringify({ agent, graphs, sources, pages }).replace(
  /</g,
  "\\u003c",
);
writeFileSync(
  "docs/Atlas-Guide.html",
  read("tools/guide.html").replace("/*payload*/", () => data),
);

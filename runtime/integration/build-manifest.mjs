// Build the active "real usage" manifest for the Atlas lab:
//   - 24 real-user monthly-billing questions for AtlasEnterprise/EnterpriseCare
//   - 76 natural telecom business questions for the NL->Cypher agent (8006)
//     (the 22 dedicated clarity / safety-refusal / empty-result probes and the
//      7 Studio tool-probe cases were retired at the user's request)
// Optional archived sets:
//   --include-ontology : add the 297 synthetic ONTO fixtures (402-case baseline)
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { ENTERPRISE_USAGE_CASES } from "./enterprise-usage-cases.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const ARGS = process.argv.slice(2);
const INCLUDE_ONTOLOGY = ARGS.includes("--include-ontology") || process.env.INCLUDE_ONTOLOGY === "1";
const PLATFORM = join(ROOT, "atlas-agent-studio", "atlas-platform");
const INTEG = join(PLATFORM, "test-suite", "integration");

const rows = [];
const add = (item) => rows.push(item);

// 1) Real-user enterprise monthly bills (24 natural questions).
for (const c of ENTERPRISE_USAGE_CASES) {
  add({
    suite: "enterprise",
    env: "STUDIO-ENTERPRISE-BILLING",
    code: c.code,
    name: c.name,
    query: c.query,
    expected_answer: c.expected_answer,
    expected_rules: c.expected_rules,
    request_variables: {},
    tags: c.tags,
    group: c.group,
    source: "runtime/integration/enterprise-usage-cases.mjs",
  });
}

// 2) Real NL->Cypher business questions. Keep ordinary business questions;
//    archive dedicated clarity / safety-refusal / not-found probes.
const RETIRED_CYPHER_CATS = new Set(["澄清", "安全拒绝", "不存在空结果"]);
const { cases: bizCases } = await import(
  new URL("file:///" + join(INTEG, "cypher-biz-cases.mjs").replaceAll("\\", "/")).href
);
const { cases: realCases } = await import(
  new URL("file:///" + join(INTEG, "cypher-real-cases.mjs").replaceAll("\\", "/")).href
);
for (const c of bizCases) {
  add({
    suite: "cypher",
    env: "TELECOM-CYPHER-AGENT",
    code: c.code,
    name: `业务场景 · ${c.name}`,
    query: c.query,
    expected_answer: c.expected,
    expected_rules: { must_contain: c.mustContain, must_not_contain: [] },
    request_variables: {},
    tags: ["CypherAgent", "业务场景", c.theme],
    group: c.theme,
    source: "atlas-platform/test-suite/integration/cypher-biz-cases.mjs",
    reference: { gt: c.gt, theme: c.theme },
  });
}
for (const c of realCases) {
  if (RETIRED_CYPHER_CATS.has(c.cat)) continue;
  add({
    suite: "cypher",
    env: "TELECOM-CYPHER-AGENT",
    code: c.code,
    name: `真实场景 · ${c.name}`,
    query: c.query,
    expected_answer: c.expected,
    expected_rules: { must_contain: c.mustContain, must_not_contain: [] },
    request_variables: {},
    tags: ["CypherAgent", "真实场景", c.cat],
    group: c.cat,
    source: "atlas-platform/test-suite/integration/cypher-real-cases.mjs",
    reference: { gt: c.gt, cat: c.cat },
  });
}

// 3) Optional archived synthetic ONTO fixtures (297), opt-in only.
if (INCLUDE_ONTOLOGY) {
  const { renderSentence } = await import(
    new URL(
      "file:///" +
        join(PLATFORM, "services", "ontology-eval-adapter", "sentence.mjs").replaceAll("\\", "/"),
    ).href
  );
  const prior = JSON.parse(readFileSync(join(INTEG, "full-suite-batch-state.json"), "utf8"));
  const envById = new Map(prior.rows.map((r) => [r.code, r.env]));
  const ontoCases = readFileSync(
    join(PLATFORM, "test-suite", "ontology-test-suite", "workspace", "cases", "cases.jsonl"),
    "utf8",
  )
    .trim()
    .split(/\r?\n/)
    .map((line) => JSON.parse(line));
  const ontoById = new Map(ontoCases.map((c) => [c.id, c]));
  for (const [id, env] of envById) {
    if (!env.startsWith("ONTO-")) continue;
    const c = ontoById.get(id);
    if (!c) throw new Error("prior ontology case missing from source: " + id);
    const expect = c.expect || {};
    const status = expect.status || "";
    const expected_answer = renderSentence(expect);
    const must = [status];
    if (expect.target) must.push(expect.target);
    if (expect.key) must.push(expect.key);
    if (expect.relation) must.push(expect.relation);
    if (Array.isArray(expect.keys)) must.push(...expect.keys);
    if (status === "MATCH") must.push("0.00");
    if (status === "MISMATCH") must.push(((expect.delta ?? 0) / 100).toFixed(2));
    const kept = [...new Set(must.filter(Boolean))].filter((token) => expected_answer.includes(token));
    add({
      suite: "ontology",
      env,
      code: c.id,
      name: c.description || c.id,
      query: c.query || c.original,
      expected_answer,
      expected_rules: { must_contain: kept, must_not_contain: [] },
      request_variables: { mode: c.mode || "query", fixture: c.fixture || "clean" },
      tags: ["Ontology", ...(c.tags || [])],
      group: "ONTO",
      source: "atlas-platform/test-suite/ontology-test-suite/workspace/cases/cases.jsonl",
      reference: { group: c.group, domain: c.domain, expected_status: status },
    });
  }
}

// Self-check: duplicate codes and hard-rule consistency against the gold answer.
const dup = new Map();
const warnings = [];
for (const r of rows) {
  if (dup.has(r.code)) throw new Error("duplicate case code: " + r.code);
  dup.set(r.code, true);
  for (const token of r.expected_rules.must_contain || []) {
    if (!String(r.expected_answer).includes(token)) {
      if (r.suite === "ontology" || r.suite === "enterprise") {
        throw new Error(`gold answer for ${r.code} does not contain hard rule: ${token}`);
      }
      warnings.push({ code: r.code, token });
    }
  }
  for (const token of r.expected_rules.must_not_contain || []) {
    if (String(r.expected_answer).includes(token)) {
      throw new Error(`gold answer for ${r.code} contains forbidden token: ${token}`);
    }
  }
}

const counts = {};
const groupCounts = {};
for (const r of rows) {
  counts[r.env] = counts[r.env] || { total: 0, suite: r.suite };
  counts[r.env].total++;
  const key = `${r.suite} / ${r.group || "-"}`;
  groupCounts[key] = (groupCounts[key] || 0) + 1;
}
const out = join(HERE, "suite-manifest.jsonl");
writeFileSync(out, rows.map((r) => JSON.stringify(r)).join("\n") + "\n", "utf8");
writeFileSync(
  join(HERE, "suite-summary.json"),
  JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      total: rows.length,
      byEnv: counts,
      bySuite: rows.reduce((a, r) => ((a[r.suite] = (a[r.suite] || 0) + 1), a), {}),
      byGroup: groupCounts,
      warnings,
      note:
        `${rows.length} active real-usage cases: 24 natural monthly-billing questions for AtlasEnterprise/EnterpriseCare ` +
        `(18 standard + 6 common wording variants) and 76 ordinary telecom business questions for 8006. ` +
        `Retired/archived: Studio TelecomAtlas tool probes (7), Cypher clarity/safety/not-found probes (22), and synthetic ONTO fixtures (297)` +
        `${INCLUDE_ONTOLOGY ? " — ONTO fixtures currently RE-ADDED explicitly, making 402+ archive scale." : " (use --include-ontology to rebuild the archived ONTO set)."}`,
    },
    null,
    2,
  ) + "\n",
  "utf8",
);
console.log("WROTE", out, rows.length);
console.log(JSON.stringify(counts, null, 2));

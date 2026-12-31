import { memory, hash } from "./history.js";
import { json, dataFiles, pairs } from "./link.js";
import { replay } from "../optimizer/core.js";
import { strict as assert } from "node:assert";
import { normalize } from "../src/policy.js";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { bundle } from "./export.js";
const tenant = "DEMO",
  base = json("output/optimization.json");
assert.equal(hash(base.report), base.id);
const root = mkdtempSync(join(tmpdir(), "atlas-memory-")),
  db = memory(root, tenant);
const sets = dataFiles("data");
const initial = pairs(
  tenant,
  base.report,
  sets,
  base.report.recordedAt || base.demoEvents[0].at,
);
const initialImport = db.append(initial);
const secondImport = db.append(initial);
assert.equal(secondImport.inserted, 0);
// New probes check a different scope. They are synthetic; their underlying accounts overlap.
const more = [
  {
    id: "G1",
    family: "G1",
    query: "集团2026-10月结单",
    expect: {
      status: "OK",
      kind: "read",
      org: "集团",
      periods: ["2026-10"],
      totals: ["190.00"],
      evidence: ["INV-202610-A@1", "INV-202610-B@1"],
    },
  },
  {
    id: "G2",
    family: "G2",
    query: "集团2026-10与2026-11环比变动",
    expect: {
      status: "OK",
      kind: "delta",
      org: "集团",
      periods: ["2026-10", "2026-11"],
      totals: ["190.00", "215.77"],
      delta: "25.77",
      evidence: [
        "INV-202610-A@1",
        "INV-202610-B@1",
        "INV-202611-A@1",
        "INV-202611-B@1",
      ],
    },
  },
];
const at = new Date().toISOString();
const current =
  Math.abs(Date.now() - Date.parse(initial[0].at)) < 89 * 86400000;
for (const [i, cases] of [
  sets[1].slice(0, 2),
  sets[2].slice(0, 2),
  more,
].entries()) {
  const before = await replay(tenant, {}, cases);
  for (const method of ["exact_alias", "format_only"]) {
    if (method === "exact_alias" && i !== 2 && current) continue;
    const after =
      method === "exact_alias"
        ? await replay(tenant, base.report.aliases, cases)
        : await replay(
            tenant,
            {},
            cases.map((c) => ({ ...c, query: normalize(c.query) })),
          );
    const split = i === 0 ? "regression" : "check";
    const inputs = [
      [],
      split === "regression" ? cases : [],
      split === "check" ? cases : [],
    ];
    db.append(
      pairs(
        tenant,
        {
          tenant,
          inputs: hash(inputs),
          revision:
            method === "exact_alias" ? base.report.revision : base.report.base,
          [split]: { before, after },
        },
        inputs,
        at,
        method,
      ),
    );
  }
}
const cards = db.summary("billing", "atlas-v2", "synthetic");
for (const task of ["read", "delta"]) {
  assert.ok(
    cards.some((c) => c.task === task && ["TRIAL", "COST"].includes(c.verdict)),
  );
  assert.ok(cards.some((c) => c.task === task && c.verdict === "NO_GAIN"));
}
const timeline = db.timeline("billing", "atlas-v2", "synthetic", "A1");
db.close();
writeFileSync(
  "output/memory-audit.json",
  JSON.stringify(
    { synthetic: true, initialImport, secondImport, timeline },
    null,
    2,
  ),
);
bundle(cards, "billing", "synthetic", "output/experience");
console.table(
  cards.map(({ issue, task, method, fixes, eligible, verdict }) => ({
    issue,
    task,
    method,
    fixes,
    eligible,
    verdict,
  })),
);

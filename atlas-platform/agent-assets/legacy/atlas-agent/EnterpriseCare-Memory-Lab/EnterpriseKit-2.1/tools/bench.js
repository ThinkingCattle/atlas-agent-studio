import { createRunner } from "../src/execute.js";
import { availableParallelism, cpus } from "node:os";
import { writeFileSync } from "node:fs";
import { strict as assert } from "node:assert";
const run = createRunner("DEMO", {}, "studio");
const batch = [
  ["single", "集团2026-11账单", "OK"],
  ["delta", "集团2026-10与2026-11对账", "OK"],
  ["partial", "集团2026-09账单", "PARTIAL"],
  ["guard", "付款是否核销", "UNAVAILABLE"],
];
const loops = Number(process.argv[2] || 20);
assert.ok(Number.isInteger(loops) && loops >= 1 && loops <= 1000);
const coldMs = (await run(batch[0][1])).ms;
const values = Object.fromEntries(batch.map(([k]) => [k, []]));
for (let i = 0; i < loops; i++)
  for (const [k, q, s] of batch) {
    const a = await run(q);
    assert.equal(a.result.status, s);
    values[k].push(a.ms);
  }
const stats = Object.entries(values).map(([k, v]) => {
  const sorted = v.toSorted((a, b) => a - b);
  return {
    k,
    n: v.length,
    meanMs: Math.round(v.reduce((s, x) => s + x, 0) / v.length),
    p50Ms: sorted[Math.ceil(v.length * 0.5) - 1],
    p95Ms: sorted[Math.ceil(v.length * 0.95) - 1],
  };
});
const out = {
  mode: "QuickJS + JS recheck, serial, synthetic, no Docker or LLM",
  node: process.version,
  cpu: cpus()[0].model,
  cpus: availableParallelism(),
  coldMs,
  paidTokens: 0,
  stats,
  values,
};
console.table(stats);
writeFileSync("output/bench.json", JSON.stringify(out, null, 2));

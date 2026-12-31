import { read } from "../optimizer/store.js";
import { digest, revision } from "../optimizer/core.js";
import { writeFileSync } from "node:fs";
import { artifact } from "../src/build.js";
import { unpack } from "../studio/archive.js";
import { sandbox } from "../src/execute.js";
import assert from "node:assert/strict";
const { id, report: r } = read("output/optimization.json");
assert.equal(digest(r), id);
assert.equal(r.approvedForLocal, true);
assert.equal(r.tenant, "DEMO");
assert.equal(revision(r.aliases), r.revision);
const { bytes } = artifact(r.aliases);
const a = unpack(bytes).agents[0];
const report = [];
for (const [q, re] of [
  ["东区2026-11月结单", /135\.77/],
  ["西区2026-10与2026-11环比变动", /后期减前期 0\.00/],
  ["付款是否核销", /UNAVAILABLE/],
  ["集团2026-09账单", /PARTIAL/],
]) {
  const output = await sandbox(a, q);
  assert.match(output, re);
  report.push({ q, output });
}
writeFileSync("output/AtlasEnterprise-Candidate.zip", bytes);
writeFileSync("output/candidate-smoke.json", JSON.stringify(report, null, 2));
console.log("候选 ZIP 验证", report.length);

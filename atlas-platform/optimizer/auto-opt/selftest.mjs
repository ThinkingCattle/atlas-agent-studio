import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strict as assert } from "node:assert";
import { isDeepStrictEqual as equal } from "node:util";
import { loadAsset } from "./lib/asset.mjs";
import { auditAsset } from "./lib/audit.mjs";
import { evaluatePaths } from "./lib/paths.mjs";
import { runPairedReplay } from "./lib/paired.mjs";
import { mineSuggestions } from "./lib/mine.mjs";
import { checksum, connect, validate } from "./lib/adapter.mjs";
import { verdict } from "./lib/catalog.mjs";
import { DEFAULT_ASSET, DEFAULT_LAB, readJson } from "./lib/util.mjs";

const asset = loadAsset(DEFAULT_ASSET);
const audit = auditAsset(asset, { labDir: DEFAULT_LAB });
assert.equal(audit.allPass, true, "资产审计应全部通过");
assert.equal(audit.syntax.count, 15, "应有 15 个 JS 脚本体语法检查");
assert.equal(audit.scenarios.passed, 9);
assert.equal(audit.faults.passed, 6);
assert.equal(audit.mutations.passed, 7);

const temp = mkdtempSync(join(tmpdir(), "atlas43-autoopt-"));
try {
  const before = readJson(join(DEFAULT_LAB, "optimizer/input/before.json"));
  const after = readJson(join(DEFAULT_LAB, "optimizer/input/after.json"));
  const paired = runPairedReplay({
    before,
    after,
    root: temp,
    packPath: join(temp, "experience.json"),
  });
  assert.deepEqual([paired.before, paired.after, paired.total], [1, 5, 5]);
  assert.deepEqual(paired.insert, { inserted: 5, skipped: 0 });
  assert.deepEqual(paired.duplicate, { inserted: 0, skipped: 5 });
  assert(["WEAK", "STALE"].includes(paired.card.verdict));
  assert.equal(paired.advice.action, "KEEP");
  assert.equal(paired.support[0].propose, false);

  const pathsInput = readJson(
    join(DEFAULT_LAB, "optimizer/input/paths.json"),
  );
  const paths = evaluatePaths(pathsInput);
  assert.equal(paths.decision, "UNIFY_CANDIDATE");
  assert.equal(paths.primary, "graph.v3");

  const mined = mineSuggestions({ paired, paths, audit });
  assert(mined.proposals.some((item) => item.id === "path:graph.v3"));
  assert.equal(mined.findings.length, 0);
  assert.equal(mined.deploy, false);

  const validPack = (() => {
    const data = {
      schema: "atlas.experience.v1",
      domain: "billing",
      environment: "synthetic",
      created: "2026-12-29T00:00:00Z",
      cards: [
        {
          task: "read",
          issue: "INTENT",
          method: "exact_alias",
          pairs: 3,
          families: 3,
          fresh: 3,
          eligible: 3,
          fixes: 3,
          unfixed: 0,
          stable: 0,
          batches: 2,
          checks: 1,
          losses: 0,
          critical: 0,
          reopened: 0,
          validUntil: Date.now() + 86400000,
          expired: false,
          ms: null,
          tokens: null,
          costAlert: false,
          verdict: "TRIAL",
        },
      ],
    };
    assert.equal(data.cards[0].verdict, verdict(data.cards[0]));
    return { ...data, checksum: checksum(data) };
  })();
  validate(validPack);
  const row = {
    id: "r1",
    domain: "billing",
    environment: "synthetic",
    task: "read",
    issue: "INTENT",
    authorized: true,
    unresolved: true,
    periods: ["2026-11"],
    term: "月费单",
  };
  const policy = {
    approved: true,
    packageId: validPack.checksum,
    domain: "billing",
    environment: "synthetic",
    acceptCost: false,
    dictionary: { 月费单: "read" },
  };
  assert.equal(connect(validPack)(row).action, "KEEP");
  const applied = connect(validPack, policy)(row);
  assert.equal(applied.action, "TRY_LOCAL_ROUTE");
  assert.equal(applied.intent, "read");
  const bad = { ...validPack, checksum: "0".repeat(64) };
  assert.throws(() => validate(bad), /摘要/);

  const clone = structuredClone(audit);
  clone.checks[0].ok = false;
  assert.equal(mineSuggestions({ paired, paths, audit: clone }).findings.length, 1);
  assert(equal([audit.passed, audit.failed], [37, 0]));
  console.log(
    "OK · 导入资产审计 37/37、配对回放 1/5→5/5（WEAK/KEEP）、路径 UNIFY_CANDIDATE(graph.v3)、经验包摘要与授权建议适配",
  );
} finally {
  rmSync(temp, { recursive: true, force: true });
}

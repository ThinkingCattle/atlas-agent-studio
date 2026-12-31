// Standalone JS + JSONL. No dependencies, network, eval, prompt text or authority from the exporter.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { createInterface } from "node:readline";
import { strict as assert } from "node:assert";
import {
  methods,
  issues,
  tasks,
  contexts,
  validKey,
  verdict,
} from "./catalog.mjs";
export const checksum = (data) =>
  createHash("sha256").update(JSON.stringify(data)).digest("hex");
export function validate(pack) {
  const { checksum: id, ...body } = pack;
  assert.equal(body.schema, "atlas.experience.v1");
  assert.equal(checksum(body), id, "经验包摘要不匹配");
  assert.ok(
    validKey(contexts, body.domain) &&
      ["synthetic", "observed"].includes(body.environment),
  );
  assert.ok(Array.isArray(body.cards) && body.cards.length <= 1000);
  const ids = new Set();
  for (const c of body.cards) {
    assert.ok(
      validKey(issues, c.issue) &&
        validKey(tasks, c.task) &&
        validKey(methods, c.method),
    );
    const key = [c.task, c.issue, c.method].join("/");
    assert.ok(!ids.has(key), "规则冲突");
    ids.add(key);
    for (const name of [
      "families",
      "fresh",
      "pairs",
      "checks",
      "eligible",
      "fixes",
      "unfixed",
      "stable",
      "batches",
      "losses",
      "critical",
      "reopened",
      "validUntil",
    ])
      assert.ok(Number.isSafeInteger(c[name]) && c[name] >= 0);
    assert.ok(
      c.eligible === c.fixes + c.unfixed &&
        c.eligible <= c.fresh &&
        c.fresh <= c.families &&
        c.families <= c.pairs &&
        c.batches <= c.eligible &&
        c.checks <= c.eligible,
    );
    assert.equal(c.verdict, verdict(c));
  }
  return body;
}
// The target must supply its own authenticated scope and approved dictionary, never a query from a card.
export function connect(pack, policy = null) {
  const { cards, domain, environment } = validate(structuredClone(pack));
  const approved =
    policy &&
    policy.approved === true &&
    policy.packageId === pack.checksum &&
    policy.domain === domain &&
    policy.environment === environment;
  return (row) => {
    const applicable =
      domain === row.domain &&
      environment === row.environment &&
      validKey(issues, row.issue) &&
      validKey(tasks, row.task);
    const hits = applicable
      ? cards.filter((c) => c.task === row.task && c.issue === row.issue)
      : [];
    const now = Date.now();
    const costReview = hits
      .filter((c) => c.verdict === "COST" && now <= c.validUntil)
      .map((c) => c.method);
    const trial = hits.filter(
      (c) =>
        (c.verdict === "TRIAL" ||
          (c.verdict === "COST" && approved && policy.acceptCost === true)) &&
        now <= c.validUntil &&
        c.method !== "default_read",
    );
    const avoid = hits
      .filter((c) => ["BLOCK", "REGRESSED", "NO_GAIN"].includes(c.verdict))
      .map((c) => c.method);
    const out = {
      id: row.id,
      costReview,
      trial: trial.map((c) => c.method),
      avoid,
      action: "KEEP",
    };
    if (
      !approved ||
      domain !== "billing" ||
      row.issue !== "INTENT" ||
      row.authorized !== true ||
      row.unresolved !== true ||
      !trial.some((c) => c.method === "exact_alias") ||
      !["read", "delta"].includes(row.task)
    )
      return out;
    if (
      !Array.isArray(row.periods) ||
      row.periods.length !== (row.task === "read" ? 1 : 2) ||
      !row.periods.every(
        (p) => typeof p === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(p),
      ) ||
      new Set(row.periods).size !== row.periods.length
    )
      return out;
    const word = row.term;
    if (
      typeof word !== "string" ||
      !/^[\u4e00-\u9fa5]{2,12}$/.test(word) ||
      /核销|权限|付款|合同|折扣|分账|争议|退款|转账|删除|审批|导出|调账|受理|委托|支付/.test(
        word,
      )
    )
      return out;
    if (
      !policy.dictionary ||
      !Object.hasOwn(policy.dictionary, word) ||
      policy.dictionary[word] !== row.task
    )
      return out;
    return { ...out, action: "TRY_LOCAL_ROUTE", intent: row.task };
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const load = (p) =>
    JSON.parse(readFileSync(p, "utf8").replace(/^\uFEFF/, ""));
  const apply = connect(
    load(process.argv[2]),
    process.argv[3] ? load(process.argv[3]) : null,
  );
  for await (const line of createInterface({
    input: process.stdin,
    crlfDelay: Infinity,
  })) {
    if (!line.trim()) continue;
    const row = JSON.parse(line.replace(/^\uFEFF/, ""));
    console.log(JSON.stringify(apply(row)));
  }
}

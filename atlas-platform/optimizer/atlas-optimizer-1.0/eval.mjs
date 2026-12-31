import { guard, plan, lookup, verify, present, defaults } from "./engine.mjs";
import { read, schema, snapshot } from "./ontology.mjs";
export function answer(query, mode = "query", aliases = {}) {
  const p = plan(guard({ query }, mode), schema, aliases, defaults);
  return verify(lookup(p, snapshot));
}
export const approvedTargets = [
  "Invoice",
  "InvoiceLine",
  "ChargeItem",
  "DiscountAllocation",
  "TaxLine",
  "ReceivableItem",
  "OpenItem",
  "DunningCase",
  "DisputeCase",
  "OverageEvent",
  "UsageSummary",
  "ProductOffering",
  "RatePlan",
  "CreditLimit",
  "BalanceBucket",
  "FinancialTransaction",
  "Contract",
];
const cases = JSON.parse(read("tests/regression.json"));
export function regression(rules) {
  const checks = [];
  for (const [q, status, target, key, route, mode, delta] of cases) {
    const p = answer(q, mode, rules);
    const ok =
      p.status === status &&
      (!target || p.target === target) &&
      (!key || p.results?.[0]?.key === key) &&
      (route == null || p.steps?.map((s) => s.relation).join(",") === route) &&
      (delta == null || p.delta === delta);
    checks.push({ query: q, expected: status, actual: p.status, ok });
  }
  for (const [label, [zh, domain, key]] of Object.entries(schema.entities)) {
    const r = answer(label + " 的字段", "catalog", rules);
    checks.push({
      query: label,
      expected: key,
      actual: r.key,
      ok: r.status === "SCHEMA" && r.key === key && r.fields.length === 20,
    });
  }
  for (const [type, [a, b]] of Object.entries(schema.relations)) {
    const r = answer(type, "catalog", rules);
    checks.push({
      query: type,
      expected: a + "→" + b,
      actual: r.source + "→" + r.target,
      ok: r.status === "RELATION" && r.source === a && r.target === b,
    });
    for (const [src, to, forward] of [
      [a, b, true],
      [b, a, false],
    ]) {
      const s = plan(
        { query: src + " 到 " + to + " 的路径", mode: "catalog" },
        schema,
        rules,
        defaults,
      );
      const ok =
        s.status === "PATH" &&
        s.steps?.length === 1 &&
        s.steps[0].relation === type &&
        s.steps[0].forward === forward;
      checks.push({
        query: src + "→" + to,
        expected: type,
        actual: s.steps?.[0]?.relation,
        ok,
      });
    }
  }
  for (const [q, status, , , , mode] of cases) {
    const p = answer(JSON.stringify(q) + "\n", mode, rules);
    checks.push({
      query: "CLI " + q,
      expected: status,
      actual: p.status,
      ok: p.status === status,
    });
  }
  return {
    passed: checks.filter((x) => x.ok).length,
    total: checks.length,
    failures: checks.filter((x) => !x.ok),
  };
}

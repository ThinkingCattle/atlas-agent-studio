import { strict as assert } from "node:assert";
import { memory, hash } from "./history.js";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
export const json = (p) =>
  JSON.parse(readFileSync(p, "utf8").replace(/^\uFEFF/, ""));
export const dataFiles = (dir) =>
  ["feedback", "regression", "check"].map((n) => json(join(dir, n + ".json")));
// Only compare records against their own input snapshot. Never align by array offset.
export function pairs(
  tenant,
  report,
  sets,
  at,
  method = "exact_alias",
  context = "atlas-v2",
) {
  assert.equal(report.tenant, tenant, "报告租户错误");
  assert.equal(report.inputs, hash(sets), "报告和评测输入不匹配");
  const events = [];
  const veto = ["regression", "check"].some((k) =>
    report[k]?.after.rows.some((r) => r.critical),
  );
  for (const [i, split] of ["regression", "check"].entries()) {
    const part = report[split];
    if (!part) continue;
    const cases = sets[i + 1];
    const index = (rows) => {
      const map = new Map(rows.map((r) => [r.id, r]));
      assert.ok(
        map.size === cases.length && rows.length === cases.length,
        "缺少配对样本或 ID 重复",
      );
      return map;
    };
    const a = index(part.before.rows),
      b = index(part.after.rows);
    for (const c of cases) {
      const x = a.get(c.id),
        y = b.get(c.id);
      assert.ok(x && y, "缺少同一用例的结果");
      const guard = c.expect.status !== "OK";
      const issue = guard
        ? "GUARD"
        : x.reason === "INTENT"
          ? "INTENT"
          : x.reason === "PERIOD"
            ? "PERIOD"
            : "OTHER";
      const pick = (r) => ({ pass: r.pass, critical: r.critical, ms: r.ms });
      events.push({
        tenant,
        environment: "synthetic",
        context,
        domain: "billing",
        batch: hash(report),
        caseId: c.id,
        family: c.family,
        version: report.revision,
        split,
        at,
        issue,
        task: guard ? "guard" : c.expect.kind,
        method,
        before: pick(x),
        after: pick(y),
        veto,
      });
    }
  }
  return events;
}
export function remember(root, tenant, report, sets, at, context = "atlas-v2") {
  const ev = pairs(tenant, report, sets, at, "exact_alias", context);
  if (!ev.length)
    return { inserted: 0, skipped: 0, note: "未执行配对回放，不能判断效果" };
  const db = memory(root, tenant);
  try {
    return db.append(ev);
  } finally {
    db.close();
  }
}
export function migrate(root, tenant, path, inputDir) {
  const obj = json(path),
    r = obj.report || obj;
  const ref = obj.report
    ? obj.id
    : path
        .split(/[\\/]/)
        .pop()
        .replace(/\.json$/, "");
  assert.equal(hash(r), ref, "2.0 报告摘要不匹配");
  const at =
    r.recordedAt ||
    obj.demoEvents?.[0]?.at ||
    statSync(path).mtime.toISOString();
  return remember(root, tenant, r, dataFiles(inputDir), at);
}

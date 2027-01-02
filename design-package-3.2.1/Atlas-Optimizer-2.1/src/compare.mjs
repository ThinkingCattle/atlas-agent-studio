import { advice } from "./diagnostics.mjs";
import path from "node:path";
import fs from "node:fs";
import { strict as assert } from "node:assert";
import { loadCases } from "./cases.mjs";
import { readRows } from "./batch.mjs";
import { memory } from "../core/history.mjs";
import { methods, validKey } from "../core/portable/catalog.mjs";
import { checksum } from "../core/portable/adapter.mjs";
import { digest } from "../adapters/targets.mjs";
export function compare({ before, after, out, method, context, cases }) {
  assert(
    before && after && out && context && validKey(methods, method),
    "请指定两批结果、方法、基准 context 和本地记忆目录",
  );
  const items = loadCases(cases);
  function open(dir) {
    const summary = JSON.parse(
      fs.readFileSync(path.join(dir, "summary.json"), "utf8"),
    );
    const rows = readRows(path.join(dir, "results.jsonl"));
    const map = new Map(rows.map((r) => [r.id, r]));
    assert(
      summary.suite === digest(items) &&
        summary.total === items.length &&
        !summary.remaining &&
        summary.gate !== "INCOMPLETE" &&
        !summary.stopped &&
        rows.length === items.length &&
        map.size === items.length &&
        items.every(
          (c) => map.has(c.id) && map.get(c.id).batch === summary.batch,
        ),
      "仅接受完整同题批次",
    );
    assert(
      summary.scorer === 2 &&
        summary.resultsHash === digest(items.map((c) => map.get(c.id))),
      "明细已变化，请重新跑批",
    );
    assert(
      rows.every((r) => !r.error && typeof r.pass === "boolean"),
      "执行异常须先独立排查，不能用于策略归因",
    );
    if (summary.target.via === "agent-eval") {
      assert(
        summary.platform?.status === "COMPLETED" &&
          summary.taskId === summary.platform.taskId &&
          summary.mapping?.length === items.length &&
          summary.mapping.every((ref, i) => {
            const row = map.get(items[i].id);
            return (
              ref.id === row.id &&
              ref.caseId === row.caseId &&
              ref.version === row.caseVersion &&
              Number.isFinite(row.ms) &&
              typeof row.businessPass === "boolean" &&
              typeof row.platformPass === "boolean" &&
              row.pass === (row.businessPass && row.platformPass)
            );
          }),
        "缺失有效批跑执行记录",
      );
    }
    return { summary, map };
  }
  const a = open(before),
    b = open(after);
  const ta = a.summary.target,
    tb = b.summary.target;
  assert(
    ta.key === tb.key &&
      ta.role === tb.role &&
      ta.engine === tb.engine &&
      ta.origin === tb.origin &&
      ta.via === tb.via &&
      ta.evalUrl === tb.evalUrl &&
      ta.project === tb.project &&
      ta.judge === tb.judge,
    "目标、角色或执行环境不一致",
  );
  assert(
    a.summary.batch !== b.summary.batch && ta.revision !== tb.revision,
    "须比较不同版本，禁止相同版本冒充干预",
  );
  assert(
    ["timeout", "retries", "concurrency"].every(
      (k) => a.summary[k] === b.summary[k],
    ),
    "执行参数不一致",
  );
  if (ta.via === "agent-eval")
    assert(
      a.summary.taskId !== b.summary.taskId &&
        a.summary.qps === b.summary.qps &&
        digest(a.summary.mapping) === digest(b.summary.mapping),
      "须对照同一批跑用例版本、QPS 与不同任务",
    );
  const at = b.summary.started,
    domain = "general",
    environment = "synthetic";
  const scope = digest([
    ta.key,
    ta.role,
    ta.origin,
    ta.engine,
    ta.revision,
    tb.revision,
    context,
    a.summary.suite,
    a.summary.concurrency,
    a.summary.retries,
    a.summary.timeout,
    ...(ta.via === "agent-eval"
      ? [
          ta.via,
          ta.evalUrl,
          ta.project,
          ta.judge,
          a.summary.qps,
          a.summary.mapping,
        ]
      : []),
  ]);
  const pick = (r) => ({
    pass: r.pass,
    critical: r.critical,
    ms: r.ms,
    ...(r.tokens == null ? {} : { tokens: r.tokens }),
  });
  const events = items.map((c) => ({
    tenant: "LAB",
    domain,
    environment,
    context: scope,
    batch: b.summary.batch,
    baseBatch: a.summary.batch,
    version: tb.revision,
    caseId: c.id,
    family: c.family || "unclassified",
    at,
    split: c.split || "regression",
    task: c.task || "other",
    issue: c.issue || "OTHER",
    method,
    before: pick(a.map.get(c.id)),
    after: pick(b.map.get(c.id)),
  }));
  const db = memory(out, "LAB");
  try {
    const inserted = db.append(events),
      cards = db.summary(domain, scope, environment);
    const base = {
      schema: "atlas.experience.v1",
      domain,
      environment,
      created: new Date().toISOString(),
      cards,
    };
    const file = path.join(out, "experience-" + b.summary.batch + ".json");
    fs.writeFileSync(
      file,
      JSON.stringify({ ...base, checksum: checksum(base) }, null, 2),
      { mode: 0o600 },
    );
    const review = path.join(out, "review-" + b.summary.batch + ".json");
    fs.writeFileSync(
      review,
      JSON.stringify(
        {
          scope,
          deploy: false,
          advice: advice(cards),
          timeline: db.timeline(domain, scope, environment),
        },
        null,
        2,
      ),
      { mode: 0o600 },
    );
    return {
      inserted,
      file,
      review,
      deploy: false,
      verdicts: cards.map((c) => c.verdict),
    };
  } finally {
    db.close();
  }
}

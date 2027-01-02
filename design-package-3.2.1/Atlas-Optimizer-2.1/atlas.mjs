import { parseArgs } from "node:util";
import path from "node:path";
import { runEval } from "./src/eval.mjs";
import { runBatch } from "./src/batch.mjs";
import { compare } from "./src/compare.mjs";
import { methods, validKey } from "./core/portable/catalog.mjs";

try {
  const {
    values: v,
    positionals: [cmd, ...extra],
  } = parseArgs({
    allowPositionals: true,
    options: {
      ...Object.fromEntries(
        "cases out url project agent concurrency retries timeout slice before after method context memory binding judge wait poll qps map"
          .split(" ")
          .map((k) => [k, { type: "string" }]),
      ),
      reuse: { type: "boolean" },
      resume: { type: "boolean" },
      help: { type: "boolean" },
    },
  });
  if (v.help || !cmd)
    console.log(`node atlas.mjs eval --binding atlas.binding.json --cases cases/billing.jsonl --judge MODEL_ID [--url http://127.0.0.1:8080 --out runs/one --concurrency 2 --qps 5 --retries 0 --wait 3600 --poll 2000 --reuse --map FILE --resume]
node atlas.mjs run --cases cases/billing.jsonl [--url http://127.0.0.1:3000 --project Atlas43Lab --agent EnterpriseCare43] [--out runs/one --resume --concurrency 4 --retries 2 --timeout 90000 --slice L4] [--before DIR --method route --context demo01 --memory DIR]
node atlas.mjs compare --cases FILE --before DIR --after DIR --method route --context demo01 --out DIR`);
  else if (extra.length || !v.cases) throw Error("请提供 --cases 文件");
  else if (
    cmd !== "eval" &&
    ["binding", "judge", "qps", "poll", "wait", "reuse", "map"].some(
      (k) => k in v,
    )
  )
    throw Error("批跑平台选项仅限 eval");
  else if (cmd === "compare") {
    if (
      [
        "slice",
        "resume",
        "memory",
        "url",
        "project",
        "agent",
        "concurrency",
        "timeout",
        "retries",
      ].some((k) => k in v)
    )
      throw Error("compare 仅支持两份完整批次的本地比较");
    console.log(JSON.stringify(compare(v)));
  } else if (cmd === "run" || cmd === "eval") {
    const delegated = cmd === "eval";
    if (delegated && ["project", "agent", "timeout"].some((k) => k in v))
      throw Error("eval 通过绑定文件选定目标，超时由批跑环境统一管理");

    if (v.after) throw Error("--after 仅适用于 compare");
    const pair = ["memory", "before", "method", "context"].some((k) => k in v);
    if (
      pair &&
      (!v.memory ||
        !v.before ||
        !validKey(methods, v.method) ||
        !v.context ||
        v.slice)
    )
      throw Error(
        "联动复盘需完整用例集、--before、--method、--context 和 --memory",
      );
    if (
      !delegated &&
      !v.url &&
      (v.project || v.agent || process.env.ATLAS_RUN_TOKEN)
    )
      throw Error("未提供 --url，避免误用离线数据");
    if (v.resume && !v.out) throw Error("续跑需要 --out 指定原目录");
    for (const k of [
      "concurrency",
      "retries",
      "timeout",
      "judge",
      "qps",
      "poll",
      "wait",
    ])
      if (v[k] !== undefined) v[k] = Number(v[k]);
    const controller = new AbortController();
    process.once("SIGINT", () => {
      controller.abort();
      console.error(
        delegated
          ? "停止本地等待，远端任务请在 agent-eval 管理"
          : "停止派发，等待运行中的用例落盘",
      );
    });
    const { out, summary: s } = await (delegated ? runEval : runBatch)({
      onTask: ({ taskId, out }) => console.error("agent-eval #" + taskId, out),
      ...v,
      signal: controller.signal,
      progress: (r) =>
        console.error(r.done + "/" + r.total, r.id, r.pass ? "PASS" : "FAIL"),
    });
    console.log(
      JSON.stringify({
        out,
        report: path.join(out, "report.html"),
        gate: s.gate,
        platform: s.platform,
        businessPassed: s.businessPassed,
        passed: s.passed,
        total: s.total,
        failed: s.failed,
        remaining: s.remaining,
        stopped: s.stopped,
        p95Ms: s.p95Ms,
        engine: s.target.engine,
      }),
    );
    process.exitCode = s.gate === "INCOMPLETE" ? 2 : s.failed ? 1 : 0;
    if (pair && s.gate !== "INCOMPLETE")
      console.log(JSON.stringify(compare({ ...v, after: out, out: v.memory })));
  } else throw Error("支持 eval、run 和 compare");
} catch (e) {
  console.error(e.message);
  process.exitCode = 2;
}

import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { join } from "node:path";
import { tmpdir } from "node:os";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { digest } from "../adapters/targets.mjs";
import { connectEval } from "../adapters/agent-eval.mjs";
import { runEval } from "../src/eval.mjs";
import { compare } from "../src/compare.mjs";
import { readRows } from "../src/batch.mjs";

async function fixture(t) {
  const root = fs.mkdtempSync(join(tmpdir(), "atlas-connector-"));
  const c = {
    id: "UNIT.1",
    message: "TEST_QUERY",
    params: { a: 4, b: false },
    expect: { status: "COMPLETE", total: "1234.50" },
  };
  const b = {
    schema: "atlas.agent-eval.v1",
    project: "test",
    worker: "http://127.0.0.1:3000",
    key: "Test/Agent",
    environment: 42,
    role: "finance",
    engine: "docker",
    code: "ATLAS_1234567890abcdef",
    revision: "1".repeat(64),
  };
  const prefix = "ae-" + b.code.slice(6) + "-";
  const f = {
    c,
    b,
    submits: 0,
    creates: 0,
    paths: [],
    status: "COMPLETED",
    pass: true,
  };
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost"),
      p = url.pathname.slice("/api/v1/".length);
    f.paths.push(req.method + " " + p);
    const send = (r, status = 200) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(r));
    };
    if (
      !req.url.startsWith("/api/v1/") ||
      req.headers.authorization !== "Bearer DEMO_PAT" ||
      req.headers["x-project-code"] !== b.project
    )
      return send({}, 403);
    let data = "";
    for await (const chunk of req) data += chunk;
    const page = Number(url.searchParams.get("page")),
      list = (items) => send({ page, total: items.length, items });
    if (p === "items") {
      const entries = Array.from({ length: 327 }, (_, i) => ({ id: i + 1 }));
      return send({
        page,
        total: 327,
        items: entries.slice((page - 1) * 200, page * 200),
      });
    }
    if (p === "environments/42")
      return send({
        id: 42,
        code: b.code,
        is_active: true,
        api_method: "POST",
        api_path: "/api/eval/" + b.key,
        base_url: b.worker,
        verify_ssl: true,
        timeout_seconds: 180,
        max_concurrency: 20,
        variables: [{ value: "DO_NOT_LOG" }],
        headers_template: {
          "Idempotency-Key": prefix + "{{idempotency_key}}",
          "X-Atlas": "1",
          Authorization: "***",
        },
        body_template: {
          message: "{{query}}",
          paramsJson: "{{atlas_args}}",
          revision: f.drift ? "changed" : b.revision,
        },
        extractors: { final_answer: "$.output" },
      });
    if (p === "cases" && data) {
      f.creates++;
      f.record = {
        ...JSON.parse(data),
        id: 15,
        current_version: 2,
        status: "ACTIVE",
        review_status: "NOT_REQUIRED",
      };
      return send(f.record, 201);
    }
    if (p === "cases") return list(f.record ? [f.record] : []);
    if (p === "cases/15") return send(f.record);
    if (p === "tasks" && data) {
      f.submits++;
      f.task = {
        ...JSON.parse(data),
        id: f.submits,
        name: JSON.parse(data).name,
      };
      if (f.lost) {
        res.destroy();
        return;
      }
      return send(f.task, 201);
    }
    if (p === "tasks") return list([f.task]);
    if (p === "tasks/" + f.task?.id)
      return send({
        ...f.task,
        status: f.status,
        finished_cases: 1,
        total_cases: 1,
        pass_count: +f.pass,
        fail_count: +(!f.pass && !f.error),
        error_count: +!!f.error,
      });
    const record = {
      task_id: f.task?.id,
      environment_id: 42,
      id: 65,
      attempt_no: 2,
      case_id: 15,
      case_version: 2,
    };
    if (p === "executions")
      return list(
        f.missing ? [] : [record, { ...record, id: 64, attempt_no: 1 }],
      );
    if (p === "executions/65") {
      const receipt = {
        schema: "atlas.turn.v2",
        key: b.key,
        engine: b.engine,
        role: b.role,
        revision: b.revision,
        message: c.message,
        id: randomUUID(),
        output: { status: "COMPLETE", total: f.wrong ? "1234.51" : "1234.50" },
        status: "COMPLETE",
        trace: [{ type: "tool", name: "read" }],
        evaluation: {
          ref: prefix + "exec-65-r0-t1",
          inputHash: digest([c.message, JSON.stringify(c.params)]),
        },
      };
      const x = {
        ...record,
        case_snapshot: { judge_model_ids: [10] },
        judges: [{ model_config_id: 10 }],
        status: f.error ? "ERROR" : f.pass ? "PASS" : "FAIL",
        error_kind: f.error,
        pass_flag: f.pass,
        turns: [
          {
            query: c.message,
            latency_ms: 5,
            response_raw: { status_code: 200, body: receipt },
          },
        ],
      };
      f.change?.(x, receipt);
      return send(x);
    }
    return send({}, 404);
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
    fs.rmSync(root, { recursive: true, force: true });
  });
  b.url = "http://127.0.0.1:" + server.address().port;
  const o = {
    cases: join(root, "cases.json"),
    binding: join(root, "binding.json"),
    url: b.url,
    token: "DEMO_PAT",
    judge: 10,
    out: join(root, "batch"),
    wait: 0,
  };
  fs.writeFileSync(o.cases, JSON.stringify([c]));
  f.write = () => fs.writeFileSync(o.binding, JSON.stringify(b));
  f.write();
  f.o = o;
  f.run = (opts = {}) => runEval({ ...o, ...opts });
  f.row = () => readRows(join(o.out, "results.jsonl"))[0];
  return f;
}
test("one selected batch, constrained payload, latest attempt, no upstream secrets or gold in reports", async (t) => {
  const f = await fixture(t),
    { summary: s } = await f.run({ concurrency: 4, retries: 1, qps: 8 });
  assert.deepEqual(JSON.parse(f.record.request_variables.atlas_args), {
    a: 4,
    b: false,
  });
  assert.doesNotMatch(JSON.stringify(f.record), /1234\.50|expect/);
  assert.deepEqual(f.task.case_ids, [15]);
  assert.equal(f.task.case_scope, "SELECTED");
  assert.equal(f.task.concurrency, 4);
  assert.equal(f.task.qps_limit, 8);
  assert.equal(f.task.max_error_retries, 1);
  assert.equal(s.gate, "SUITE_PASS");
  assert.equal(f.row().executionId, 65);
  assert.equal(f.row().attempts, 2);
  for (const file of fs.readdirSync(f.o.out))
    assert.doesNotMatch(
      fs.readFileSync(join(f.o.out, file), "utf8"),
      /DO_NOT_LOG|DEMO_PAT|TEST_QUERY|1234\.50/,
    );
  assert.ok(!f.paths.includes("GET executions/64"));
  assert.equal(f.submits, 1);
});
test("lost task response reconciles by exact name without a second POST", async (t) => {
  const f = await fixture(t);
  f.lost = true;
  await assert.rejects(f.run(), /NETWORK/);
  const { summary } = await f.run({ resume: true });
  assert.equal(summary.passed, 1);
  assert.equal(f.submits, 1);
  assert.equal(f.creates, 1);
});
test("detach then resume validates fingerprint and only queries original task", async (t) => {
  const f = await fixture(t);
  f.status = "RUNNING";
  assert.equal((await f.run()).summary.gate, "INCOMPLETE");
  await assert.rejects(f.run({ resume: true, judge: 11 }), /拒绝/);
  f.status = "COMPLETED";
  assert.equal((await f.run({ resume: true })).summary.gate, "SUITE_PASS");
  assert.equal(f.submits, 1);
});
test("both verdicts are required and judge outages have a separate diagnostic", async (t) => {
  const f = await fixture(t);
  f.wrong = true;
  const { summary } = await f.run();
  assert.equal(summary.gate, "BLOCKED");
  assert.equal(summary.disagreements, 1);
  assert.equal(f.row().wrongComplete, true);
  f.wrong = false;
  f.pass = false;
  assert.equal((await f.run({ resume: true })).summary.byStage["判分分歧"], 1);
  assert.equal(f.row().pass, false);
  f.error = "LLM";
  assert.equal((await f.run({ resume: true })).summary.byStage["裁判异常"], 1);
  assert.equal(f.row().businessPass, true);
});
test("missing results, stale receipt, different case version or judge do not pass", async (t) => {
  const f = await fixture(t);
  f.missing = true;
  assert.equal((await f.run()).summary.gate, "INCOMPLETE");
  f.missing = false;
  for (const [change, error] of [
    [(x, b) => (b.role = "admin"), "RECEIPT_MISMATCH"],
    [(x, b) => (b.evaluation.inputHash = "bad"), "RECEIPT_MISMATCH"],
    [(x, b) => (b.revision = "old"), "RECEIPT_MISMATCH"],
    [(x) => (x.case_version = 1), "CASE_VERSION_MISMATCH"],
    [(x) => (x.judges[0].model_config_id = 999), "JUDGE_MISMATCH"],
    [(x) => (x.trace_expired = true), "TRACE_EXPIRED"],
  ]) {
    f.change = change;
    assert.equal((await f.run({ resume: true })).summary.gate, "BLOCKED");
    assert.equal(f.row().error, error);
  }
  f.change = (x) => (x.task_id = 777);
  await assert.rejects(f.run({ resume: true }), /归属/);
});
test("preflight blocks changed environments, unexpected origin, no explicit judge and reuse-only misses", async (t) => {
  const f = await fixture(t);
  await assert.rejects(f.run({ url: "http://127.0.0.1:1" }), /不匹配/);
  await assert.rejects(f.run({ judge: undefined }), /judge/);
  assert.equal(f.paths.length, 0);
  f.drift = true;
  await assert.rejects(f.run(), /环境/);
  f.drift = false;
  await assert.rejects(f.run({ resume: true, reuse: true }), /匹配用例/);
  assert.equal(f.creates + f.submits, 0);
});
test("explicit map reuses reviewed case IDs, no writes, compare refuses different projects", async (t) => {
  const f = await fixture(t);
  await f.run();
  const map = f.o.cases + ".map";
  fs.writeFileSync(map, JSON.stringify({ "UNIT.1": 15 }));
  f.record.code = "EXISTING";
  f.b.revision = "2".repeat(64);
  f.b.project = "another";
  f.write();
  const { out } = await f.run({ map, out: f.o.out + "-second" });
  assert.equal(f.creates, 1);
  assert.throws(
    () =>
      compare({
        before: f.o.out,
        after: out,
        cases: f.o.cases,
        method: "route",
        context: "demo",
        out: f.o.out + "-memory",
      }),
    /不一致/,
  );
});
test("327 entries fetched across page boundaries", async (t) => {
  const f = await fixture(t),
    items = await connectEval(f.o).list("items", {});
  assert.equal(items.length, 327);
  assert.equal(items.at(-1).id, 327);
});

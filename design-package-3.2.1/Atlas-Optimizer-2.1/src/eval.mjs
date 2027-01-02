import path from "node:path";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { isDeepStrictEqual as same } from "node:util";
import { connectEval, argsOf, positive } from "../adapters/agent-eval.mjs";
import { digest } from "../adapters/targets.mjs";
import { finishBatch } from "./batch.mjs";
import { grade, loadCases } from "./cases.mjs";

const json = (x) => JSON.stringify(x, null, 2);
const check = (ok, msg) => {
  if (!ok) throw Error(msg);
};
const sortIds = (ids) => [...ids].sort((a, b) => a - b);
const terminal = new Set(["COMPLETED", "FAILED", "ABORTED"]);
function number(value, min, max, name) {
  check(
    Number.isSafeInteger(value) && value >= min && value <= max,
    "--" + name + " 需为 " + min + ".." + max + " 的整数",
  );
  return value;
}
function taskPayload(m) {
  return {
    name: "Atlas-" + m.batch,
    environment_id: m.environment,
    case_scope: "SELECTED",
    case_ids: m.mapping.map((x) => x.caseId),
    concurrency: m.concurrency,
    qps_limit: m.qps,
    retry_on_error: m.retries > 0,
    max_error_retries: m.retries,
    retry_on_env_error: m.retries > 0,
    max_env_retries: m.retries,
    enable_self_check: false,
    schedule_type: "IMMEDIATE",
    repeat_rounds: 1,
    auto_start: true,
  };
}
function verifyTask(t, m) {
  const body = taskPayload(m);
  check(
    positive(t.id) &&
      (!m.taskId || m.taskId === t.id) &&
      t.name === body.name &&
      t.environment_id === m.environment &&
      Array.isArray(t.case_ids) &&
      same(sortIds(t.case_ids), sortIds(body.case_ids)) &&
      t.concurrency === m.concurrency &&
      t.qps_limit === m.qps &&
      t.repeat_rounds === 1 &&
      t.enable_self_check === false &&
      t.retry_on_error === body.retry_on_error &&
      t.max_error_retries === m.retries,
    "任务回执与批次不匹配",
  );
}
function platformState(t) {
  return {
    taskId: t.id,
    status: t.status,
    finished: t.finished_cases,
    passed: t.pass_count,
    failed: t.fail_count,
    errors: t.error_count,
  };
}
// A worker reclaim increments r; agent-eval retries may produce a new execution ID.
export function assess({ c, m, map, x, prefix }) {
  const t = x.turns?.[0],
    body = t?.response_raw?.body;
  const row = {
    batch: m.batch,
    id: c.id,
    slice: c.slice || "未分组",
    caseId: map.caseId,
    caseVersion: map.version,
    executionId: x.id,
    platformStatus: x.status,
    platformPass: null,
    businessPass: null,
    attempts: x.attempt_no,
    ms: t?.latency_ms ?? null,
    judgeTokens: x.judge_tokens ?? null,
    tokens: null,
    status: "ERROR",
    pass: false,
    wrongComplete: false,
    critical: c.critical === true,
    errors: [],
  };
  const fail = (error) => ({ ...row, pass: false, error });
  if (x.case_version !== map.version) return fail("CASE_VERSION_MISMATCH");
  if (x.trace_expired) return fail("TRACE_EXPIRED");
  const fault =
    x.status === "ERROR"
      ? "EVAL_" +
        (["LLM", "ENV", "INTERNAL", "SYSTEM", "NETWORK", "TIMEOUT"].includes(
          x.error_kind,
        )
          ? x.error_kind
          : "ERROR")
      : null;
  if (!body || t.response_raw.status_code !== 200)
    return fail(fault || "MISSING_RECEIPT");
  if (
    x.turns.length !== 1 ||
    t.query !== c.message ||
    body.schema !== "atlas.turn.v2" ||
    !/^[a-f0-9-]{36}$/.test(body.id || "") ||
    body.message !== c.message ||
    !["key", "revision", "engine", "role"].every(
      (k) => body[k] === m.target[k],
    ) ||
    !new RegExp("^" + prefix + "exec-" + x.id + "-r[0-9]+-t1$").test(
      body.evaluation?.ref,
    ) ||
    body.evaluation.inputHash !== digest([c.message, argsOf(c)])
  )
    return fail("RECEIPT_MISMATCH");
  Object.assign(row, {
    traceId: body.id,
    ref: body.evaluation.ref,
    serverMs: body.duration,
    queueMs: body.queueMs,
    tokens: body.tokens ?? null,
  });
  if (body.error) return fail("RUNTIME_FAILED");
  const output =
    typeof body.output === "string"
      ? { status: "RETURNED", text: body.output }
      : body.output;
  if (
    !output ||
    !output.status ||
    body.status !== output.status ||
    !Array.isArray(body.trace)
  )
    return fail("INVALID_OUTPUT");
  row.status = body.status;
  row.route = body.route;
  row.tools = body.trace.filter((i) => i.type === "tool").map((i) => i.name);
  const result = grade(c, { output, route: row.route, tools: row.tools });
  Object.assign(row, result, { businessPass: result.pass });
  if (fault) return fail(fault);
  if (
    !same(x.case_snapshot?.judge_model_ids, [m.target.judge]) ||
    x.judges?.length !== 1 ||
    x.judges[0].model_config_id !== m.target.judge
  )
    return fail("JUDGE_MISMATCH");
  if (
    !["PASS", "FAIL"].includes(x.status) ||
    x.pass_flag !== (x.status === "PASS")
  )
    return fail("INVALID_VERDICT");
  row.platformPass = x.pass_flag;
  row.pass = row.businessPass && row.platformPass;
  if (!row.platformPass) row.errors.push("platform.grade");
  return row;
}
async function collect(client, m, rows, complete, progress) {
  const valid = new Set(m.mapping.map((k) => k.caseId)),
    latest = new Map(),
    seen = new Set();
  for (const item of await client.list("executions", { task_id: m.taskId })) {
    const k = item.case_id + ":" + item.attempt_no;
    check(
      item.task_id === m.taskId &&
        valid.has(item.case_id) &&
        positive(item.attempt_no) &&
        !seen.has(k),
      "执行列表归属或尝试次数冲突",
    );
    seen.add(k);
    if (
      !latest.has(item.case_id) ||
      latest.get(item.case_id).attempt_no < item.attempt_no
    )
      latest.set(item.case_id, item);
  }
  for (const [i, c] of rows.entries()) {
    const map = m.mapping[i],
      item = latest.get(map.caseId);
    if (!item) continue;
    const x = await client.api("executions/" + item.id);
    check(
      x.id === item.id &&
        x.task_id === m.taskId &&
        x.environment_id === m.environment &&
        x.case_id === map.caseId &&
        x.attempt_no === item.attempt_no,
      "执行回执归属不匹配",
    );
    const row = assess({ c, m, map, x, prefix: client.prefix });
    complete.set(c.id, row);
    progress({
      id: c.id,
      pass: row.pass,
      done: complete.size,
      total: rows.length,
    });
  }
}
export async function runEval(opts) {
  const { signal, progress = () => {}, onTask = () => {} } = opts;
  const judge = number(opts.judge, 1, Number.MAX_SAFE_INTEGER, "judge");
  const all = loadCases(opts.cases),
    rows = opts.slice ? all.filter((c) => c.slice === opts.slice) : all;
  check(rows.length, "选中分组为空");
  const client = connectEval(opts),
    { b } = client;
  const concurrency = number(opts.concurrency ?? 2, 1, 20, "concurrency"),
    retries = number(opts.retries ?? 0, 0, 5, "retries");
  const qps = number(opts.qps ?? 5, 1, 100, "qps"),
    poll = number(opts.poll ?? 2000, 200, 60000, "poll"),
    wait = number(opts.wait ?? 3600, 0, 86400, "wait");
  const out = path.resolve(
    opts.out || "runs/eval-" + new Date().toISOString().replace(/[:.]/g, "-"),
  );
  const target = {
    via: "agent-eval",
    origin: b.worker,
    key: b.key,
    engine: b.engine,
    role: b.role,
    revision: b.revision,
    evalUrl: b.url,
    project: b.project,
    judge,
  };
  const ids = opts.map
    ? JSON.parse(fs.readFileSync(opts.map, "utf8").replace(/^\uFEFF/, ""))
    : null;
  if (opts.map)
    check(
      ids &&
        typeof ids === "object" &&
        !Array.isArray(ids) &&
        rows.every((c) => positive(ids[c.id])) &&
        new Set(rows.map((c) => ids[c.id])).size === rows.length,
      "--map 需要为每题指定唯一的正整数用例 ID",
    );
  const suite = digest(rows),
    fingerprint = digest([
      suite,
      target,
      b.environment,
      b.code,
      concurrency,
      retries,
      qps,
      ...(ids ? [rows.map((c) => ids[c.id])] : []),
      2,
    ]);
  fs.mkdirSync(out, { recursive: true, mode: 0o700 });
  const f = (k) => path.join(out, k);
  const store = (k, data) => {
    fs.writeFileSync(f(k + ".part"), data, { mode: 0o600, flush: true });
    fs.renameSync(f(k + ".part"), f(k));
  };
  const lock = f("running.lock");
  fs.writeFileSync(lock, String(process.pid), { mode: 0o600, flag: "wx" });
  try {
    let m;
    const save = () => store("manifest.json", json(m));
    if (opts.resume) {
      m = JSON.parse(fs.readFileSync(f("manifest.json"), "utf8"));
      check(
        m.fingerprint === fingerprint &&
          same(m.target, target) &&
          m.environment === b.environment &&
          m.suite === suite &&
          m.total === rows.length &&
          m.qps === qps &&
          m.concurrency === concurrency &&
          m.retries === retries,
        "用例、执行参数、裁判、目标或版本改变，拒绝混合续跑",
      );
    } else {
      check(
        fs.readdirSync(out).length === 1,
        "输出目录已有数据，请使用 --resume 或新目录",
      );
      m = {
        batch: randomUUID(),
        scorer: 2,
        target,
        suite,
        fingerprint,
        total: rows.length,
        environment: b.environment,
        concurrency,
        retries,
        qps,
        started: new Date().toISOString(),
      };
      save();
    }
    const complete = new Map();
    let stopped;
    try {
      if (!m.submitting) {
        const env = await client.verify();
        check(concurrency <= env.max, "超过环境并发上限");
        m.timeout = env.timeout;
        m.mapping = [];
        for (const c of rows)
          m.mapping.push(
            await client.ensureCase(c, judge, opts.reuse, ids?.[c.id]),
          );
        check(
          new Set(m.mapping.map((x) => x.caseId)).size === rows.length,
          "远端用例重复",
        );
        signal?.throwIfAborted();
        m.submitting = true;
        save();
        const task = await client.api("tasks", taskPayload(m));
        verifyTask(task, m);
        m.taskId = task.id;
        save();
      } else if (!m.taskId) {
        const name = taskPayload(m).name;
        const tasks = (
          await client.list("tasks", { keyword: name, include_case_ids: true })
        ).filter((t) => t.name === name);
        check(
          tasks.length === 1,
          "无法唯一确认已提交任务 " + name + "，请在平台核对，禁止自动重发",
        );
        verifyTask(tasks[0], m);
        m.taskId = tasks[0].id;
        save();
      }
      check(
        positive(m.taskId) &&
          m.mapping.length === rows.length &&
          m.mapping.every(
            (x, i) =>
              x.id === rows[i].id && positive(x.caseId) && positive(x.version),
          ),
        "续查清单不完整",
      );
      onTask({ taskId: m.taskId, out });
      const deadline = Date.now() + wait * 1000;
      for (;;) {
        const t = await client.api("tasks/" + m.taskId);
        verifyTask(t, m);
        m.platform = platformState(t);
        save();
        if (terminal.has(t.status)) {
          await collect(client, m, rows, complete, progress);
          if (
            t.status !== "COMPLETED" ||
            t.total_cases !== rows.length ||
            t.finished_cases !== rows.length ||
            complete.size !== rows.length ||
            t.pass_count !==
              Array.from(complete.values()).filter(
                (r) => r.platformStatus === "PASS",
              ).length ||
            t.fail_count !==
              Array.from(complete.values()).filter(
                (r) => r.platformStatus === "FAIL",
              ).length ||
            t.error_count !==
              Array.from(complete.values()).filter(
                (r) => r.platformStatus === "ERROR",
              ).length
          )
            stopped = "TASK_" + t.status + "_INCOMPLETE";
          break;
        }
        if (!["PENDING", "RUNNING"].includes(t.status)) {
          stopped = "CHECK_PLATFORM";
          break;
        }
        if (Date.now() >= deadline) {
          stopped = "DETACHED";
          break;
        }
        await delay(
          Math.min(poll, Math.max(0, deadline - Date.now())),
          undefined,
          { signal },
        );
      }
    } catch (e) {
      if (!signal?.aborted) throw e;
      stopped = "INTERRUPTED";
    }
    store(
      "results.jsonl",
      Array.from(complete.values(), (r) => JSON.stringify(r) + "\n").join(""),
    );
    return finishBatch({ rows, complete, m, store, interrupted: stopped, out });
  } finally {
    fs.unlinkSync(lock);
  }
}

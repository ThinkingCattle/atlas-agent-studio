import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lab } from "../src/demos.js";
import { sample } from "../src/example.js";
import { project } from "../src/schema.js";
import { pack, unpack } from "../src/archive.js";
import { choose, Governor } from "../src/contracts.js";
import { runtime } from "../sandbox/runtime.js";
import { createGuard, proposal } from "../sandbox/guard.js";

const base = lab.agents[0],
  card = base.controls.cards.find((c) => c.goals.length),
  message = card.phrases[0];
test("policies survive ZIP, are closed on misses and select the minimal skill set", () => {
  assert.deepEqual(unpack(pack(lab)), lab);
  assert.equal(choose(base, message, "reader").stop.status, "DENY");
  assert.equal(choose(base, message + "。", "finance").stop.status, "REVIEW");
  const { agent } = choose(base, message, "finance");
  assert.deepEqual(agent.useSkills, card.skills);
  assert.deepEqual(agent.useTools, ["atlas_plan", "atlas_catalog"]);
  assert.deepEqual(agent.controls.cards, []);
  for (const mutate of [
    (a) => a.controls.cards.push(card),
    (a) => (a.controls.cards[0].tool = "precheck"),
    (a) => (a.controls.maxSkills = 5),
    (a) => (a.tools.find((x) => x.code).code = "return ()=>1;"),
    (a) => (a.controls.cards.find((c) => c.goals.length).goals[0].quote += "2"),
  ]) {
    const v = structuredClone(lab);
    mutate(v.agents[0]);
    assert.equal(project.safeParse(v).success, false);
  }
});
test("wrong targets consume the attempt, receipts cannot leak partial results", async () => {
  const get = (v) =>
    createGuard(card, message, { tool: async () => v }, () => {});
  const args = proposal(card, message);
  const guard = get({});
  assert.equal(
    (await guard.call("atlas_catalog", { query: message })).status,
    "CATALOG",
  );
  await assert.rejects(
    guard.call("atlas_catalog", { query: message }),
    /CATALOG_LIMIT/,
  );
  await assert.rejects(
    guard.call(card.tool, { ...args, goals: args.goals.slice().reverse() }),
    /ORIGINAL_OR_GOALS/,
  );
  await assert.rejects(guard.call(card.tool, args), /TURN_LIMIT/);
  await assert.rejects(
    get({ status: "REVIEW", total: 0 }).call(card.tool, args),
    /PARTIAL/,
  );
  await assert.rejects(
    get({ status: "COMPLETE" }).call(card.tool, args),
    /MISSING_FIELD/,
  );
  await assert.rejects(
    get({ status: "COMPLETE", items: [], big: "大".repeat(1400) }).call(
      card.tool,
      args,
    ),
    /OUTPUT_LIMIT/,
  );
});
test("governor queues per agent, allows another agent, bounds backlog and expires jobs", async () => {
  const gov = new Governor(2, 1),
    until = Date.now() + 5000;
  const held = Promise.withResolvers();
  const a = gov.run(
    "a",
    () => 1,
    until,
    () => held.promise,
  );
  assert.equal(
    await gov.run(
      "b",
      () => 1,
      until,
      () => 2,
    ),
    2,
  );
  const timeout = gov.run(
    "a",
    () => 1,
    Date.now() + 30,
    () => assert.fail(),
  );
  assert.throws(
    () =>
      gov.run(
        "a",
        () => 1,
        until,
        () => 0,
      ),
    (e) => e.http === 429,
  );
  await assert.rejects(timeout, /排队超时/);
  const next = gov.run(
    "a",
    () => 1,
    until,
    () => 3,
  );
  held.resolve(1);
  assert.deepEqual(await Promise.all([a, next]), [1, 3]);
});
test("canvas parallel merges by name, assertion, scratch and marker share a workflow only", async () => {
  const p = structuredClone(sample),
    a = p.agents[0],
    events = [];
  a.hook = "";
  a.tools.push({
    name: "double",
    description: "",
    kind: "script",
    code: "return input*2;",
  });
  a.tools[1].code = "return input+3;";
  const f = a.workflows[0];
  f.steps = [
    { type: "save", key: "start" },
    { type: "parallel", refs: ["double", "format"] },
    {
      type: "assert",
      condition: "return input.double===8 && input.format===7;",
      reason: "amount",
    },
    { type: "checkpoint", key: "checked" },
    { type: "load", key: "start" },
  ];
  assert.deepEqual(unpack(pack(project.parse(p))), p);
  const rt = runtime(
    a,
    {},
    () => {},
    (type, name) => events.push(type + ":" + name),
  );
  assert.equal(await rt.tool("support", 4), 4);
  assert.ok(events.includes("checkpoint:checked"));
  await assert.rejects(rt.tool("support", 3), /amount/);
  f.steps = f.steps.slice(-1);
  await assert.rejects(rt.tool("support", 4), /未设置/);
});
async function serve(t, config) {
  const dir = mkdtempSync(join(tmpdir(), "studio-v2-"));
  if (config) writeFileSync(join(dir, "read.json"), JSON.stringify(config));
  const child = spawn(process.execPath, ["src/local.js"], {
    env: {
      ...process.env,
      ATLAS_DATA: dir,
      PORT: "0",
      ATLAS_TOKEN: "admin-test",
      ATLAS_RUN_TOKEN: "run-test",
      ATLAS_RUN_ROLE: "finance",
      ATLAS_RUN_TARGET: "Atlas43Lab/EnterpriseCare43",
      ATLAS_READ_CONFIG: config ? join(dir, "read.json") : "",
      ATLAS_READ_TOKEN: "read-test",
    },
  });
  t.after(async () => {
    if (child.exitCode === null) {
      const done = once(child, "exit");
      child.kill();
      await done;
    }
    rmSync(dir, { force: true, recursive: true });
  });
  const root = String((await once(child.stdout, "data"))[0])
    .trim()
    .split(" ")[1];
  return (path, body, admin = false, key) =>
    fetch(root + "/api/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        "Content-Type": "application/json",
        "X-Atlas": "1",
        Authorization: "Bearer " + (admin ? "admin-test" : "run-test"),
        ...(key ? { "Idempotency-Key": key } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
}
test("runner scope, immutable target, idempotency and restore checks", async (t) => {
  const api = await serve(t);
  const k = "Atlas43Lab/EnterpriseCare43";
  assert.equal((await api("state")).status, 403);
  assert.equal((await api("targets/Atlas/Atlas-Agent")).status, 403);
  const { revision } = await (await api("targets/" + k)).json();
  const request = (msg) =>
    api("run/" + k, { message: msg, revision }, false, "same");
  const [a, b] = await Promise.all([
    request(message).then((r) => r.json()),
    request(message).then((r) => r.json()),
  ]);
  assert.ok(a.id);
  assert.equal(a.id, b.id);
  assert.equal(a.output.items[0].amount, "215.77");
  assert.equal((await request("other")).status, 409);
  assert.equal(
    (await api("run/" + k, { message, revision: "0".repeat(64) })).status,
    409,
  );
  assert.equal(
    (await api("run/" + k, { message, role: "finance" })).status,
    400,
  );
  assert.equal((await api("traces/" + a.id, undefined, true)).status, 200);
  const path = "releases/Atlas43Lab";
  await api(path, { label: "v1" }, true);
  const { current, items } = await (await api(path, undefined, true)).json();
  const restore = path + "/" + items[0].id + "/restore";
  assert.equal((await api(restore, { current: "stale" }, true)).status, 409);
  assert.equal((await api(restore, { current }, true)).status, 200);
  assert.equal(
    (await (await api(path, undefined, true)).json()).items.length,
    2,
  );
});
test("only the configured service receives identity, a different snapshot fails closed", async (t) => {
  let mismatch = false;
  const service = createServer(async (req, res) => {
    let raw = "";
    for await (const s of req) raw += s;
    assert.equal(req.headers.authorization, "Bearer read-test");
    const { at, message, goals, ...receipt } = JSON.parse(raw);
    assert.equal(receipt.subject, "subject1");
    assert.equal(message, "read");
    if (mismatch) receipt.snapshot = "other";
    res.end(
      JSON.stringify({
        receipt,
        result: { status: "COMPLETE", value: "8.80" },
      }),
    );
  });
  service.listen(0, "127.0.0.1");
  await once(service, "listening");
  t.after(() => service.close());
  const target = "Test/read";
  const api = await serve(t, {
    url: "http://127.0.0.1:" + service.address().port,
    target,
    role: "finance",
    subject: "subject1",
    tenant: "lab",
    snapshot: "one",
    policy: "v1",
    allow: ["approved"],
  });
  const p = structuredClone(lab),
    a = p.agents[0];
  p.name = "Test";
  a.name = "read";
  a.controls.cards = [
    {
      ...card,
      id: "approved",
      phrases: ["read"],
      tool: "atlas_query",
      goals: [],
      required: ["value"],
    },
  ];
  a.workflows.find((w) => w.name === "directBill").steps = [
    { type: "business" },
  ];
  assert.equal((await api("projects", p, true)).status, 200);
  const run = async () =>
    (await api("run/" + target, { message: "read" }, true)).json();
  assert.equal((await run()).output.value, "8.80");
  mismatch = true;
  const r = await run();
  assert.equal(r.status, "FAILED");
  assert.match(r.error, /快照/);
});
test("agent-eval ingress requires runner, frozen revision, strict single-turn reference and typed input", async (t) => {
  const api = await serve(t);
  const key = "Atlas43Lab/EnterpriseCare43",
    path = "eval/" + key;
  const { revision } = await (await api("targets/" + key)).json();
  const msg = { message, paramsJson: "{}", revision },
    ref = "ae-1111222233334444-exec-35-r0-t1";
  assert.equal((await api(path, msg, true, ref)).status, 403);
  assert.equal((await api(path, msg, false)).status, 400);
  assert.equal(
    (await api(path, { ...msg, paramsJson: "[]" }, false, ref)).status,
    400,
  );
  assert.equal(
    (await api(path, { ...msg, paramsJson: '{"org":3}' }, false, ref)).status,
    400,
  );
  assert.equal(
    (await api(path, { ...msg, revision: "0".repeat(64) }, false, ref)).status,
    409,
  );
  const a = await (await api(path, msg, false, ref)).json();
  assert.equal(a.status, "COMPLETE");
  assert.equal(a.evaluation.ref, ref);
  assert.equal(a.id, (await (await api(path, msg, false, ref)).json()).id);
  assert.equal(
    (await api(path, { ...msg, message: "changed" }, false, ref)).status,
    409,
  );
});
test("trusted resolution requires a strict single-goal capability, role and enabled tool", () => {
  const a = structuredClone(base);
  a.controls.resolve = true;
  assert.equal(project.safeParse({ ...lab, agents: [a] }).success, false);
  a.controls.cards = [
    { ...card, id: "approved", goals: [], tool: "atlas_query" },
  ];
  assert.throws(() => choose(a, message, "finance"), /受信/);
  const decision = { capability: "approved" };
  assert.equal(choose(a, "new", "reader", decision).stop.status, "DENY");
  a.permissions.deniedTools.push("atlas_query");
  assert.equal(choose(a, "new", "finance", decision).stop.status, "DENY");
  a.controls.cards[0].enabled = false;
  assert.throws(() => choose(a, message, "finance", decision), /停用/);
  a.controls.strict = false;
  assert.equal(project.safeParse({ ...lab, agents: [a] }).success, false);
});
test("semantic routing preserves the original, validates decision, forbids fallback and rechecks the read receipt", async (t) => {
  let reads = 0,
    request;
  const plan = { capability: "approved", period: "2026-12" };
  const service = createServer(async (req, res) => {
    let raw = "";
    for await (const s of req) raw += s;
    const body = JSON.parse(raw);
    assert.equal(req.headers.authorization, "Bearer read-test");
    const { at, message, goals, ...receipt } = body;
    if (body.schema === "atlas.resolve.v1") {
      request = structuredClone(body);
      let decision = plan;
      if (message === "ask")
        decision = { status: "CLARIFY", code: "WHO", message: "请选择对象" };
      if (message === "read") decision = { capability: "other" };
      if (message === "rewrite") body.message = "read";
      if (message === "inject") decision = { ...plan, amount: 17 };
      if (message === "offline") {
        res.writeHead(503);
        res.end();
        return;
      }
      res.end(JSON.stringify({ receipt: body, decision }));
      return;
    }
    reads++;
    assert.equal(message, request.message);
    assert.equal(at, request.at);
    assert.equal(request.turn, receipt.turn);
    assert.equal(receipt.schema, "atlas.read.v1");
    assert.deepEqual(receipt.resolution, plan);
    assert.deepEqual(goals, []);
    if (message === "swap") receipt.resolution.period = "2025-11";
    res.end(
      JSON.stringify({
        receipt,
        result: { status: "COMPLETE", value: "8.80" },
      }),
    );
  });
  service.listen(0, "127.0.0.1");
  await once(service, "listening");
  t.after(() => service.close());
  const target = "Test/resolve";
  const api = await serve(t, {
    url: "http://127.0.0.1:" + service.address().port,
    target,
    role: "finance",
    subject: "subject1",
    tenant: "lab",
    snapshot: "one",
    policy: "v1",
    allow: ["approved"],
    resolve: true,
  });
  const p = structuredClone(lab),
    a = p.agents[0];
  p.name = "Test";
  a.name = "resolve";
  a.controls.resolve = true;
  a.controls.cards = [
    {
      ...card,
      id: "approved",
      phrases: ["read"],
      tool: "atlas_query",
      goals: [],
      required: ["value"],
    },
  ];
  a.workflows.find((w) => w.name === "directBill").steps = [
    { type: "business" },
  ];
  assert.deepEqual(unpack(pack(p)), p);
  assert.equal((await api("projects", p, true)).status, 200);
  const run = async (message) =>
    (await api("run/" + target, { message }, true)).json();
  const success = await run("完全不同的问法");
  assert.equal(request.message, "完全不同的问法");
  assert.equal(success.output.value, "8.80");
  assert.deepEqual(success.resolution, plan);
  assert.ok(success.resolveMs >= 0);
  assert.equal((await run("ask")).status, "CLARIFY");
  for (const q of ["rewrite", "read", "inject", "offline"])
    assert.equal((await run(q)).status, "FAILED");
  assert.equal(reads, 1);
  assert.equal((await run("swap")).status, "FAILED");
  assert.equal(reads, 2);
});
